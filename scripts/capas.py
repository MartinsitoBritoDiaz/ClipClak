"""capas.py — dibuja el texto del clip (título, subtítulos palabra por palabra, crédito) como CAPAS PNG transparentes 1080×1920,
y deja una lista para el demuxer concat de ffmpeg con la duración de cada capa. ffmpeg las pone encima del video con `overlay`.
No necesita libass (el ffmpeg de Homebrew no lo trae) y sirve igual en Mac y Windows.

Uso: python capas.py <spec.json> <carpeta_salida>
spec.json = {
  "w":1080, "h":1920, "dur": 42.5,
  "fuentes": {"negra": "<ruta Arial Black>", "normal": "<ruta Arial>"},
  "titulo": {"lineas": ["LÍNEA 1", "LÍNEA 2"], "y": 90},                    (arriba, centrado, con caja oscura)
  "credito": {"texto": "Fuente: …", "y": 1630},                             (centro en y)
  "subs": {"y": 1400, "tarjetas": [{"s": 0.1, "e": 0.5, "txt": "HOLA", "tam": 86}, …]}
}
Salida: <carpeta>/capa_XXXX.png + <carpeta>/capas.txt (formato concat: file/duration).
"""
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

spec = json.load(open(sys.argv[1], encoding="utf-8"))
out = sys.argv[2]
os.makedirs(out, exist_ok=True)
W, H, DUR = spec["w"], spec["h"], float(spec["dur"])
K = float(spec.get("escala", 1.0))  # 1.0 = 1080×1920 ; 1.333 = 1440×2560
k = lambda v: max(1, int(round(v * K)))
F = spec.get("fuentes", {})


def fuente(tipo, tam):
    for f in [F.get(tipo), F.get("normal"), F.get("negra")]:
        if f and os.path.exists(f):
            return ImageFont.truetype(f, tam)
    return ImageFont.load_default(tam)


def texto_centrado(d, cx, cy, txt, fnt, relleno, borde=0, color_borde=(0, 0, 0, 255), sombra=0):
    x0, y0, x1, y1 = d.textbbox((0, 0), txt, font=fnt, stroke_width=borde)
    x, y = cx - (x1 - x0) / 2 - x0, cy - (y1 - y0) / 2 - y0
    if sombra:
        d.text((x + sombra, y + sombra), txt, font=fnt, fill=(0, 0, 0, 128), stroke_width=borde, stroke_fill=(0, 0, 0, 128))
    d.text((x, y), txt, font=fnt, fill=relleno, stroke_width=borde, stroke_fill=color_borde)


# ---- capa base: título (caja oscura semitransparente) + crédito ----
base = Image.new("RGBA", (W, H), (0, 0, 0, 0))
d = ImageDraw.Draw(base)
tit = spec.get("titulo") or {}
if tit.get("lineas"):
    ft = fuente("negra", k(58))
    y = tit.get("y", 90)
    alto = 0
    for ln in tit["lineas"]:
        x0, y0, x1, y1 = d.textbbox((0, 0), ln, font=ft)
        caja = (W / 2 - (x1 - x0) / 2 - k(22), y, W / 2 + (x1 - x0) / 2 + k(22), y + (y1 - y0) + k(30))
        d.rounded_rectangle(caja, radius=k(10), fill=(24, 24, 24, 191))
        texto_centrado(d, W / 2, (caja[1] + caja[3]) / 2, ln, ft, (255, 255, 255, 255))
        y = caja[3] + k(6)
cr = spec.get("credito") or {}
if cr.get("texto"):
    texto_centrado(d, W / 2, cr.get("y", H - 290), cr["texto"], fuente("normal", k(32)), (230, 230, 230, 255), borde=k(2))

# ---- una capa por tarjeta de subtítulo (base + palabra grande con borde negro) ----
sub = spec.get("subs") or {}
ys = sub.get("y", H - 520)
tramos = []  # (inicio, fin, archivo)
nb = os.path.join(out, "capa_base.png")
base.save(nb)
for i, t in enumerate(sub.get("tarjetas", [])):
    im = base.copy()
    texto_centrado(ImageDraw.Draw(im), W / 2, ys, t["txt"], fuente("negra", int(t.get("tam", k(86)))), (255, 255, 255, 255), borde=k(7), sombra=k(4))
    f = os.path.join(out, f"capa_{i:04d}.png")
    im.save(f)
    tramos.append((max(0.0, float(t["s"])), min(DUR, float(t["e"])), f))

# ---- línea de tiempo continua: huecos con la capa base ----
seq, t = [], 0.0
for s, e, f in sorted(tramos):
    if e <= t:
        continue
    s = max(s, t)
    if s - t > 0.001:
        seq.append((nb, s - t))
    seq.append((f, e - s))
    t = e
if DUR - t > 0.001:
    seq.append((nb, DUR - t))
esc = lambda p: p.replace("\\", "/").replace("'", "'\\''")
with open(os.path.join(out, "capas.txt"), "w", encoding="utf-8") as fh:
    fh.write("ffconcat version 1.0\n")
    for f, du in seq:
        fh.write(f"file '{esc(f)}'\nduration {du:.3f}\n")
    fh.write(f"file '{esc(seq[-1][0] if seq else nb)}'\n")  # el demuxer ignora la duración del último: se repite
print(f"CAPAS_LISTAS {len(tramos)} subtítulos · {len(seq)} tramos", flush=True)
