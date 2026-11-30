# reel-tarjeta.py — video en formato reel 9:16: fondo de color + título arriba + el video en una tarjeta redondeada que sigue a las personas + logo.
# Uso: python reel-tarjeta.py <video> <salida.mp4> "titulo" [--fondo #0B1530] [--color #F3C892] [--pts "t:cx:cy,t:cx:cy,..."] [--zoom 0.62]
#   --pts = puntos de la cámara (segundo : x : y, de 0 a 1 sobre el video) y se suaviza entre ellos.
import cv2, numpy as np, subprocess, sys, os, tempfile, argparse, shutil
ap = argparse.ArgumentParser()
ap.add_argument('video'); ap.add_argument('salida'); ap.add_argument('titulo')
ap.add_argument('--fondo', default='#0B1530'); ap.add_argument('--color', default='#F3C892')
ap.add_argument('--pts', default='0:0.5:0.5'); ap.add_argument('--zoom', type=float, default=0.62)
ap.add_argument('--solo-fondo', default='')
a = ap.parse_args()
AQUI = os.path.dirname(os.path.abspath(__file__)); FU = os.path.join(AQUI, '..', 'diseno', 'fuentes'); LOGO = os.path.join(AQUI, '..', 'diseno', 'logo-burbuja.png')
W, H = 1440, 2560; CX0, CY0, CW, CH = 60, 650, 1320, 1650   # tarjeta (px de salida)
chrome = next(p for p in ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', shutil.which('google-chrome') or ''] if p and os.path.exists(p))
tmp = tempfile.mkdtemp()
u = lambda f: 'file://' + os.path.abspath(f)
n = len(a.titulo); tam = 88 if n < 40 else 76 if n < 70 else 64
html = f"""<!doctype html><meta charset=utf-8><style>
@font-face{{font-family:P;font-weight:500;src:url("{u(FU+'/poppins-500.woff2')}")}}@font-face{{font-family:P;font-weight:700;src:url("{u(FU+'/poppins-700.woff2')}")}}
html,body{{margin:0;width:720px;height:1280px;overflow:hidden;background:{a.fondo}}}
body{{background:radial-gradient(ellipse at 50% 38%,rgba(255,255,255,.07),transparent 65%),{a.fondo}}}
.t{{position:absolute;left:44px;right:44px;top:70px;height:215px;display:flex;align-items:center;font:500 {tam//2}px/1.22 P,sans-serif;color:{a.color}}}
</style><div class=t>{a.titulo}</div>"""
open(tmp + '/b.html', 'w').write(html)
subprocess.run([chrome, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', '--no-first-run', '--user-data-dir=' + tmp + '/p', '--window-size=720,1280', '--allow-file-access-from-files', '--virtual-time-budget=3000', '--screenshot=' + tmp + '/b.png', u(tmp + '/b.html')], capture_output=True, timeout=60)
bg = cv2.imread(tmp + '/b.png')[:H, :W]
if a.solo_fondo: cv2.imwrite(a.solo_fondo, bg); sys.exit()
lg = cv2.imread(LOGO, cv2.IMREAD_UNCHANGED); lh = 190; lg = cv2.resize(lg, (int(lg.shape[1] * lh / lg.shape[0]), lh), interpolation=cv2.INTER_AREA)
if lg.shape[2] == 3: lg = np.dstack([lg, np.full(lg.shape[:2], 255, np.uint8)])
LA = lg[..., 3:4] / 255.0; LX, LY = CW - lg.shape[1] - 36, CH - lh - 36   # logo dentro del video, abajo a la derecha
lg = cv2.imread(LOGO, cv2.IMREAD_UNCHANGED); lh = 190; lg = cv2.resize(lg, (int(lg.shape[1] * lh / lg.shape[0]), lh), interpolation=cv2.INTER_AREA)
if lg.shape[2] == 3: lg = np.dstack([lg, np.full(lg.shape[:2], 255, np.uint8)])
LA = lg[..., 3:4] / 255.0; LX, LY = CW - lg.shape[1] - 36, CH - lh - 36   # logo dentro del video, abajo a la derecha
mask = np.zeros((CH, CW), np.uint8); cv2.rectangle(mask, (0, 0), (CW, CH), 0); r = 64
cv2.rectangle(mask, (r, 0), (CW - r, CH), 255, -1); cv2.rectangle(mask, (0, r), (CW, CH - r), 255, -1)
for cx, cy in [(r, r), (CW - r, r), (r, CH - r), (CW - r, CH - r)]: cv2.circle(mask, (cx, cy), r, 255, -1)
mask = cv2.GaussianBlur(mask, (3, 3), 0)[..., None] / 255.0
pts = sorted(tuple(float(v) for v in p.split(':')) for p in a.pts.split(','))
T = np.array([p[0] for p in pts]); PX = np.array([p[1] for p in pts]); PY = np.array([p[2] for p in pts])
cap = cv2.VideoCapture(a.video); fps = cap.get(cv2.CAP_PROP_FPS); SW = cap.get(3); SH = cap.get(4)
cw = SW * a.zoom; ch = cw * CH / CW
if ch > SH: ch = SH; cw = ch * CW / CH
p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-', '-i', a.video, '-map', '0:v', '-map', '1:a?', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', '60', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', a.salida], stdin=subprocess.PIPE)
# cámara suave: curva entre puntos y luego promedio móvil
nf = int(cap.get(7)); ts = np.arange(nf) / fps
kx = np.interp(ts, T, PX); ky = np.interp(ts, T, PY); k = int(fps * 0.8) | 1
sm = lambda v: np.convolve(np.pad(v, (k, k), mode='edge'), np.ones(k) / k, mode='same')[k:-k]
kx, ky = sm(kx), sm(ky)
i = 0
while True:
    ok, f = cap.read()
    if not ok or i >= nf: break
    x = min(max(kx[i] * SW - cw / 2, 0), SW - cw); y = min(max(ky[i] * SH - ch / 2, 0), SH - ch); i += 1
    M = np.float32([[CW / cw, 0, -x * CW / cw], [0, CH / ch, -y * CH / ch]])
    card = cv2.warpAffine(f, M, (CW, CH), flags=cv2.INTER_LANCZOS4)
    roiL = card[LY:LY + lh, LX:LX + lg.shape[1]]; card[LY:LY + lh, LX:LX + lg.shape[1]] = (lg[..., :3] * LA + roiL * (1 - LA)).astype(np.uint8)
    roiL = card[LY:LY + lh, LX:LX + lg.shape[1]]; card[LY:LY + lh, LX:LX + lg.shape[1]] = (lg[..., :3] * LA + roiL * (1 - LA)).astype(np.uint8)
    fr = bg.copy(); roi = fr[CY0:CY0 + CH, CX0:CX0 + CW]
    fr[CY0:CY0 + CH, CX0:CX0 + CW] = (card * mask + roi * (1 - mask)).astype(np.uint8)
    p.stdin.write(fr.tobytes())
p.stdin.close(); p.wait(); shutil.rmtree(tmp, ignore_errors=True); print(i, 'frames')
