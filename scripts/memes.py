"""memes.py — imágenes tipo MEME de reacción (SIN texto) con las expresiones de los participantes, sacadas del video del directo en 1080p.
Para cada tramo: detecta caras grandes y nítidas (YuNet) → quién es (SFace + galería de 6_PARTICIPANTES) → qué expresión tiene (FER+ de 8 emociones)
→ se queda con los mejores cuadros, variados (distintos participantes y expresiones) → recorte 4:5 (1080×1350) centrado en la cara + logo pequeño «No Corre a Na'».

Uso: python memes.py <video.mp4> --salida <carpeta> --prefijo m0271 [--max 6] [--umbral 0.30] [--solo-conocidos] [--debug]
Escribe <carpeta>/<prefijo>_<participante>_<expresion>_<n>.jpg y imprime  MEMES_LISTOS <n>  (+ la lista en --json).
Variables: GTA_DIR (carpeta del proyecto), CARAS_MODELO, SFACE_MODELO, EMOCION_MODELO.
"""
import argparse
import json
import os
import sys

import cv2
import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.environ.get("GTA_DIR") or os.path.join(AQUI, "..")
MOD = os.path.join(RAIZ, "herramientas", "modelos")
YUNET = os.environ.get("CARAS_MODELO") or os.path.join(MOD, "face_yunet.onnx")
SFACE = os.environ.get("SFACE_MODELO") or os.path.join(MOD, "face_sface.onnx")
FER = os.environ.get("EMOCION_MODELO") or os.path.join(MOD, "emotion_ferplus.onnx")
GENTE = os.path.join(RAIZ, "6_PARTICIPANTES")
LOGO = os.path.join(RAIZ, "diseno", "logo-burbuja.png")
for f in (YUNET, SFACE, FER):
    if not os.path.exists(f):
        sys.exit("ERROR falta el modelo " + f)

EMO = ["neutral", "happiness", "surprise", "sadness", "anger", "disgust", "fear", "contempt"]
ES = {"neutral": "serio", "happiness": "risa", "surprise": "sorpresa", "sadness": "tristeza", "anger": "enojo", "disgust": "asco", "fear": "susto", "contempt": "de lado"}
# qué tan «memeable» es cada expresión (la cara seria casi nunca sirve)
PESO = {"neutral": 0.15, "happiness": 1.0, "surprise": 1.15, "sadness": 0.8, "anger": 1.0, "disgust": 1.15, "fear": 0.95, "contempt": 1.0}

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("--salida", required=True)
ap.add_argument("--prefijo", default="m")
ap.add_argument("--max", type=int, default=6)
ap.add_argument("--fps", type=float, default=3.0)
ap.add_argument("--umbral", type=float, default=0.30, help="parecido mínimo (coseno) con la foto del participante")
ap.add_argument("--min-cara", type=int, default=115, help="ancho mínimo de la cara en el video original (px)")
ap.add_argument("--solo-conocidos", action="store_true", help="solo participantes con foto en 6_PARTICIPANTES (por defecto también salen caras no identificadas)")
ap.add_argument("--escenas", type=int, default=-1, help="cuántas fotos de ESCENA (varias personas / el ambiente) en vez de primeros planos; -1 = un tercio del máximo")
ap.add_argument("--json", default="")
ap.add_argument("--debug", action="store_true")
a = ap.parse_args()
os.makedirs(a.salida, exist_ok=True)

rec = cv2.FaceRecognizerSF.create(SFACE, "")
fer = cv2.dnn.readNetFromONNX(FER)

# galería de participantes
lista = {}
try:
    lista = {p["id"]: p for p in json.load(open(os.path.join(GENTE, "participantes.json"), encoding="utf-8"))}
    g = np.load(os.path.join(GENTE, "galeria.npz"))
    gid, gf = list(g["ids"]), g["feats"]
    gf = gf / np.linalg.norm(gf, axis=1, keepdims=True)
except Exception:
    gid, gf = [], np.zeros((0, 128), dtype=np.float32)


def emocion(gris_cara):
    x = cv2.resize(gris_cara, (64, 64)).astype(np.float32)
    fer.setInput(x.reshape(1, 1, 64, 64))
    z = fer.forward().flatten()
    p = np.exp(z - z.max())
    return p / p.sum()


cap = cv2.VideoCapture(a.video)
W0, H0 = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
fps0 = cap.get(cv2.CAP_PROP_FPS) or 30.0
if H0 < 700:
    print(f"MEMES_OMITIDO el video es de {W0}×{H0}: muy chico para una imagen nítida")
    sys.exit(3)
