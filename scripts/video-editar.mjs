// video-editar.mjs — edita un clip ya terminado: le pone TEXTO (como los memes) y/o lo RECORTA. No toca el original:
// crea un clip nuevo «e<id>» en la misma carpeta (4_LISTOS) con su .json, listo para encolar.
// El texto se dibuja con Chrome como PNG transparente (igual que el overlay) y se pega con ffmpeg.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { FFMPEG, FFPROBE, CARAS_MODELO, facePy, rj, wj } from './common.mjs';
import { rutaChrome } from './overlay-render.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const FUENTES = path.join(aqui, '..', 'diseno', 'fuentes');
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const u = (f) => pathToFileURL(f).href;

// tamaño de letra y alto de la franja según el largo del texto (estimado: letra condensada ≈ 0.42 del tamaño de ancho)
function medidaBanda(texto) {
  const n = texto.length, tam = n > 110 ? 84 : n > 70 ? 94 : n > 35 ? 104 : 116, porLinea = Math.floor(1000 / (tam * 0.44));
  const lineas = texto.split('\n').reduce((a, l) => a + Math.max(1, Math.ceil(l.length / porLinea)), 0);
  return { tam, alto: Math.min(900, Math.max(520, Math.round(lineas * tam * 1.12 + 120))) };
}
// Plantilla «tarjeta»: fondo azul noche + texto arriba (crema) + el video en una tarjeta redondeada al centro (4:5) con el logo adentro y @nocorreana debajo.
// Se dibuja en 720×1280 (×2 = 1440×2560). El fondo es un cuadro con el hueco transparente donde va el video. Mismo diseño que scripts/reel-tarjeta.py.
export const TARJETA = { fondo: '#0B1530', color: '#F3C892', x: 30, y: 325, w: 660, h: 825 }; // medidas en px de 720×1280
function htmlTarjeta(texto, conLogo = true) {
  const n = texto.length, tam = n <= 40 ? 44 : n <= 70 ? 38 : n <= 110 ? 32 : n <= 170 ? 26 : 22, T = TARJETA;
  const fuentes = [500, 600, 700].map((w) => `@font-face{font-family:'Poppins';font-weight:${w};src:url("${u(path.join(FUENTES, `poppins-${w}.woff2`))}")}`).join('');
  return `<style>${fuentes}*{box-sizing:border-box}html,body{margin:0;width:720px;height:1280px;overflow:hidden;background:transparent}
.h{position:absolute;left:${T.x}px;top:${T.y}px;width:${T.w}px;height:${T.h}px;border-radius:32px;box-shadow:0 0 0 2000px ${T.fondo}}
.t{position:absolute;left:44px;right:44px;top:70px;height:215px;display:flex;align-items:center;font:500 ${tam}px/1.22 'Poppins',sans-serif;color:${T.color};white-space:pre-wrap}
.lg{position:absolute;right:${720 - T.x - T.w + 18}px;top:${T.y + T.h - 18 - 95}px;height:95px}
.a{position:absolute;left:0;right:0;top:${T.y + T.h + 22}px;text-align:center;font:600 28px 'Poppins',sans-serif;color:#9BA2B5}</style>
<div class="h"></div><div class="t">${esc(texto)}</div>${conLogo ? `<img class="lg" src="${u(path.join(aqui, '..', 'diseno', 'logo-burbuja.png'))}">` : ''}<div class="a">@nocorreana</div>`;
}
function html(estilo, pos, texto, H, banda) {
  const fuentes = [600, 700].map((w) => `@font-face{font-family:'Poppins';font-weight:${w};src:url("${u(path.join(FUENTES, `poppins-${w}.woff2`))}")}`).join('')
    + `@font-face{font-family:'Archivo';font-weight:100 900;font-stretch:62% 125%;src:url("${u(path.join(FUENTES, 'archivo.woff2'))}")}`;
  const base = `${fuentes}*{box-sizing:border-box}html,body{margin:0;width:1080px;height:${H}px;overflow:hidden;background:transparent}`;
  const n = texto.length;
  if (estilo === 'banda') { // estilo meme de Instagram: franja blanca arriba (el video va debajo, no tapado) con letras grandes y condensadas
    return `<style>${base}</style><div style="position:absolute;left:0;right:0;top:0;height:${banda.alto}px;background:#fff;display:flex;align-items:center;justify-content:center;padding:30px 36px;text-align:center;font:700 ${banda.tam}px/1.12 'Archivo',sans-serif;font-stretch:75%;color:#111;white-space:pre-wrap;letter-spacing:-.01em">${esc(texto)}</div>`;
  }
  const [arriba, abajo] = texto.includes('|') ? texto.split('|').map((x) => x.trim()) : (pos === 'arriba' ? [texto, ''] : ['', texto]);
  // letras como los reels de subtítulos de Instagram: Poppins en negrita, mayúsculas y minúsculas, blanco con borde negro fino, ~4,5 % del ancho
  const tam = (t) => (t.length > 150 ? 40 : t.length > 90 ? 44 : 48);
  const caja = (t, p) => (t ? `<div style="position:absolute;left:90px;right:90px;${p};text-align:center;font:700 ${tam(t)}px/1.22 'Poppins',sans-serif;color:#fff;-webkit-text-stroke:7px #000;paint-order:stroke fill;text-shadow:0 2px 6px rgba(0,0,0,.45)">${esc(t)}</div>` : '');
  const centro = pos === 'centro' && !texto.includes('|'), alto = H > 1300; // en vertical se esquivan el logo y los subtítulos; en horizontal van casi pegados al borde
  return `<style>${base}</style>${centro ? caja(texto, `top:${Math.round(H * 0.6)}px`) : caja(arriba, alto ? 'top:230px' : 'top:40px') + caja(abajo, alto ? 'bottom:420px' : 'bottom:40px')}`;
}

