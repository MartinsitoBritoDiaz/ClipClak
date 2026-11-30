"""caras.py — detecta caras con YuNet (OpenCV). Corre con el Python del entorno de la skill beyondgtaclips (el venv de GTA no trae OpenCV):
  C:\\Users\\<usuario>\\.beyondgtaclips\\venv\\Scripts\\python.exe caras.py imagenes a.jpg b.jpg …      → JSON [{img, w, h, caras:[{x,y,w,h,score,lm:[[x,y]*5]}]}]
  … caras.py video seg.mp4 --fps 6 --ancho 640 --salida caras.json                                    → por cada cuadro muestreado: caras + movimiento de la boca
La boca se mueve → probablemente esa persona está hablando: mov = diferencia media (0-255) de la zona de la boca entre cuadros seguidos.
Variable CARAS_MODELO = ruta de face_yunet.onnx (por defecto herramientas/modelos del proyecto, o ~/.beyondgtaclips/models).
"""
import argparse
import json
import os
import sys

import cv2
import numpy as np

MODELO = os.environ.get("CARAS_MODELO") or next((f for f in [os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "herramientas", "modelos", "face_yunet.onnx"),
                                                     os.path.join(os.path.expanduser("~"), ".beyondgtaclips", "models", "face_yunet.onnx")] if os.path.exists(f)), "face_yunet.onnx")
if not os.path.exists(MODELO):
    sys.exit("ERROR no encuentro el modelo de caras: " + MODELO)


def detector(w, h, umbral=0.7):
    return cv2.FaceDetectorYN.create(MODELO, "", (w, h), umbral, 0.3, 50)


def caras_de(det, img):
    h, w = img.shape[:2]
    det.setInputSize((w, h))
    _, f = det.detect(img)
    out = []
    for r in (f if f is not None else []):
        x, y, bw, bh = [float(v) for v in r[:4]]
        lm = [[float(r[4 + 2 * k]), float(r[5 + 2 * k])] for k in range(5)]  # ojo der, ojo izq, nariz, boca der, boca izq
        out.append({"x": x, "y": y, "w": bw, "h": bh, "score": float(r[14]), "lm": lm})
    return out


def zona_boca(gris, c):
    (x1, y1), (x2, y2) = c["lm"][3], c["lm"][4]
    cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
    r = max(6, int(c["w"] * 0.22))
    H, W = gris.shape
    xa, xb, ya, yb = max(0, int(cx - r)), min(W, int(cx + r)), max(0, int(cy - r * 0.7)), min(H, int(cy + r * 0.9))
    return gris[ya:yb, xa:xb]


ap = argparse.ArgumentParser()
ap.add_argument("modo", choices=["imagenes", "video"])
ap.add_argument("archivos", nargs="+")
ap.add_argument("--fps", type=float, default=6)
ap.add_argument("--ancho", type=int, default=640)
ap.add_argument("--salida", default="")
a = ap.parse_args()

if a.modo == "imagenes":
    res = []
    for f in a.archivos:
        img = cv2.imread(f)
        if img is None:
            res.append({"img": f, "error": "no se pudo leer"})
            continue
        h, w = img.shape[:2]
        res.append({"img": f, "w": w, "h": h, "caras": caras_de(detector(w, h), img)})
    txt = json.dumps(res)
    if a.salida:
        open(a.salida, "w", encoding="utf-8").write(txt)
    else:
        print(txt)
else:
    cap = cv2.VideoCapture(a.archivos[0])
    fps0 = cap.get(cv2.CAP_PROP_FPS) or 25.0
    W0, H0 = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    esc = min(1.0, a.ancho / float(W0))
    w, h = int(W0 * esc), int(H0 * esc)
    det = detector(w, h)
    paso = max(1, int(round(fps0 / a.fps)))
    cuadros, prev, i = [], [], 0
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if i % paso == 0:
            fr = cv2.resize(frame, (w, h)) if esc < 1.0 else frame
            gris = cv2.cvtColor(fr, cv2.COLOR_BGR2GRAY)
            cs = caras_de(det, fr)
            for c in cs:
                z = zona_boca(gris, c)
                c["mov"] = 0.0
                if z.size:
                    # emparejar con la cara más cercana del cuadro anterior
                    best = None
                    for p in prev:
                        d = abs(p["cx"] - (c["x"] + c["w"] / 2)) + abs(p["cy"] - (c["y"] + c["h"] / 2))
                        if d < c["w"] * 0.8 and (best is None or d < best[0]):
                            best = (d, p)
                    if best is not None:
                        pz = best[1]["z"]
                        zz = cv2.resize(z, (pz.shape[1], pz.shape[0])) if pz.shape != z.shape else z
                        c["mov"] = round(float(np.mean(np.abs(zz.astype(np.int16) - pz.astype(np.int16)))), 2)
                c["_z"] = z
            prev = [{"cx": c["x"] + c["w"] / 2, "cy": c["y"] + c["h"] / 2, "z": c.pop("_z")} for c in cs]
            cuadros.append({"t": round(i / fps0, 3), "caras": cs})
        i += 1
    cap.release()
    res = {"w": w, "h": h, "escala": esc, "fps": a.fps, "fuente_w": W0, "fuente_h": H0, "cuadros": cuadros}
    txt = json.dumps(res)
    if a.salida:
        open(a.salida, "w", encoding="utf-8").write(txt)
        print(f"CARAS_LISTAS {len(cuadros)} cuadros")
    else:
        print(txt)
