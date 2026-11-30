"""reconocer.py — ¿quién sale en el clip? Reconocimiento facial con YuNet (detectar) + SFace (comparar), todo en CPU con OpenCV.
  python reconocer.py galeria                       → 6_PARTICIPANTES/galeria.npz con la «huella» de la cara de cada participante (fotos/<id>.jpg)
  python reconocer.py video seg.mp4 --salida q.json → [{id, nombre, corto, cuadros, parecido}] de los participantes que aparecen (más vistos primero)
Variables: CARAS_MODELO (YuNet), SFACE_MODELO. Umbral de parecido (coseno) por defecto 0.40 (SFace recomienda 0.363).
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
GENTE = os.path.join(RAIZ, "6_PARTICIPANTES")
GALERIA = os.path.join(GENTE, "galeria.npz")
for f in (YUNET, SFACE):
    if not os.path.exists(f):
        sys.exit("ERROR falta el modelo " + f)

rec = cv2.FaceRecognizerSF.create(SFACE, "")


def detectar(img, umbral=0.7):
    h, w = img.shape[:2]
    det = cv2.FaceDetectorYN.create(YUNET, "", (w, h), umbral, 0.3, 50)
    _, f = det.detect(img)
    return [] if f is None else list(f)


def huella(img, cara):
    return rec.feature(rec.alignCrop(img, cara)).flatten()


ap = argparse.ArgumentParser()
ap.add_argument("modo", choices=["galeria", "video"])
ap.add_argument("video", nargs="?")
ap.add_argument("--salida", default="")
ap.add_argument("--fps", type=float, default=2.0)
ap.add_argument("--umbral", type=float, default=0.40)
a = ap.parse_args()

if a.modo == "galeria":
    lista = json.load(open(os.path.join(GENTE, "participantes.json"), encoding="utf-8"))
    ids, feats = [], []
    for p in lista:
        f = os.path.join(GENTE, "fotos", p.get("foto") or "")
        img = cv2.imread(f)
        if img is None:
            print("AVISO sin foto:", p["nombre"])
            continue
        caras = detectar(img, 0.6)
        if not caras:
            print("AVISO no veo la cara de", p["nombre"])
            continue
        h, w = img.shape[:2]
        # la cara más grande y más centrada (en algunas fotos salen dos personas)
        c = max(caras, key=lambda r: r[2] * r[3] - 0.5 * abs(r[0] + r[2] / 2 - w / 2) * r[3])
        ids.append(p["id"])
        feats.append(huella(img, c))
    np.savez(GALERIA, ids=np.array(ids), feats=np.array(feats, dtype=np.float32))
    print(f"GALERIA_LISTA {len(ids)} participantes")
    sys.exit(0)

# --- video ---
if not os.path.exists(GALERIA):
    sys.exit("ERROR falta la galería: corre «reconocer.py galeria»")
g = np.load(GALERIA)
gid, gf = list(g["ids"]), g["feats"]
gf = gf / np.linalg.norm(gf, axis=1, keepdims=True)
lista = {p["id"]: p for p in json.load(open(os.path.join(GENTE, "participantes.json"), encoding="utf-8"))}
cap = cv2.VideoCapture(a.video)
fps0 = cap.get(cv2.CAP_PROP_FPS) or 30.0
paso = max(1, int(round(fps0 / a.fps)))
vistos = {}  # nombre → {cuadros, parecido máx}
i = muestras = 0
while True:
    ok, frame = cap.read()
    if not ok:
        break
    if i % paso == 0:
        muestras += 1
        h, w = frame.shape[:2]
        esc = min(1.0, 960.0 / w)
        peq = cv2.resize(frame, (int(w * esc), int(h * esc))) if esc < 1 else frame
        en_cuadro = set()
        for c in detectar(peq, 0.75):
            c = np.array(c, dtype=np.float32)
            c[:14] /= esc  # coordenadas y puntos de la cara al tamaño original (mejor huella)
            if c[2] < 48:
                continue  # cara muy chiquita: no se puede reconocer bien
            v = huella(frame, c)
            v = v / (np.linalg.norm(v) + 1e-9)
            sim = gf @ v
            k = int(np.argmax(sim))
            if sim[k] >= a.umbral:
                nom = lista.get(gid[k], {}).get("nombre", gid[k])
                if nom in en_cuadro:
                    continue
                en_cuadro.add(nom)
                d = vistos.setdefault(nom, {"id": gid[k], "nombre": nom, "corto": lista.get(gid[k], {}).get("corto", nom), "cuadros": 0, "parecido": 0.0})
                d["cuadros"] += 1
                d["parecido"] = round(max(d["parecido"], float(sim[k])), 3)
    i += 1
cap.release()
# solo quien aparece de verdad (≥ 2 cuadros o ≥ 10 % del clip); los más vistos primero
res = sorted([d for d in vistos.values() if d["cuadros"] >= max(2, 0.1 * muestras)], key=lambda d: (-d["cuadros"], -d["parecido"]))
txt = json.dumps(res, ensure_ascii=False)
if a.salida:
    open(a.salida, "w", encoding="utf-8").write(txt)
print(f"RECONOCIDOS {len(res)} de {muestras} cuadros: " + ", ".join(f"{d['nombre']} ({d['cuadros']}, {d['parecido']})" for d in res))