esc = min(1.0, 960.0 / W0)
det = cv2.FaceDetectorYN.create(YUNET, "", (int(W0 * esc), int(H0 * esc)), 0.8, 0.3, 50)
paso = max(1, int(round(fps0 / a.fps)))

escenas = []  # fotos de escena: [(score, t, jpg_bytes, datos, quienes)]
K0 = H0 / 1080.0
TOPE = int(112 * K0)  # franja de arriba con el contador de espectadores y el logo del canal: las escenas se recortan por debajo


def candidata_escena(frame, peq, caras, t):
    """Foto de ESCENA: cuadro nítido y bien iluminado con gente (mejor si son 2 a 5), recorte 4:5 por debajo del HUD."""
    chico = cv2.resize(cv2.cvtColor(peq, cv2.COLOR_BGR2GRAY), (480, int(480 * peq.shape[0] / peq.shape[1])))
    brillo, contraste = float(chico.mean()), float(chico.std())
    if not (55 < brillo < 205) or contraste < 38:
        return
    nit = float(cv2.Laplacian(chico, cv2.CV_64F).var())
    if nit < 60:
        return
    lis = []
    if caras is not None:
        for c in caras:
            c = np.array(c, dtype=np.float32)
            c[:14] /= esc
            x, y, w, h = [float(v) for v in c[:4]]
            if w >= 45 and y + h > TOPE:
                lis.append((x, y, w, h, c))
    n = len(lis)
    if n == 0:
        return
    sc = 0.45 * min(1.0, nit / 400) + 0.35 * min(n, 4) / 4 + 0.20 * min(1.0, contraste / 70)
    if n > 6:
        sc *= 0.8
    ch = H0 - TOPE
    cw = int(ch * 0.8)
    centros = [x + w / 2 for (x, y, w, h, c) in lis]
    opciones = [sum(centros) / n - cw / 2, min(centros) - cw * 0.2, max(centros) - cw * 0.8]
    def dentro(xa):
        return sum(1 for (x, y, w, h, c) in lis if x >= xa and x + w <= xa + cw)
    xa = int(min(max(0, max(opciones, key=lambda o: (dentro(min(max(0, o), W0 - cw)), -abs(o - opciones[0])))), W0 - cw))
    cubiertas = [(x, y, w, h, c) for (x, y, w, h, c) in lis if x >= xa and x + w <= xa + cw]
    if not cubiertas:
        return
    if len(escenas) >= 8 and sc <= min(e[0] for e in escenas):
        return
    if any(abs(t - e[1]) < 20.0 and e[0] >= sc for e in escenas):
        return
    ok2, jpg = cv2.imencode(".jpg", frame[TOPE:TOPE + ch, xa:xa + cw], [cv2.IMWRITE_JPEG_QUALITY, 96])
    if not ok2:
        return
    quienes = []
    if len(gid):
        for (x, y, w, h, c) in cubiertas:
            if w < 60:
                continue
            v = rec.feature(rec.alignCrop(frame, c)).flatten()
            v = v / (np.linalg.norm(v) + 1e-9)
            sj = gf @ v
            j = int(np.argmax(sj))
            if float(sj[j]) >= a.umbral and gid[j] not in quienes:
                quienes.append(gid[j])
    escenas[:] = [e for e in escenas if abs(t - e[1]) >= 20.0]
    escenas.append((sc, t, jpg.tobytes(), {"caras": len(cubiertas), "nitidez": round(nit)}, quienes))
    escenas.sort(key=lambda e: -e[0])
    del escenas[8:]