function run(cmd, args, timeout = 600000) {
  return new Promise((res) => { const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => p.kill(), timeout); p.on('close', (c) => { clearTimeout(t); res({ ok: c === 0, err }); }); p.on('error', (e) => { clearTimeout(t); res({ ok: false, err: e.message }); }); });
}

// Dónde poner la ventana de recorte para que salgan las PERSONAS: busca las caras en el tramo y centra la ventana en ellas
// (arriba deja aire sobre la cabeza y hacia abajo se queda con el cuerpo). Devuelve fracciones 0-1 del espacio libre (0 = izq/arriba, 1 = der/abajo).
async function enfoque(mp4, ini, fin, tmp) {
  const py = facePy(); if (!py || !CARAS_MODELO) return null;
  const fC = path.join(tmp, 'caras.json');
  await run(py, [path.join(aqui, 'caras.py'), 'video', mp4, '--fps', '3', '--ancho', '480', '--salida', fC], 120000);
  const d = rj(fC, null); if (!d || !d.cuadros) return null;
  const cs = d.cuadros.filter((q) => q.t >= ini - 0.2 && q.t <= fin + 0.2).flatMap((q) => q.caras || []).filter((c) => (c.score ?? 1) >= 0.7 && c.w > d.w * 0.05);
  if (!cs.length) return null;
  const pct = (a, p) => { a = a.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))))]; };
  return { cx: pct(cs.map((c) => (c.x + c.w / 2) / d.w), 0.5), arriba: pct(cs.map((c) => c.y / d.h), 0.1), abajo: pct(cs.map((c) => (c.y + c.h) / d.h), 0.9) };
}
// recorte «llena el cuadro» (Wo×Ho) enfocado en la gente: escala y recorta con x/y calculados (si no hay caras, al centro)
function recorteEnfocado(W, Hh, Wo, Ho, f) {
  const sc = Math.max(Wo / W, Ho / Hh), Sw = Math.ceil(W * sc / 2) * 2, Sh = Math.ceil(Hh * sc / 2) * 2;
  let x = (Sw - Wo) / 2, y = (Sh - Ho) / 2;
  if (f) {
    if (Sw > Wo) x = Math.min(Sw - Wo, Math.max(0, f.cx * Sw - Wo / 2));
    if (Sh > Ho) { const win = Ho / Sh; let y0 = f.arriba - 0.14 * win; if (f.abajo > y0 + win) y0 = f.abajo - win + 0.03; y = Math.min(Sh - Ho, Math.max(0, y0 * Sh)); }
  }
  return `scale=${Sw}:${Sh},crop=${Wo}:${Ho}:${Math.round(x)}:${Math.round(y)}`;
}

