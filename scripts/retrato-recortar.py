"""retrato-recortar.py — de una foto grande saca el retrato (cabeza y hombros, sin cortar la cara) y lo guarda en 6_PARTICIPANTES/retratos/<id>.png
  python retrato-recortar.py <foto> <id> [factor]    factor = ancho del recorte en caras (3.4 por defecto; más chico = más cerca)
La foto original se copia a retratos/originales/. Si hay varias caras usa la más grande (o --cara N, empezando en 0, ordenadas de grande a chica)."""
import argparse, os, shutil, sys
import cv2
AQUI = os.path.dirname(os.path.abspath(__file__)); RAIZ = os.environ.get("GTA_DIR") or os.path.join(AQUI, "..")
YUNET = os.path.join(RAIZ, "herramientas", "modelos", "face_yunet.onnx")
ap = argparse.ArgumentParser(); ap.add_argument("foto"); ap.add_argument("id"); ap.add_argument("factor", nargs="?", type=float, default=3.4); ap.add_argument("--cara", type=int, default=0)
a = ap.parse_args()
img = cv2.imread(a.foto)
if img is None: sys.exit("ERROR no puedo abrir " + a.foto)
h, w = img.shape[:2]
det = cv2.FaceDetectorYN.create(YUNET, "", (w, h), 0.6, 0.3, 50); _, f = det.detect(img)
if f is None: sys.exit("ERROR no hay caras en " + a.foto)
f = sorted(f, key=lambda r: -r[2] * r[3])[a.cara]
x, y, fw, fh = [float(v) for v in f[:4]]
cw = fw * a.factor; ch = cw * 1.25                      # retrato 4:5
if cw > w: cw = w; ch = cw * 1.25
if ch > h: ch = h; cw = ch / 1.25
cx = x + fw / 2; cy = y + fh / 2
x0 = min(max(cx - cw / 2, 0), w - cw); y0 = min(max(cy - ch * 0.38, 0), h - ch)   # la cara queda en el tercio de arriba
rec = img[int(y0):int(y0 + ch), int(x0):int(x0 + cw)]
d = os.path.join(RAIZ, "6_PARTICIPANTES", "retratos"); os.makedirs(os.path.join(d, "originales"), exist_ok=True)
shutil.copy(a.foto, os.path.join(d, "originales", a.id + os.path.splitext(a.foto)[1].lower()))
cv2.imwrite(os.path.join(d, a.id + ".png"), rec)
print("OK", a.id, rec.shape[1], "x", rec.shape[0])