cand = {}  # (quién, emoción) → mejores [(score, t, jpg_bytes, datos)]
i = vistos = 0
while True:
    ok, frame = cap.read()
    if not ok:
        break
    if i % paso:
        i += 1
        continue
    i += 1
    t = (i - 1) / fps0
    peq = cv2.resize(frame, (int(W0 * esc), int(H0 * esc))) if esc < 1 else frame
    _, caras = det.detect(peq)
    if a.escenas != 0 and (i - 1) % (paso * 3) == 0:
        candidata_escena(frame, peq, caras, t)
    if caras is None:
        continue
    for c in caras:
        c = np.array(c, dtype=np.float32)
        c[:14] /= esc
        x, y, w, h = [float(v) for v in c[:4]]
        if w < a.min_cara or x < 0 or y < 0 or x + w > W0 or y + h > H0:
            continue  # chica o cortada por el borde
        # de frente (nariz entre los ojos): las expresiones de perfil casi nunca salen bien
        ojo_d, ojo_i, nariz = c[4:6], c[6:8], c[8:10]
        dist = max(1.0, abs(ojo_d[0] - ojo_i[0]))
        yaw = abs(nariz[0] - (ojo_d[0] + ojo_i[0]) / 2) / dist
        if yaw > 0.42:
            continue
        m = int(0.08 * w)
        x0, y0, x1, y1 = max(0, int(x) - m), max(0, int(y) - m), min(W0, int(x + w) + m), min(H0, int(y + h) + m)
        roi = frame[y0:y1, x0:x1]
        if roi.size == 0:
            continue
        gris = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        nitidez = float(cv2.Laplacian(cv2.resize(gris, (128, 128)), cv2.CV_64F).var())
        if nitidez < 18:
            continue  # movida / borrosa
        p = emocion(gris)
        k = int(np.argmax(p))
        emo, pe = EMO[k], float(p[k])
        # quién es
        quien, sim = None, 0.0
        if len(gid):
            v = rec.feature(rec.alignCrop(frame, c)).flatten()
            v = v / (np.linalg.norm(v) + 1e-9)
            s = gf @ v
            j = int(np.argmax(s))
            sim = float(s[j])
            if sim >= a.umbral:
                quien = gid[j]
        if a.debug:
            print(f"t={t:5.1f} cara={int(w)}px yaw={yaw:.2f} nitidez={nitidez:5.0f} {emo}={pe:.2f} quien={quien} sim={sim:.2f}")
        if quien is None and a.solo_conocidos:
            continue
        quien = quien or "participante"
        vistos += 1
        # puntaje: expresión fuerte + cara grande + nítida + de frente
        score = pe * PESO[emo] * (0.55 + 0.45 * min(1.0, w / 330)) * (0.55 + 0.45 * min(1.0, nitidez / 140)) * (1.0 - 0.5 * yaw)
        # recorte 4:5 centrado en la cara (cabeza y hombros), guardado como JPEG en memoria
        ch = int(min(H0, max(h * 3.2, 1.0)))  # cara grande en el cuadro (tipo reacción)
        cw = int(ch * 0.8)
        cx, cy = x + w / 2, y + h / 2
        xa = int(min(max(0, cx - cw / 2), W0 - cw))
        ya = int(min(max(0, cy - 0.40 * ch), H0 - ch))
        # el directo trae un contador de espectadores arriba a la izquierda y el logo del canal arriba a la derecha: el recorte no debe incluirlos
        K = H0 / 1080.0
        tope = int(112 * K)
        toca_hud = (xa < 340 * K or xa + cw > W0 - 270 * K) and ya < tope
        if toca_hud:
            ya = tope
            if ya + ch > H0 or y < ya + 0.04 * ch:
                continue  # no se puede evitar sin cortar la cabeza: se descarta
        crop = frame[ya:ya + ch, xa:xa + cw]
        ok2, jpg = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 96])
        if not ok2:
            continue
        lst = cand.setdefault((quien, emo), [])
        if any(abs(t - q[1]) < 2.0 for q in lst):  # fotos casi iguales (misma toma): se queda la mejor
            q = min((q for q in lst if abs(t - q[1]) < 2.0), key=lambda q: q[0])
            if score > q[0]:
                lst.remove(q)
            else:
                continue
        lst.append((score, t, jpg.tobytes(), {"cara": int(w), "nitidez": round(nitidez), "prob": round(pe, 2), "parecido": round(sim, 2)}))
        lst.sort(key=lambda q: -q[0])
        del lst[3:]
cap.release()

