"""senales-audio.py — señales BARATAS del audio de un trozo (1 valor por segundo), sin transcribir nada:
  rms  = volumen en dB
  hf   = parte de la energía que está en agudos (1,5–6 kHz): sube con gritos y voces alteradas
  voz  = fracción del segundo con voz humana (detector de voz Silero que ya trae faster-whisper)
Uso: python senales-audio.py <audio_o_video> <salida.json>     (usa ffmpeg del PATH; FFMPEG_BIN si está definida)
"""
import json
import os
import subprocess
import sys

import numpy as np

src, out = sys.argv[1], sys.argv[2]
ffmpeg = os.environ.get("FFMPEG_BIN") or "ffmpeg"
p = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                   stdout=subprocess.PIPE, stderr=subprocess.PIPE)
if p.returncode != 0 or not p.stdout:
    sys.exit("ERROR no pude leer el audio: " + p.stderr.decode("utf-8", "ignore")[-300:])
x = np.frombuffer(p.stdout, dtype=np.int16).astype(np.float32) / 32768.0
SR = 16000
n = len(x) // SR
rms, hf = [], []
freqs = np.fft.rfftfreq(SR, 1.0 / SR)
alta = (freqs >= 1500) & (freqs <= 6000)
total = (freqs >= 100) & (freqs <= 6000)
for t in range(n):
    s = x[t * SR:(t + 1) * SR]
    rms.append(round(float(20 * np.log10(np.sqrt(np.mean(s * s)) + 1e-5)), 2))
    sp = np.abs(np.fft.rfft(s)) ** 2
    hf.append(round(float(sp[alta].sum() / (sp[total].sum() + 1e-9)), 4))
    if t % 300 == 0:
        print(f"PROGRESO {t}/{n}", flush=True)

voz = [0.0] * n
try:
    from faster_whisper.vad import VadOptions, get_speech_timestamps
    ts = get_speech_timestamps(x, VadOptions(min_silence_duration_ms=300, speech_pad_ms=100))
    for d in ts:
        a, b = d["start"], d["end"]
        if b > len(x) * 1.5:  # por si algún día vienen en segundos y no en muestras
            a, b = a * SR, b * SR
        for t in range(int(a // SR), min(n, int(b // SR) + 1)):
            lo, hi = max(a, t * SR), min(b, (t + 1) * SR)
            if hi > lo:
                voz[t] = round(min(1.0, voz[t] + (hi - lo) / SR), 3)
except Exception as e:  # sin VAD se sigue con volumen y agudos
    print("AVISO sin detector de voz: " + str(e), flush=True)

with open(out, "w", encoding="utf-8") as f:
    json.dump({"segundos": n, "rms": rms, "hf": hf, "voz": voz}, f)
print(f"SENALES_LISTAS {n} s", flush=True)
