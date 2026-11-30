"""transcribe-ventanas.py — transcribe SOLO algunos tramos del audio de un directo (los candidatos),
con faster-whisper (CPU, int8), y guarda las frases con tiempo ABSOLUTO (segundos del directo) en project.json.

Se usa cuando YouTube todavía no generó subtítulos automáticos: transcribir las 2 h del directo en una
compu lenta tardaría horas; unos 14 tramos de ~50 s tardan minutos.

Uso:
  herramientas\\venv\\Scripts\\python.exe transcribe-ventanas.py <carpeta_de_trabajo> [--model small] [--lang es]

Lee  <carpeta>\\candidatos_audio.json  = [{"rank":1,"start":123.0,"end":173.0,...}]
Lee  <carpeta>\\audio_stream.m4a  (o el archivo de audio que empiece por audio_stream)
Necesita la variable de entorno FFMPEG_BIN (ruta a ffmpeg.exe) o ffmpeg en el PATH.
No usa initial_prompt a propósito: con ruido de juego hace que Whisper repita el prompt y alucine.
"""
import argparse
import glob
import json
import os
import subprocess
import sys
import time

ap = argparse.ArgumentParser()
ap.add_argument("workdir")
ap.add_argument("--model", default="small")
ap.add_argument("--lang", default="es")
ap.add_argument("--beam", type=int, default=3)
ap.add_argument("--threads", type=int, default=8)
args = ap.parse_args()

work = os.path.abspath(args.workdir)
proj_path = os.path.join(work, "project.json")
cand_path = os.path.join(work, "candidatos_audio.json")
if not os.path.exists(proj_path) or not os.path.exists(cand_path):
    sys.exit("Falta project.json o candidatos_audio.json (corre: node stream.mjs momentos-audio <carpeta>).")
audios = sorted(glob.glob(os.path.join(work, "audio_stream.*")))
if not audios:
    sys.exit("Falta audio_stream.* en la carpeta de trabajo.")
audio_file = audios[0]
ffmpeg = os.environ.get("FFMPEG_BIN") or "ffmpeg"

models_dir = os.path.abspath(os.path.join(os.path.dirname(sys.executable), "..", "..", "modelos"))
os.makedirs(models_dir, exist_ok=True)

import numpy as np  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402


def cut(start, dur):
    """Audio de un tramo, 16 kHz mono, como float32."""
    p = subprocess.run(
        [ffmpeg, "-hide_banner", "-loglevel", "error", "-ss", str(max(0, start)), "-t", str(dur), "-i", audio_file,
         "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True,
    )
    return np.frombuffer(p.stdout, dtype=np.int16).astype(np.float32) / 32768.0


cands = json.load(open(cand_path, encoding="utf-8-sig"))
t_all = time.time()
print(f"Cargando modelo '{args.model}'...", flush=True)
model = WhisperModel(args.model, device="cpu", compute_type="int8", cpu_threads=args.threads, download_root=models_dir)

out = []
for i, c in enumerate(cands, 1):
    s0, e0 = float(c["start"]), float(c["end"])
    wav = cut(s0, e0 - s0)
    t1 = time.time()
    segs, _ = model.transcribe(
        wav,
        language=args.lang,
        beam_size=args.beam,
        vad_filter=True,
        vad_parameters={"min_silence_duration_ms": 400, "speech_pad_ms": 200},
        word_timestamps=True,
        condition_on_previous_text=False,
    )
    texts = []
    for s in segs:
        words = [
            {"w": w.word.strip(), "s": round(s0 + w.start, 3), "e": round(s0 + w.end, 3)}
            for w in (s.words or [])
            if w.word.strip()
        ]
        if not words:
            continue
        suspect = bool(s.avg_logprob < -1.0 or s.no_speech_prob > 0.6 or s.compression_ratio > 2.4)
        out.append({
            "start": round(words[0]["s"], 3),
            "end": round(words[-1]["e"], 3),
            "text": " ".join(w["w"] for w in words),
            "words": words,
            "hidden": suspect,
            "suspect": suspect,
            "conf": round(float(s.avg_logprob), 2),
        })
        texts.append(out[-1]["text"])
    c["texto"] = " ".join(texts)
    print(f"VENTANA {i}/{len(cands)} ({s0:.0f}-{e0:.0f} s) · {len(texts)} frases · {time.time() - t1:.0f} s", flush=True)

out.sort(key=lambda x: x["start"])
for n, s in enumerate(out, 1):
    s["id"] = f"s{n}"

proj = json.load(open(proj_path, encoding="utf-8-sig"))
proj["segments"] = out
proj["transcription"] = {"model": args.model, "lang": args.lang, "ventanas": len(cands), "seconds": round(time.time() - t_all, 1), "origen": "whisper-ventanas"}
proj["stage"] = "transcrito (solo candidatos)"
tmp = proj_path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(proj, f, ensure_ascii=False, indent=2)
os.replace(tmp, proj_path)

with open(cand_path, "w", encoding="utf-8") as f:
    json.dump(cands, f, ensure_ascii=False, indent=1)


def mmss(t):
    return f"{int(t // 3600)}:{int(t % 3600 // 60):02d}:{t % 60:04.1f}"


with open(os.path.join(work, "transcript.txt"), "w", encoding="utf-8") as f:
    for s in out:
        tag = " [dudosa]" if s["suspect"] else ""
        f.write(f"[{mmss(s['start'])}-{mmss(s['end'])}] {s['id']}{tag}: {s['text']}\n")

print(f"TRANSCRIPCION_LISTA {len(out)} frases en {round(time.time() - t_all)} s")