export async function editarVideo({ dir, id, texto = '', estilo = 'banda', pos = 'arriba', ini = 0, fin = null, formato = 'original', ajuste = 'recortar' }) {
  id = String(id || '').replace(/[^\w-]/g, '');
  const fj = path.join(dir, id + '.json'), mp4 = path.join(dir, id + '.mp4'), clip = rj(fj, null);
  if (!clip || !fs.existsSync(mp4)) throw new Error('No encuentro ese clip.');
  const pr = spawnSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', mp4], { encoding: 'utf8' });
  const info = JSON.parse(pr.stdout || '{}'), W = info.streams && info.streams[0].width, Hh = info.streams && info.streams[0].height, dur = +(info.format && info.format.duration);
  if (!W || !dur) throw new Error('No pude leer el video.');
  texto = String(texto || '').trim(); if (texto.length > 400) throw new Error('El texto es muy largo (máximo 400 letras).');
  ini = Math.max(0, +ini || 0); fin = fin == null || fin === '' ? dur : Math.min(dur, +fin || dur);
  if (fin - ini < 1) throw new Error('El recorte tiene que durar al menos 1 segundo.');
  const recorta = ini > 0.05 || fin < dur - 0.05;
  const DIM = { '4:3': [1920, 1440], '16:9': [2560, 1440] }, d = DIM[formato]; // mínimo 2K (1440 de alto) en los formatos horizontales
  const cambiaFormato = !!d && !(Math.abs(W / Hh - d[0] / d[1]) < 0.01);
  if (!texto && !recorta && !cambiaFormato) throw new Error('Escribe un texto, cambia el inicio o el fin, o escoge otro formato.');
  const meme = estilo === 'banda' && !!texto; // franja arriba + video debajo + negro abajo, en lienzo vertical
  const K0 = 4 / 3, Wc = Math.round(1080 * K0 / 2) * 2, Hc = Math.round(1920 * K0 / 2) * 2;
  const banda = medidaBanda(texto), Kt = Wc / 720, Wv = Math.round(TARJETA.w * Kt / 2) * 2, Hv = Math.round(TARJETA.h * Kt / 2) * 2, Xv = Math.round(TARJETA.x * Kt), Yv = Math.round(TARJETA.y * Kt);
  const Wo = meme ? Wc : cambiaFormato ? d[0] : W, Ho = meme ? Hc : cambiaFormato ? d[1] : Hh;
  if (!['banda', 'clasico'].includes(estilo)) estilo = 'banda';
  if (!['arriba', 'centro', 'abajo'].includes(pos)) pos = 'arriba';
  let nid = 'e' + id; while (fs.existsSync(path.join(dir, nid + '.json'))) nid = 'e' + nid; // nunca pisa otro clip
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'video-editar-')), out = path.join(dir, nid + '.mp4'), tmpOut = path.join(tmp, 'o.mp4');
  try {
    const args = ['-y', '-v', 'error', '-ss', ini.toFixed(3), '-t', (fin - ini).toFixed(3), '-i', mp4];
    if (texto) {
      const chrome = rutaChrome(); if (!chrome) throw new Error('No encuentro Google Chrome.');
      const K = meme ? Wo / 720 : Wo / 1080, H = meme ? 1280 : Math.round(Ho / K), AN = meme ? 720 : 1080, f = path.join(tmp, 't.html'), png = path.join(tmp, 't.png');
      fs.writeFileSync(f, `<!doctype html><meta charset="utf-8">${meme ? htmlTarjeta(texto) : html(estilo, pos, texto, H, banda)}`);
      spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=' + K, '--no-first-run', '--user-data-dir=' + path.join(tmp, 'perfil'),
        `--window-size=${AN},${H}`, '--default-background-color=00000000', '--virtual-time-budget=4000', '--allow-file-access-from-files', '--screenshot=' + png, u(f)], { timeout: 60000 });
      if (!fs.existsSync(png)) throw new Error('Chrome no pudo dibujar el texto.');
      args.push('-i', png);
    }
    const ff = [];
    let v = '[0:v]';
    const f = ajuste !== 'barras' && (meme || cambiaFormato) ? await enfoque(mp4, ini, fin, tmp) : null;
    if (meme) {
      // los clips normales traen su logo «No Corre a Na'» grabado (soloLogo: abajo al centro; logoSubs: arriba a la izquierda). Se borra para poner el logo de la tarjeta dentro del video.
      const LG = { soloLogo: [473, 1375, 140, 120], logoSubs: [28, 224, 172, 150] }[clip.layout], kk = W / 1080;
      if (LG) { const [dx, dy, dw, dh] = LG.map((n) => Math.round(n * kk)); ff.push(`${v}delogo=x=${dx}:y=${dy}:w=${dw}:h=${dh}[dl]`); v = '[dl]'; }
      const fill = ajuste === 'barras' ? `scale=${Wv}:${Hv}:force_original_aspect_ratio=increase,crop=${Wv}:${Hv}` : recorteEnfocado(W, Hh, Wv, Hv, f);
      if (ajuste === 'barras') ff.push(`${v}split[a][b]`, `[a]${fill},boxblur=30:5[bg]`, `[b]scale=${Wv}:${Hv}:force_original_aspect_ratio=decrease[fg]`, `[bg][fg]overlay=(W-w)/2:(H-h)/2[r]`);
      else ff.push(`${v}${fill}[r]`);
      ff.push(`[r]pad=${Wc}:${Hc}:${Xv}:${Yv}:${TARJETA.fondo}[f]`); v = '[f]';
    } else if (cambiaFormato) {
      const fill = ajuste === 'barras' ? `scale=${Wo}:${Ho}:force_original_aspect_ratio=increase,crop=${Wo}:${Ho}` : recorteEnfocado(W, Hh, Wo, Ho, f);
      if (ajuste === 'barras') ff.push(`${v}split[a][b]`, `[a]${fill},boxblur=30:5[bg]`, `[b]scale=${Wo}:${Ho}:force_original_aspect_ratio=decrease[fg]`, `[bg][fg]overlay=(W-w)/2:(H-h)/2[f]`);
      else ff.push(`${v}${fill}[f]`);
      v = '[f]';
    }
    if (texto) { ff.push(`${v}[1:v]overlay=0:0:format=auto,format=yuv420p[o]`); v = '[o]'; }
    if (ff.length) args.push('-filter_complex', ff.join(';'), '-map', v, '-map', '0:a?');
    args.push('-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', tmpOut);
    const r = await run(FFMPEG, args);
    if (!r.ok || !fs.existsSync(tmpOut)) throw new Error('ffmpeg no pudo armar el video. ' + r.err.slice(-200));
    fs.copyFileSync(tmpOut, out);
    const cuadro = path.join(dir, nid + '_cuadro.jpg');
    await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(Math.min(1, (fin - ini) / 2)), '-i', out, '-frames:v', '1', '-q:v', '3', cuadro]);
    const { subido, enlaces, fijado, pub, ...resto } = clip;
    wj(path.join(dir, nid + '.json'), { ...resto, id: nid, duracion: +(fin - ini).toFixed(1), creado: new Date().toISOString(), editadoDe: id, edicion: { formato: (cambiaFormato || meme) ? formato : undefined, ajuste: (cambiaFormato || meme) ? ajuste : undefined, texto, estilo: texto ? estilo : undefined, pos: texto ? pos : undefined, ini: +ini.toFixed(2), fin: +fin.toFixed(2) }, subido: {} });
    return { id: nid, duracion: +(fin - ini).toFixed(1) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , dir, id, texto, estilo, pos, ini, fin, formato, ajuste] = process.argv;
  editarVideo({ dir, id, texto, estilo, pos, ini, fin, formato, ajuste }).then((r) => console.log('Listo:', r.id), (e) => { console.error('ERROR', e.message); process.exit(1); });
}
