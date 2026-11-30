"""clip-sensor.py — SENSOR: mide un clip y devuelve señales crudas en JSON (sin decidir nada). La puntuación y la miniatura se deciden en src/domain/clip.
Uso: python clip-sensor.py <video.mp4> <salida.json>
"""
import argparse, json, os, re, subprocess, sys
import cv2
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("video"); ap.add_argument("salida")
a = ap.parse_args()

aqui = os.path.dirname(os.path.abspath(__file__))
MODELO = os.environ.get("CARAS_MODELO") or os.path.join(aqui, "..", "herramientas", "modelos", "face_yunet.onnx")
det = cv2.FaceDetectorYN.create(MODELO, "", (320, 320), 0.7, 0.3, 50) if os.path.exists(MODELO) else None

cap = cv2.VideoCapture(a.video)
fps = cap.get(cv2.CAP_PROP_FPS) or 30
n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
dur = n / fps if n else 0
if dur <= 0:
    sys.exit("ERROR no pude leer el video")

PASO = 0.5  # segundos entre cuadros que miro
ts = [round(t, 2) for t in np.arange(0.3, max(0.4, dur - 0.3), PASO)]
muestras, prev = [], None
for t in ts:
    cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000)
    ok, fr = cap.read()
    if not ok:
        continue
    h, w = fr.shape[:2]
    g = cv2.cvtColor(cv2.resize(fr, (96, int(96 * h / w))), cv2.COLOR_BGR2GRAY).astype(np.float32)
    mov = float(np.mean(np.abs(g - prev))) if prev is not None and prev.shape == g.shape else 0.0
    prev = g
    # solo la parte de la imagen (sin la franja de arriba ni el pie de las tarjetas): centro del cuadro
    cy0, cy1 = int(h * 0.18), int(h * 0.85)
    centro = fr[cy0:cy1]
    gc = cv2.cvtColor(centro, cv2.COLOR_BGR2GRAY)
    nitidez = float(cv2.Laplacian(cv2.resize(gc, (360, int(360 * gc.shape[0] / gc.shape[1]))), cv2.CV_64F).var())
    brillo = float(gc.mean())
    caras, mayor = 0, 0.0
    if det is not None:
        sw = 480; sh = int(480 * centro.shape[0] / centro.shape[1])
        det.setInputSize((sw, sh))
        _, f = det.detect(cv2.resize(centro, (sw, sh)))
        if f is not None:
            caras = len(f); mayor = max(float(r[2]) / sw for r in f)
    muestras.append(dict(t=t, mov=mov, nit=nitidez, bri=brillo, caras=caras, cara=mayor))
cap.release()
if not muestras:
    sys.exit("ERROR sin cuadros")

# ---- audio: energía y picos (risas / gritos) ----
rms = []
try:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", a.video, "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True, timeout=120).stdout
    x = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    v = 8000  # 0.5 s
    rms = [float(np.sqrt(np.mean(x[i:i + v] ** 2))) for i in range(0, max(0, len(x) - v), v)]
except Exception:
    pass

movs = np.array([m["mov"] for m in muestras])
pers = np.array([m["caras"] for m in muestras])
r = np.array(rms) if rms else np.array([])
base = float(np.median(r)) + 1e-4 if len(r) else 0.0
json.dump(dict(
    duracion=round(dur, 2),
    movProm=round(float(movs.mean()), 3), movPico=round(float(np.percentile(movs, 90)), 3),
    audioPicos=round(float((r > base * 1.7).mean()), 3) if len(r) else None,
    audioFuerte=round(float(np.percentile(r, 90)), 4) if len(r) else None,
    carasProm=round(float(pers.mean()), 3), carasDosOMas=round(float((pers >= 2).mean()), 3),
    cuadros=[dict(t=m["t"], mov=round(m["mov"], 2), nit=round(m["nit"], 1), bri=round(m["bri"], 1), caras=m["caras"], cara=round(m["cara"], 3)) for m in muestras],
), open(a.salida, "w"))
print("OK")
