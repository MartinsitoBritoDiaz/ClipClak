# -*- coding: utf-8 -*-
"""transcribir-segmentos.py — transcribe el AUDIO de un video de YouTube (faster-whisper small, CPU, int8) y guarda frases con su tiempo.
Sirve para encontrar momentos en videos SIN subtítulos (o cuando YouTube no deja bajarlos). El filtro de voz (VAD) salta el silencio y la música,
así un video de gameplay sin comentarios termina casi enseguida.

Uso:  herramientas\\venv\\Scripts\\python.exe -I transcribir-segmentos.py <audio_16k_mono.wav> --salida frases.json [--model small] [--lang es]
Salida: {"idioma":"es","duracion":123.4,"segments":[{"t0":1.2,"t1":4.5,"texto":"..."}],"segundos":40.1}
Imprime PROGRESO <segundo alcanzado>/<segundos totales> mientras trabaja.
"""
import argparse, json, os, sys, time, wave

ap = argparse.ArgumentParser()
ap.add_argument('audio')
ap.add_argument('--salida', required=True)
ap.add_argument('--model', default='small')
ap.add_argument('--lang', default='')            # vacío = detectar el idioma solo
ap.add_argument('--threads', type=int, default=6)
ap.add_argument('--beam', type=int, default=1)    # 1 = rápido; para encontrar palabras no hace falta más
a = ap.parse_args()

models_dir = os.path.abspath(os.path.join(os.path.dirname(sys.executable), '..', '..', 'modelos'))
import numpy as np  # noqa: E402
from faster_whisper import WhisperModel  # noqa: E402

with wave.open(a.audio, 'rb') as w:
    if w.getframerate() != 16000 or w.getnchannels() != 1 or w.getsampwidth() != 2:
        sys.exit('ERROR el audio debe ser WAV 16 kHz mono 16-bit')
    audio = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
dur = len(audio) / 16000.0
t0 = time.time()
print('ETAPA Cargando el modelo', flush=True)
model = WhisperModel(a.model, device='cpu', compute_type='int8', cpu_threads=a.threads, download_root=models_dir)
segs, info = model.transcribe(audio, language=a.lang or None, beam_size=a.beam, vad_filter=True,
                              vad_parameters={'min_silence_duration_ms': 500, 'speech_pad_ms': 200}, condition_on_previous_text=False, word_timestamps=False)
out = []
print('ETAPA Escuchando', flush=True)
for s in segs:
    t = s.text.strip()
    if t:
        out.append({'t0': round(float(s.start), 1), 't1': round(float(s.end), 1), 'texto': t})
    print(f'PROGRESO {int(s.end)}/{int(dur)}', flush=True)
print(f'PROGRESO {int(dur)}/{int(dur)}', flush=True)
with open(a.salida, 'w', encoding='utf-8') as f:
    json.dump({'idioma': info.language, 'prob': round(float(info.language_probability), 2), 'duracion': round(dur, 1), 'segments': out, 'segundos': round(time.time() - t0, 1)}, f, ensure_ascii=False)
print(f'TRANSCRIPCION_LISTA {len(out)} frases en {round(time.time() - t0)} s')