# elegir variado: distintos participantes y distintas expresiones (cada repetición pesa menos)
todos = [(s, t, jb, d, quien, emo) for (quien, emo), l in cand.items() for (s, t, jb, d) in l]
elegidos, por_quien, por_emo = [], {}, {}
N_ESC = a.escenas if a.escenas >= 0 else (a.max // 3)
LIM_CARAS = max(1, a.max - N_ESC)
while todos and len(elegidos) < LIM_CARAS:
    todos.sort(key=lambda r: -(r[0] * (0.55 ** por_quien.get(r[4], 0)) * (0.5 ** por_emo.get(r[5], 0))))
    r = todos.pop(0)
    if r[0] * PESO["neutral"] < 0 or (r[5] == "neutral" and elegidos):  # una cara seria como mucho, y solo si no hay otra cosa
        continue
    elegidos.append(r)
    por_quien[r[4]] = por_quien.get(r[4], 0) + 1
    por_emo[r[5]] = por_emo.get(r[5], 0) + 1

# render final: 2160×2700 (el directo es 1080p: se agranda ×2 con Lanczos + nitidez; Instagram baja a 1080 al publicar) + logo pequeño abajo a la derecha
ES_ = 2
OW, OH = 1080 * ES_, 1350 * ES_
logo = None
if os.path.exists(LOGO):
    logo = cv2.imread(LOGO, cv2.IMREAD_UNCHANGED)
res, n_por = [], {}
for (s, t, jb, d, quien, emo) in sorted(elegidos, key=lambda r: -r[0]):
    img = cv2.imdecode(np.frombuffer(jb, np.uint8), cv2.IMREAD_COLOR)
    img = cv2.resize(img, (OW, OH), interpolation=cv2.INTER_LANCZOS4)
    blur = cv2.GaussianBlur(img, (0, 0), 2.2 * ES_)
    img = cv2.addWeighted(img, 1.55, blur, -0.55, 0)  # un poco de nitidez: el recorte se amplía ~2×
    if logo is not None:
        lw = 250 * ES_
        lh = int(logo.shape[0] * lw / logo.shape[1])
        lg = cv2.resize(logo, (lw, lh), interpolation=cv2.INTER_AREA)
        xo, yo = OW - lw - 34 * ES_, OH - lh - 40 * ES_
        al = lg[:, :, 3:4].astype(np.float32) / 255.0
        img[yo:yo + lh, xo:xo + lw] = (lg[:, :, :3] * al + img[yo:yo + lh, xo:xo + lw] * (1 - al)).astype(np.uint8)
    k = n_por[(quien, emo)] = n_por.get((quien, emo), 0) + 1
    nombre = f"{a.prefijo}_{quien}_{ES[emo].replace(' ', '')}_{k}.jpg"
    cv2.imwrite(os.path.join(a.salida, nombre), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
    p = lista.get(quien, {})
    res.append({"archivo": nombre, "participante": quien, "nombre": p.get("corto") or p.get("nombre") or "Participante", "expresion": ES[emo], "emocion": emo, "t": round(t, 1), "score": round(float(s), 3), **d})
# escenas: las mejores y separadas en el tiempo; si faltaron primeros planos, se completan con más escenas (hasta 2 más)
extra = min(2, max(0, LIM_CARAS - len(elegidos)))
fin = []
for e in sorted(escenas, key=lambda e: -e[0]):
    if len(fin) >= N_ESC + extra:
        break
    if all(abs(e[1] - f[1]) >= 20.0 for f in fin):
        fin.append(e)
for k, (s, t, jb, d, quienes) in enumerate(fin, 1):
    img = cv2.imdecode(np.frombuffer(jb, np.uint8), cv2.IMREAD_COLOR)
    img = cv2.resize(img, (OW, OH), interpolation=cv2.INTER_LANCZOS4)
    blur = cv2.GaussianBlur(img, (0, 0), 2.2 * ES_)
    img = cv2.addWeighted(img, 1.35, blur, -0.35, 0)
    if logo is not None:
        lw = 250 * ES_
        lh = int(logo.shape[0] * lw / logo.shape[1])
        lg = cv2.resize(logo, (lw, lh), interpolation=cv2.INTER_AREA)
        xo, yo = OW - lw - 34 * ES_, OH - lh - 40 * ES_
        al = lg[:, :, 3:4].astype(np.float32) / 255.0
        img[yo:yo + lh, xo:xo + lw] = (lg[:, :, :3] * al + img[yo:yo + lh, xo:xo + lw] * (1 - al)).astype(np.uint8)
    nombre = f"{a.prefijo}_escena_{k}.jpg"
    cv2.imwrite(os.path.join(a.salida, nombre), img, [cv2.IMWRITE_JPEG_QUALITY, 92])
    nombres = [(lista.get(q, {}).get("corto") or lista.get(q, {}).get("nombre") or q) for q in quienes]
    res.append({"archivo": nombre, "participante": "escena", "nombre": "Escena", "expresion": "escena", "emocion": "escena", "tipo": "escena", "participantes": nombres, "t": round(t, 1), "score": round(float(s), 3), **d})
if a.json:
    open(a.json, "w", encoding="utf-8").write(json.dumps(res, ensure_ascii=False))
print(f"MEMES_LISTOS {len(res)} (de {vistos} caras buenas, {len(fin)} escenas): " + ", ".join(f"{r['nombre']} {r['expresion']}" for r in res))
