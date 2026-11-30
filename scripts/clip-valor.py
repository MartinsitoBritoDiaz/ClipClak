"""clip-valor.py — puntúa un clip (0-100: cuánto creo que va a gustar) y busca las mejores miniaturas.
Uso: python clip-valor.py <video.mp4> <salida.json> [--texto "lo que dicen"] [--tipo gracioso] [--dir carpeta_para_miniaturas --id clipId]
Señales (de lo que mostró funcionar en las estadísticas propias: más movimiento en pantalla = mejor, solo hablar = peor):
  movimiento 35 · energía del audio (risas, gritos) 20 · gente en cuadro 15 · lo que dicen (palabras con drama) 20 · duración 10.
Miniatura: cuadro nítido, con cara grande, bien iluminado y con expresión (hay movimiento alrededor).
"""
import argparse, json, os, re, subprocess, sys
import cv2
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("video"); ap.add_argument("salida")
ap.add_argument("--texto", default=""); ap.add_argument("--tipo", default="")
ap.add_argument("--dir", default=""); ap.add_argument("--id", default="")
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

def clamp(x, lo=0.0, hi=1.0): return max(lo, min(hi, x))

movs = np.array([m["mov"] for m in muestras])
mov_prom = float(movs.mean())
mov_pico = float(np.percentile(movs, 90))
s_mov = clamp(mov_prom / 40.0) * 0.6 + clamp(mov_pico / 85.0) * 0.4

if rms:
    r = np.array(rms)
    base = float(np.median(r)) + 1e-4
    picos = float((r > base * 1.7).mean())               # fracción del clip con subidas fuertes (risas, gritos)
    fuerte = clamp((float(np.percentile(r, 90)) - 0.10) / 0.12)    # volumen alto sostenido
    s_aud = clamp(picos * 2.5) * 0.5 + fuerte * 0.5
else:
    s_aud = 0.3

pers = np.array([m["caras"] for m in muestras])
s_gente = clamp((pers.mean()) / 2.0) * 0.7 + clamp(float((pers >= 2).mean())) * 0.3

texto = (a.texto or "").lower()
LEX = [(r"\b(te amo|te quiero|beso|besar|enamorad|novi[oa]|coraz[oó]n|celos|celosa|celoso|infiel)\b", 2.1),
       (r"\b(mentiros[oa]|mentira|falso|falsa|traidor|traici[oó]n|d[ée]jame|c[aá]llate|pelea|pelear|rata|bochinche|esc[aá]ndalo)\b", 2.0),
       (r"\b(confieso|secreto|verdad|me duele|llor|perd[oó]n|sufr)\w*", 1.6),
       (r"\b(reto|apuesta|castigo|nominad|eliminad|expulsad|gan[oó]|perdi[oó]|voto|votar)\w*", 1.4),
       (r"\b(jaja|ja ja|qué vaina|que vaina|dios m[ií]o|ay no|no puede ser|loco|loca|tigre|lo que pasa)\b", 1.0)]
pts = sum(w for rx, w in LEX if re.search(rx, texto))
s_txt = clamp(pts / 3.5)
if a.tipo in ("romance", "pelea"): s_txt = max(s_txt, 0.55)
elif a.tipo in ("gracioso", "confesion", "reto"): s_txt = max(s_txt, 0.4)

s_dur = 1.0 if 12 <= dur <= 35 else (0.7 if dur < 12 and dur >= 8 or 35 < dur <= 50 else 0.4)

total = 100 * (0.35 * s_mov + 0.20 * s_aud + 0.15 * s_gente + 0.20 * s_txt + 0.10 * s_dur)
razones = []
if s_mov >= 0.55: razones.append("mucho movimiento")
elif s_mov < 0.25: razones.append("casi no hay movimiento")
if s_aud >= 0.55: razones.append("audio con energía")
elif s_aud < 0.2: razones.append("audio plano")
if s_gente >= 0.6: razones.append("varias personas")
elif s_gente < 0.2: razones.append("casi no se ven caras")
if s_txt >= 0.5: razones.append("palabras con drama")
if dur > 50: razones.append("muy largo")

# ---- miniaturas: las mejores 6 (separadas al menos 1.5 s) ----
pun = []
nit_ref = float(np.percentile([m["nit"] for m in muestras], 90)) + 1e-6
for i, m in enumerate(muestras):
    vec = [muestras[j]["mov"] for j in range(max(0, i - 1), min(len(muestras), i + 2))]
    animado = clamp(float(np.mean(vec)) / 45.0)
    s = (0.34 * clamp(m["cara"] / 0.32) + 0.22 * clamp(m["nit"] / nit_ref) + 0.14 * (1 - clamp(abs(m["bri"] - 120) / 120))
         + 0.18 * animado + 0.12 * clamp(m["caras"] / 2.0))
    if m["mov"] > 70: s -= 0.15           # corte de escena: cuadro mezclado
    if m["t"] < 0.8 or m["t"] > dur - 0.8: s -= 0.1
    pun.append((s, m["t"]))
pun.sort(reverse=True)
elegidas = []
for s, t in pun:
    if all(abs(t - u["t"]) >= 1.5 for u in elegidas):
        elegidas.append(dict(t=t, p=round(s * 100)))
    if len(elegidas) == 6: break

if a.dir and a.id:
    os.makedirs(a.dir, exist_ok=True)
    cap = cv2.VideoCapture(a.video)
    for k, e in enumerate(elegidas):
        cap.set(cv2.CAP_PROP_POS_MSEC, e["t"] * 1000)
        ok, fr = cap.read()
        if ok:
            f = os.path.join(a.dir, f"{a.id}_min{k}.jpg")
            cv2.imwrite(f, cv2.resize(fr, (360, int(360 * fr.shape[0] / fr.shape[1]))), [cv2.IMWRITE_JPEG_QUALITY, 82])
            e["img"] = os.path.basename(f)
    cap.release()

json.dump(dict(crudo=dict(mov=round(mov_prom,2), pico=round(mov_pico,2), picos=round(picos if rms else 0,2), fuerte=round(float(np.percentile(np.array(rms),90)) if rms else 0,3), caras=round(float(pers.mean()),2)), puntos=int(round(total)), razones=razones, partes=dict(movimiento=round(s_mov, 2), audio=round(s_aud, 2), gente=round(s_gente, 2), texto=round(s_txt, 2), duracion=round(s_dur, 2)),
                miniaturas=elegidas, mejorT=elegidas[0]["t"] if elegidas else None), open(a.salida, "w"), ensure_ascii=False)
print("OK", int(round(total)))
