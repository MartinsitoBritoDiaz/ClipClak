"""transcribir-candidatos.py — transcribe SOLO los tramos que se le piden (no todo el directo) con faster-whisper (CPU, int8).
Uso: python transcribir-candidatos.py <audio_o_video> <tramos.json> <salida.json> [--model small] [--lang es]
  tramos.json = [{"id": "x", "start": 123.0, "end": 173.0}, ...]   (segundos dentro del archivo)
  salida.json = [{"id": "x", "start":…, "end":…, "segmentos": [{"start","end","text","words":[{"w","s","e"}],"dudosa":bool}]}]  (tiempos ABSOLUTOS del archivo)
Whisper small ≈ 0,15–0,18× el tiempo real en esta laptop. Sin initial_prompt a propósito (con ruido hace que se invente frases).
"""
import argparse
import json
import os
import subprocess
import sys
import time

import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("tramos")
ap.add_argument("salida")
ap.add_argument("--model", default="small")
ap.add_argument("--lang", default="es")
ap.add_argument("--beam", type=int, default=2)
ap.add_argument("--threads", type=int, default=min(8, os.cpu_count() or 4))
a = ap.parse_args()

ffmpeg = os.environ.get("FFMPEG_BIN") or "ffmpeg"
models_dir = os.environ.get("WHISPER_MODELOS") or os.path.abspath(os.path.join(os.path.dirname(sys.executable), "..", "..", "modelos"))  # herramientas/modelos


def cortar(start, dur):
    p = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-ss", str(max(0, start)), "-t", str(dur), "-i", a.src,
                        "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    return np.frombuffer(p.stdout, dtype=np.int16).astype(np.float32) / 32768.0


from faster_whisper import WhisperModel  # noqa: E402

tramos = json.load(open(a.tramos, encoding="utf-8-sig"))
t_all = time.time()
print(f"Cargando Whisper '{a.model}'…", flush=True)
model = WhisperModel(a.model, device="cpu", compute_type="int8", cpu_threads=a.threads, download_root=models_dir)
res = []
for i, c in enumerate(tramos, 1):
    s0, e0 = float(c["start"]), float(c["end"])
    wav = cortar(s0, e0 - s0)
    t1 = time.time()
    segs, _ = model.transcribe(wav, language=(None if a.lang in ('auto', '') else a.lang), beam_size=a.beam, vad_filter=True,
                               vad_parameters={"min_silence_duration_ms": 400, "speech_pad_ms": 200},
                               word_timestamps=True, condition_on_previous_text=False)
    out = []
    for s in segs:
        words = [{"w": w.word.strip(), "s": round(s0 + w.start, 2), "e": round(s0 + w.end, 2)} for w in (s.words or []) if w.word.strip()]
        if not words:
            continue
        dudosa = bool(s.avg_logprob < -1.0 or s.no_speech_prob > 0.6 or s.compression_ratio > 2.4)
        out.append({"start": words[0]["s"], "end": words[-1]["e"], "text": " ".join(w["w"] for w in words), "words": words, "dudosa": dudosa})
    res.append({"id": c["id"], "start": s0, "end": e0, "segmentos": out})
    print(f"PROGRESO {i}/{len(tramos)} · {len(out)} frases · {time.time() - t1:.0f} s", flush=True)

with open(a.salida, "w", encoding="utf-8") as f:
    json.dump(res, f, ensure_ascii=False)
print(f"TRANSCRIPCION_LISTA {len(res)} tramos en {round(time.time() - t_all)} s", flush=True)
