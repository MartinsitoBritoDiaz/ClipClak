"""transcribe.py — transcribe el audio de un video con faster-whisper (CPU, int8) y
guarda las frases con tiempo por palabra dentro de project.json.

Uso:
  herramientas\\venv\\Scripts\\python.exe transcribe.py <carpeta_de_trabajo> [--model small] [--lang es]

- Usa VAD (detector de voz) para ignorar música/explosiones y evitar frases inventadas.
- Las frases con baja confianza se marcan "suspect" (suelen ser diálogo del juego en inglés,
  ruido o murmullos). El editor las muestra ocultas por defecto.
"""
import argparse
import json
import os
import sys
import time

ap = argparse.ArgumentParser()
ap.add_argument("workdir")
ap.add_argument("--model", default="small")
ap.add_argument("--lang", default="es")
ap.add_argument("--beam", type=int, default=3)
ap.add_argument("--threads", type=int, default=8)
ap.add_argument(
    "--prompt",
    default="Gameplay de GTA 6 en español dominicano. Lucia, Jason, Vice City, Leonida, Grand Theft Auto.",
    help="texto inicial para Whisper; 'none' = sin prompt (con ruido de juego el prompt se repite y alucina)",
)
ap.add_argument("--desde", type=float, default=0.0, help="transcribe solo desde este segundo del audio (los tiempos salen ABSOLUTOS)")
ap.add_argument("--hasta", type=float, default=0.0, help="hasta este segundo (0 = hasta el final)")
ap.add_argument("--salida", default=None, help="guarda las frases en ESTE archivo .json y NO toca project.json (para no pisar correcciones del usuario)")
args = ap.parse_args()
if args.prompt.strip().lower() in ("none", "ninguno", ""):
    args.prompt = None

work = os.path.abspath(args.workdir)
wav = os.path.join(work, "audio.wav")
proj_path = os.path.join(work, "project.json")
if not os.path.exists(wav) or not os.path.exists(proj_path):
    sys.exit("Falta audio.wav o project.json. Corre prep.mjs primero.")

# Los modelos viven junto a las herramientas (no en C:)
models_dir = os.path.abspath(os.path.join(os.path.dirname(sys.executable), "..", "..", "modelos"))
os.makedirs(models_dir, exist_ok=True)

import wave  # noqa: E402

import numpy as np  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402

# prep.mjs ya dejó audio.wav en 16 kHz mono: lo leemos directo (así no dependemos de la
# librería 'av' de faster-whisper, que se rompe con ciertas versiones).
with wave.open(wav, "rb") as w:
    if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
        sys.exit("audio.wav debe ser 16 kHz mono 16-bit. Vuelve a correr prep.mjs --force.")
    audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0

OFF = max(0.0, args.desde)
if OFF or args.hasta:
    a0 = int(OFF * 16000)
    a1 = int(args.hasta * 16000) if args.hasta else len(audio)
    audio = audio[a0:a1]
t0 = time.time()
print(f"Cargando modelo '{args.model}'...", flush=True)
model = WhisperModel(args.model, device="cpu", compute_type="int8", cpu_threads=args.threads, download_root=models_dir)
segments, info = model.transcribe(
    audio,
    language=args.lang,
    beam_size=args.beam,
    vad_filter=True,
    vad_parameters={"min_silence_duration_ms": 400, "speech_pad_ms": 200},
    word_timestamps=True,
    condition_on_previous_text=False,
    initial_prompt=args.prompt,
)
total = info.duration or 1
out = []
last_pct = -1
for i, s in enumerate(segments, 1):
    words = [
        {"w": w.word.strip(), "s": round(w.start + OFF, 3), "e": round(w.end + OFF, 3)}
        for w in (s.words or [])
        if w.word.strip()
    ]
    if not words:
        continue
    suspect = bool(s.avg_logprob < -1.0 or s.no_speech_prob > 0.6 or s.compression_ratio > 2.4)
    out.append(
        {
            "id": f"s{len(out) + 1}",
            "start": round(words[0]["s"], 3),
            "end": round(words[-1]["e"], 3),
            "text": " ".join(w["w"] for w in words),
            "words": words,
            "hidden": suspect,
            "suspect": suspect,
            "conf": round(float(s.avg_logprob), 2),
        }
    )
    pct = int(min(100, s.end / total * 100))
    if pct != last_pct and pct % 10 == 0:
        last_pct = pct
        print(f"PROGRESS {pct}%", flush=True)

if args.salida:
    with open(args.salida, "w", encoding="utf-8") as f:
        json.dump({"model": args.model, "lang": args.lang, "seconds": round(time.time() - t0, 1), "segments": out}, f, ensure_ascii=False, indent=1)
    print(f"TRANSCRIPCION_LISTA {len(out)} frases en {round(time.time() - t0)} s -> {args.salida}")
    sys.exit(0)

proj = json.load(open(proj_path, encoding="utf-8"))
proj["segments"] = out
proj["transcription"] = {"model": args.model, "lang": args.lang, "seconds": round(time.time() - t0, 1)}
proj["stage"] = "transcrito"
tmp = proj_path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(proj, f, ensure_ascii=False, indent=2)
os.replace(tmp, proj_path)

# versión legible para leer rápido
def mmss(t):
    return f"{int(t // 60)}:{t % 60:04.1f}"


with open(os.path.join(work, "transcript.txt"), "w", encoding="utf-8") as f:
    for s in out:
        tag = " [dudosa]" if s["suspect"] else ""
        f.write(f"[{mmss(s['start'])}-{mmss(s['end'])}] {s['id']}{tag}: {s['text']}\n")

print(f"TRANSCRIPCION_LISTA {len(out)} frases en {round(time.time() - t0)} s")
