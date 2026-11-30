// hacer-clip.mjs — de un MOMENTO aprobado a un clip vertical (1080×1920 o 2K 1440×2560) con el overlay «No Corre a Na'» (diseno/overlay.html):
//   cortar el tramo · subtítulos literales palabra por palabra (groserías enmascaradas, dibujados como capas PNG con capas.py) · encuadre en quien habla · título arriba · crédito abajo · volumen −14 LUFS.
// Sin música ni efectos. NUNCA publica nada.
// Uso: node hacer-clip.mjs <id_del_momento> [--fuente <video_de_más_calidad.mp4>] [--palabras 1] [--sin-caras]
// Entrada : 2_MOMENTOS\momentos.json + el trozo de 1_GRABACIONES\trozos (o --fuente: un video de más calidad del MISMO tramo; empieza en t0-pad)
// Salida  : 4_LISTOS\c<NNNN>.mp4 + .json (datos del clip) + _cuadro.jpg (cuadro REAL para la miniatura) ; trabajo en 3_CLIPS\<id>\
// Imprime PASO k/6 …, PROGRESO …, y al final CLIP_LISTO <ruta>.   Variable GTA_DIR = carpeta del proyecto.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRS, PY, FFMPEG, FFPROBE, CFG_FILE, CARAS_MODELO, FUENTE, facePy, seguirProgreso, probe, rj, wj, arg, flag, run } from './common.mjs';
import { maskWord } from './captions.mjs';
import { textoMiniatura } from './publicar.mjs';
import { bajarTramoHQ } from './hls.mjs';
import { renderOverlay, rutaChrome } from './overlay-render.mjs';
import { escribirTranscripts } from './transcripts.mjs';
import { memesDeVideo } from './memes.mjs';
import { tituloDominicano } from './titulos.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const id = process.argv[2];
if (!id || id.startsWith('--')) { console.error('ERROR Falta el id del momento (por ejemplo m0004).'); process.exit(1); }
const cfg = rj(CFG_FILE, {}) || {};
const m = (rj(path.join(DIRS.momentos, 'momentos.json'), []) || []).find((x) => x.id === id);
if (!m) { console.error('ERROR No encuentro el momento ' + id); process.exit(1); }
const PAD = 0.4; // aire antes y después del tramo
const SIN_FINAL = ['simple', 'logoSubs', 'soloLogo', 'alternar'];
const LAYOUT_ARG = arg('layout', cfg.overlayLayout || 'compacta2');
const FIN = (SIN_FINAL.includes(LAYOUT_ARG) || (LAYOUT_ARG === 'juego' && !(FUENTE && FUENTE.final))) ? 0 : 2; // pantalla final del diseño (últimos 2 s); los formatos solo-logo no llevan (el marco «juego» solo si la fuente la pide)
const ts0 = Math.max(0, m.t0 - PAD), dur = m.t1 - m.t0 + 2 * PAD + FIN;
const usaHQ = arg('fuente', '') ? path.resolve(arg('fuente', '')) : '';
const fuente = usaHQ || path.join(DIRS.grab, 'trozos', m.trozo);
const segGuardado = fs.existsSync(path.join(DIRS.clips, id, 'seg.mp4'));
if (!fs.existsSync(fuente) && !segGuardado) { console.error('ERROR La grabación de ese momento ya no está (la limpieza horaria borra las grabaciones de más de 1 hora). Ese momento ya no se puede convertir en clip.'); process.exit(1); }
const clipId = FUENTE ? id.replace(/m(\d+)$/, 'c$1') : 'c' + String(id).replace(/\D/g, '').padStart(4, '0');
const W = path.join(DIRS.clips, id);
fs.mkdirSync(W, { recursive: true }); fs.mkdirSync(DIRS.listos, { recursive: true });
seguirProgreso(path.join(W, 'progreso.json'), { tipo: 'clip', momento: id, clip: clipId, titulo: m.titulo || '', score: m.score, hora: m.hora, trozo: m.trozo });
const FACE_PY = facePy();
const ent = { ...process.env, PYTHONIOENCODING: 'utf-8', FFMPEG_BIN: process.env.FFMPEG_BIN || FFMPEG, CARAS_MODELO };
const t00 = Date.now();
// resolución de salida: 1080 (1080×1920) o 1440 (2K vertical 1440×2560). --resolucion o panel_config.json → resolucionSalida
const RES = [1080, 1440, 2160].includes(+arg('resolucion', cfg.resolucionSalida || 1080)) ? +arg('resolucion', cfg.resolucionSalida || 1080) : 1080;
const K = RES / 1080;
const ev2 = (x) => Math.round(x * K / 2) * 2;
const OW = ev2(1080), OH = ev2(1920);
// marco del diseño: 'compacta' (encabezado compacto v2: video 1080×1548 libre de texto, por defecto) · 'completa' · 'clasico'
// 'compacta2' = encabezado compacto v2 (versión 2): encabezado 280 px, video 1080×1640, subtítulos sobre el video abajo (por defecto)
// 'alternar' = un clip con «logo pequeño + subtítulos» y el siguiente con «solo logo pequeñito abajo»; al rehacer un clip se respeta el que ya tenía
function elegirLayout() {
  const pedido = arg('layout', cfg.overlayLayout || 'compacta2');
  if (pedido !== 'alternar') return pedido;
  const antes = (rj(path.join(DIRS.listos, clipId + '.json'), {}) || {}).layout;
  if (antes === 'logoSubs' || antes === 'soloLogo') return antes;
  const fC = path.join(DIRS.publicar, 'alternar.json'), n = (rj(fC, {}) || {}).n || 0;
  wj(fC, { n: n + 1 });
  return n % 2 === 0 ? 'logoSubs' : 'soloLogo';
}
const LAYOUT_PEDIDO = elegirLayout();
const LAYOUT = ['simple', 'logoSubs', 'soloLogo', 'juego', 'compacta2', 'compacta', 'completa', 'clasico'].includes(LAYOUT_PEDIDO) ? LAYOUT_PEDIDO : 'compacta2';
const COMPACTA = LAYOUT.startsWith('compacta');
const PANTALLA_COMPLETA = ['simple', 'logoSubs', 'soloLogo'].includes(LAYOUT);
// 'juego' = marco «Clásico» del diseño, ajustado: el video 16:9 COMPLETO (sin recortar) en la ventana del centro (y=600, 1080×608), encabezado con título y chips arriba, subtítulos abajo
const JUEGO = LAYOUT === 'juego';
const CONVENTANA = COMPACTA || PANTALLA_COMPLETA || JUEGO; // video dentro de una ventana fija (simple = toda la pantalla)
const HDR = LAYOUT === 'compacta2' ? 280 : 372;
const VY = COMPACTA ? ev2(HDR) : JUEGO ? ev2(600) : 0, VH = COMPACTA ? ev2(1920 - HDR) : JUEGO ? ev2(608) : OH; // ventana del video en la salida
const ASP = COMPACTA ? 1080 / (1920 - HDR) : 9 / 16; // proporción del recorte (ancho/alto)

// ---------- 1) el tramo en la MEJOR calidad posible ----------
// a) --fuente: un video HQ que ya empieza en t0-pad   b) los mismos segmentos del directo en 1080p (si siguen en la ventana DVR de YouTube)
// c) si no se puede, el trozo grabado (calidad baja)
const seg = path.join(W, 'seg.mp4');
let calidadOrigen = 'grabación', errorHQ = '';
// si ya se bajó antes en HQ (se guarda en 3_CLIPS/<momento>/seg.mp4), se reutiliza: así se puede re-renderizar con otro título u overlay aunque YouTube ya no lo tenga
const previoOrigen = (rj(path.join(DIRS.listos, clipId + '.json'), {}) || {}).origen;
const previoT = rj(path.join(DIRS.listos, clipId + '.json'), {}) || {};
if (!usaHQ && !flag('rebajar') && fs.existsSync(seg) && previoOrigen && previoOrigen.hq && Math.abs((m.t1 - m.t0) - (previoT.t1 - previoT.t0)) < 0.05) {
  calidadOrigen = previoOrigen.calidad || 'YouTube HQ (guardado)';
  console.log('PASO 1/6 Uso el tramo en alta calidad que ya estaba bajado (' + calidadOrigen + ').');
}
if (calidadOrigen === 'grabación' && !usaHQ && !flag('sin-hq')) {
  const tz = (rj(path.join(DIRS.grab, 'trozos.json'), []) || []).find((t) => t.archivo === m.trozo);
  if (tz && tz.seq0 != null) {
    console.log('PASO 1/6 Bajando el tramo en máxima calidad desde YouTube (' + Math.round(dur) + ' s)…');
    const r = await bajarTramoHQ({ link: (cfg.directo && cfg.directo.link) || 'https://www.youtube.com/watch?v=Dxi1CRQMQZo', trozo: tz, t0: ts0, dur, carpeta: W, log: (l) => console.log('  ' + l) });
    if (r.ok) { fs.renameSync(r.archivo, seg); calidadOrigen = 'YouTube ' + r.desc; }
    else {
      errorHQ = r.error || '';
      const previoHQ = (rj(path.join(DIRS.listos, clipId + '.json'), {}) || {}).origen;
      if (previoHQ && previoHQ.hq && !flag('forzar')) { console.error('ERROR Ya existe ' + clipId + ' hecho en alta calidad y YouTube ya no tiene ese tramo (' + r.error + '). No lo sobrescribo con la grabación baja (usa --forzar si quieres).'); process.exit(1); }
      console.log('AVISO No pude bajarlo en alta calidad (' + r.error + '): uso la grabación.');
    }
  }
}
const trozoInfo = (rj(path.join(DIRS.grab, 'trozos.json'), []) || []).find((t) => t.archivo === m.trozo);
const desdeArchivoHQ = !!(trozoInfo && trozoInfo.hq && !usaHQ); // trozo cortado de un video descargado/subido en alta calidad
if (calidadOrigen === 'grabación' && flag('solo-hq') && !desdeArchivoHQ) { console.error('ERROR No hay versión en 1080p de este momento' + (errorHQ ? ' (' + errorHQ + ')' : ' (ya salió de la ventana de YouTube)') + ': no hago un clip en baja calidad.'); process.exit(2); }
if (calidadOrigen === 'grabación') {
  console.log('PASO 1/6 Cortando el tramo (' + Math.round(dur) + ' s)…');
  const args = usaHQ ? ['-y', '-v', 'error', '-i', fuente, '-t', String(dur)] : ['-y', '-v', 'error', '-ss', ts0.toFixed(3), '-i', fuente, '-t', dur.toFixed(3)];
  const r = await run(FFMPEG, [...args, '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', seg]);
  if (r.code !== 0 || !fs.existsSync(seg)) { console.error('ERROR No pude cortar el tramo. ' + r.stderr.slice(-300)); process.exit(1); }
  if (usaHQ || desdeArchivoHQ) calidadOrigen = 'archivo HQ';
}
// el video tiene que empezar en 0 igual que el audio (tramos HQ viejos empezaban 2–3 s tarde → audio desfasado y overlay corrido):
// se rellena el inicio con el primer cuadro para que todo quede alineado
{
  const r = spawnSync(FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=start_time', '-of', 'csv=p=0', seg], { encoding: 'utf8' });
  const vs = parseFloat(r.stdout) || 0;
  if (vs > 0.05) {
    console.log(`  arreglo: el video empezaba ${vs.toFixed(2)} s tarde; relleno el inicio para alinear audio y video`);
    const fx = path.join(W, 'seg_fix.mp4');
    const q = await run(FFMPEG, ['-y', '-v', 'error', '-i', seg, '-vf', `setpts=PTS-STARTPTS,tpad=start_duration=${vs.toFixed(3)}:start_mode=clone`, '-af', 'asetpts=PTS-STARTPTS', '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', fx]);
    if (q.code === 0 && fs.existsSync(fx)) fs.renameSync(fx, seg); else console.log('AVISO no pude alinear el inicio: ' + q.stderr.slice(-200));
  }
}
const info = probe(seg);
if (!info.tieneVideo) { console.error('ERROR El trozo no tiene video (¿se grabó solo el audio?). Hace falta video para armar el clip.'); process.exit(1); }
const W0 = info.width, H0 = info.height;
const FPS = Math.min(60, Math.max(24, Math.round(info.fps) || 30));
console.log(`  origen ${W0}×${H0} @${FPS} (${calidadOrigen})${W0 < 1000 ? ' · calidad baja: el vertical se verá suave' : ''}`);

// ---------- 2) subtítulos: Whisper sobre el tramo exacto ----------
console.log('PASO 2/6 Escuchando el tramo para los subtítulos (Whisper)…');
const fTr = path.join(W, 'transcripcion.json');
fs.writeFileSync(path.join(W, 'tramos.json'), JSON.stringify([{ id: 'clip', start: 0, end: info.duration }]));
{
  const r = await run(PY, [path.join(aqui, 'transcribir-candidatos.py'), seg, path.join(W, 'tramos.json'), fTr, ...(FUENTE && FUENTE.idioma ? ['--lang', FUENTE.idioma] : [])], { env: ent, onLine: (s, l) => { if (/^PROGRESO/.test(l)) console.log(l); } });
  if (r.code !== 0 || !fs.existsSync(fTr)) { console.error('ERROR Whisper no terminó. ' + r.stderr.slice(-300)); process.exit(1); }
}
const palabras = [];
for (const s of (rj(fTr, [])[0] || { segmentos: [] }).segmentos) { if (s.dudosa && s.text.length < 18) continue; for (const w of s.words) palabras.push(w); }
console.log('  ' + palabras.length + ' palabras');

// ---------- 3) caras y boca (quién habla) ----------
console.log('PASO 3/6 Buscando las caras y quién habla…');
let caras = null;
if (arg('caras-json', '')) caras = rj(path.resolve(arg('caras-json', '')), null); // solo para pruebas: usar un caras.json ya hecho
else if (!flag('sin-caras') && !JUEGO && FACE_PY && CARAS_MODELO) {
  const fC = path.join(W, 'caras.json');
  await run(FACE_PY, [path.join(aqui, 'caras.py'), 'video', seg, '--fps', '6', '--ancho', '640', '--salida', fC], { env: ent });
  caras = rj(fC, null);
}
// quién sale (reconocimiento facial con las fotos de 6_PARTICIPANTES): para el caption, los hashtags y el título
let quien = m.quien && m.quien.length ? m.quien : [], quienCorto = [];
if (!flag('sin-reconocer') && !FUENTE && FACE_PY && fs.existsSync(path.join(DIRS.gente, 'galeria.npz')) && fs.existsSync(path.join(DIRS.tools, 'modelos', 'face_sface.onnx'))) {
  const fQ = path.join(W, 'quien.json');
  await run(FACE_PY, [path.join(aqui, 'reconocer.py'), 'video', seg, '--salida', fQ], { env: { ...ent, GTA_DIR: path.resolve(DIRS.gente, '..') } });
  const r = rj(fQ, null);
  if (r && r.length) { quien = [...new Set(r.map((x) => x.nombre))].slice(0, 3); quienCorto = [...new Set(r.map((x) => x.corto))].slice(0, 2); console.log('  sale: ' + quien.join(', ')); }
}
const sx = caras ? caras.fuente_w / caras.w : 1;
const habla = (t) => palabras.some((p) => t >= p.s - 0.2 && t <= p.e + 0.25);

// pistas de caras por cercanía + puntaje de movimiento de boca
const pistas = [];
const muestras = [];
if (caras) for (const cu of caras.cuadros) {
  const asign = [];
  for (const c of cu.caras) {
    const cx = (c.x + c.w / 2) * sx, cy = (c.y + c.h / 2) * sx, w = c.w * sx;
    let pi = -1, best = 1e9;
    pistas.forEach((p, k) => { const d = Math.abs(p.cx - cx) + Math.abs(p.cy - cy); if (d < Math.max(60, p.w * 0.9) && d < best) { best = d; pi = k; } });
    if (pi < 0) { pistas.push({ cx, cy, w, h: c.h * sx, n: 0 }); pi = pistas.length - 1; }
    const p = pistas[pi]; p.cx = cx; p.cy = cy; p.w = w; p.h = c.h * sx; p.n++;
    asign.push({ pista: pi, cx, cy, w, h: c.h * sx, mov: c.mov || 0, score: c.score });
  }
  muestras.push({ t: cu.t, caras: asign });
}
const conCara = muestras.filter((q) => q.caras.length).length;
const modoPersona = caras && muestras.length && conCara / muestras.length >= 0.4;
console.log(`  ${pistas.length} personas distintas · caras en ${muestras.length ? Math.round((100 * conCara) / muestras.length) : 0} % del tramo → ${modoPersona ? 'encuadre en quien habla' : 'imagen completa (no hay caras claras)'}`);

// ---------- 4) encuadre: cámara QUIETA ----------
// · con caras («pantalla completa» del diseño): recorte 9:16 a toda la altura del origen (máxima resolución), solo se mueve en horizontal
// · tomas fijas de al menos MIN_TOMA s; cambiar de persona = CORTE (nunca paneo de una cara a otra)
// · si el que habla y otra persona caben juntos en el recorte, se encuadran los dos (así no hace falta cambiar)
// · sin caras claras: marco «clásico» del diseño (el 16:9 completo en la ventana del centro)
console.log('PASO 4/6 Calculando el encuadre (cámara quieta)…');
const MIN_TOMA = +arg('min-toma', 3.5), RETO_SEG = 1.5, PERDIDA_SEG = 0.6;
let CW = 0, CH = 0, ruta = []; // ruta = [{t, x, y}] esquina de arriba-izquierda del recorte (px del origen)
let cortes = 0;
if (modoPersona) {
  CH = Math.floor(H0 / 2) * 2;
  CW = Math.min(Math.floor(W0 / 2) * 2, Math.round((CH * ASP) / 2) * 2);
  const hist = new Map();
  const sc = (pi, t) => { const h = (hist.get(pi) || []).filter((x) => Math.abs(x.t - t) <= 0.8); return h.length ? h.reduce((a, x) => a + x.mov, 0) / h.length : 0; };
  let actual = -1, desdeT = -1e9, reto = -1, retoDesde = 0, perdidaDesde = null;
  const elegido = [];
  for (const q of muestras) {
    for (const c of q.caras) { if (!hist.has(c.pista)) hist.set(c.pista, []); hist.get(c.pista).push({ t: q.t, mov: c.mov }); }
    const vivas = q.caras.map((c) => c.pista);
    const grande = () => vivas.slice().sort((a, b) => pistas[b].w - pistas[a].w)[0];
    if (actual < 0) { if (vivas.length) { actual = grande(); desdeT = q.t; } elegido.push(actual); continue; }
    if (!vivas.includes(actual)) {
      // la persona salió del cuadro (o la transmisión cambió de cámara): esperar un poco antes de cortar
      if (perdidaDesde == null) perdidaDesde = q.t;
      if (q.t - perdidaDesde >= PERDIDA_SEG && vivas.length) { actual = grande(); desdeT = q.t; perdidaDesde = null; reto = -1; }
      elegido.push(actual); continue;
    }
    perdidaDesde = null;
    if (habla(q.t) && vivas.length > 1) {
      const mejor = vivas.slice().sort((a, b) => sc(b, q.t) - sc(a, q.t))[0];
      if (mejor !== actual && sc(mejor, q.t) > 1.5 * sc(actual, q.t) + 0.4) {
        if (reto !== mejor) { reto = mejor; retoDesde = q.t; }
        if (q.t - retoDesde >= RETO_SEG && q.t - desdeT >= MIN_TOMA) { actual = mejor; desdeT = q.t; reto = -1; }
      } else reto = -1;
    }
    elegido.push(actual);
  }
  // objetivo por muestra: la cara elegida; si otra cara cabe junto a ella en el recorte, el centro de las dos
  const objetivo = muestras.map((q, i) => {
    const c = q.caras.find((x) => x.pista === elegido[i]);
    if (!c) return null;
    const juntas = q.caras.filter((o) => o !== c && Math.abs(o.cx - c.cx) + (o.w + c.w) / 2 < CW * 0.9);
    let cx = c.cx;
    if (juntas.length) { const todos = [c, ...juntas]; cx = (Math.min(...todos.map((o) => o.cx - o.w / 2)) + Math.max(...todos.map((o) => o.cx + o.w / 2))) / 2; }
    return cx;
  });
  // tomas = tramos con la misma persona elegida; cada toma se queda FIJA (mediana), salvo que la persona camine mucho: entonces la sigue despacio
  const tomas = [];
  muestras.forEach((q, i) => { const last = tomas[tomas.length - 1]; if (!last || last.p !== elegido[i]) tomas.push({ p: elegido[i], i0: i, i1: i }); else last.i1 = i; });
  const lim = (x) => Math.max(0, Math.min(W0 - CW, Math.round(x - CW / 2)));
  // x de cada toma = mediana de su objetivo; luego se simplifica para que la cámara casi no se mueva:
  //  · tomas seguidas con encuadre parecido (< 30 % del ancho del recorte) se unen  · tomas de menos de MIN_TOMA s se absorben en la vecina más parecida
  const tAt = (i) => muestras[Math.min(i, muestras.length - 1)].t;
  let ultimoX = W0 / 2;
  for (const tm of tomas) {
    const xs = []; for (let i = tm.i0; i <= tm.i1; i++) if (objetivo[i] != null) xs.push(objetivo[i]);
    const ord = xs.sort((a, b) => a - b);
    tm.x = ord.length ? ord[Math.floor(ord.length / 2)] : ultimoX; ultimoX = tm.x;
  }
  const durT = (tm) => tAt(tm.i1 + 1) - tAt(tm.i0) + (tm.i1 + 1 >= muestras.length ? 1 / 6 : 0);
  const unir = (k) => { const a = tomas[k], b = tomas[k + 1]; const da = durT(a), db = durT(b); a.x = (a.x * da + b.x * db) / (da + db); a.i1 = b.i1; tomas.splice(k + 1, 1); };
  for (let cambio = true; cambio && tomas.length > 1;) {
    cambio = false;
    for (let k = 0; k < tomas.length - 1; k++) if (Math.abs(tomas[k].x - tomas[k + 1].x) < CW * 0.3) { unir(k); cambio = true; break; }
    if (cambio) continue;
    // la toma más corta por debajo del mínimo se une con su vecina más parecida
    let corta = -1; tomas.forEach((tm, k) => { if (durT(tm) < MIN_TOMA && (corta < 0 || durT(tm) < durT(tomas[corta]))) corta = k; });
    if (corta >= 0) {
      const izq = corta > 0 ? Math.abs(tomas[corta - 1].x - tomas[corta].x) : Infinity, der = corta < tomas.length - 1 ? Math.abs(tomas[corta + 1].x - tomas[corta].x) : Infinity;
      unir(izq <= der ? corta - 1 : corta); cambio = true;
    }
  }
  const pts = [];
  tomas.forEach((tm, k) => { for (let i = tm.i0; i <= tm.i1; i++) pts.push({ t: muestras[i].t, x: lim(tm.x), y: 0, corte: i === tm.i0 && k > 0 }); });
  cortes = tomas.length - 1;
  // a 12 por segundo: dentro de una toma se interpola; en un corte se salta de golpe
  for (let t = 0; t <= info.duration; t += 1 / 12) {
    let k = pts.findIndex((p) => p.t > t); if (k < 0) k = pts.length - 1;
    const b = pts[k], a = pts[Math.max(0, k - 1)];
    const f = b.corte || b.t <= a.t ? 0 : Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t)));
    ruta.push({ t, x: Math.round(a.x + (b.x - a.x) * f), y: 0 });
  }
  if (!ruta.length) ruta.push({ t: 0, x: lim(W0 / 2), y: 0 });
  fs.writeFileSync(path.join(W, 'cmds.txt'), ruta.map((p) => `${p.t.toFixed(3)} crop@c x ${p.x};`).join('\n'));
  console.log(`  ${tomas.length} tomas · ${cortes} cortes · recorte ${CW}×${CH} del origen`);
}
const MODO = COMPACTA || PANTALLA_COMPLETA || JUEGO ? LAYOUT : modoPersona ? 'completa' : 'clasico';

// ---------- overlay «No Corre a Na'» (diseno/overlay.html → PNG transparentes con Chrome) ----------
const enm = (t) => (cfg.enmascarar === false ? String(t) : String(t).replace(/\p{L}+/gu, (x) => maskWord(x)));
const MAY = (t) => String(t).toLocaleUpperCase('es');
const partir = (texto, maxPal = 6) => { // 1–2 líneas equilibradas, máx. 6 palabras (regla del diseño)
  const w = String(texto).trim().split(/\s+/).filter(Boolean).slice(0, maxPal);
  if (w.join(' ').length <= 12 || w.length < 2) return [w.join(' ')];
  let best = 1, peor = 1e9;
  for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' ').length, b = w.slice(i).join(' ').length; if (Math.max(a, b) < peor) { peor = Math.max(a, b); best = i; } }
  return [w.slice(0, best).join(' '), w.slice(best).join(' ')];
};
const titulo = (m.tituloAuto !== false && quienCorto.length) ? tituloDominicano({ id, tipo: m.tipo, nombres: quienCorto }) : (String(m.titulo || '').trim() || tituloDominicano({ id, tipo: m.tipo, texto: m.texto, hits: m.hits }));
const INTROS = { romance: '¡HAY QUÍMICA!', pelea: '¡SE PRENDIÓ LA CASA!', confesion: '¡LO SOLTÓ TODO!', conversacion: 'ESCUCHA LO QUE DIJO', reto: '¿LO LOGRÓ O NO?', gracioso: '¡NO PUEDE SER!' };
const intro = String(m.intro || '').trim() || INTROS[m.tipo] || INTROS.conversacion;
const inicioShow = Date.parse((cfg.directo && cfg.directo.inicio) || '2026-11-23T21:00:00-04:00');
const dia = m.ts ? Math.max(1, Math.floor((Date.parse(m.ts) - inicioShow) / 86400000) + 1) : 1;
const CHIPS = FUENTE ? (FUENTE.chips && FUENTE.chips.length ? FUENTE.chips : [{ t: String(FUENTE.nombre).toUpperCase().slice(0, 16), tipo: 'rojo' }]) : [{ t: 'DÍA ' + dia, tipo: 'rojo' }, { t: '[CASA ALOFOKE 3]', tipo: 'noche' }];
const CREDITO = FUENTE ? { cuenta: FUENTE.credito || '', red: FUENTE.plataforma || 'YOUTUBE' } : { cuenta: (cfg.marca && cfg.marca.fuente) || '@ALOFOKERADIOSHOW', red: 'YOUTUBE' };
const HANDLE = (cfg.marca && cfg.marca.handle) || (cfg.cuentas && (cfg.cuentas.tiktok || cfg.cuentas.instagram)) || '@nocorreana';
// subtítulos por FRASE (máx. 2 líneas) con UNA palabra clave en caja roja
const VACIAS = new Set('que de la el los las un una y a en con por para lo le se me te mi tu yo es no si ya eso esa ese este esta pero como más mas muy del al su sus nos ni o u e ahí aquí allá cuando donde porque pues tan'.split(' '));
const FUERTE = /^(mentira|mentiros[oa]|respet\w*|c[aá]llate|traici[oó]n|traidor[a]?|falso|falsa|hip[oó]crita|nominad[oa]|eliminad[oa]|verdad|nunca|jam[aá]s|amor|beso|novi[oa]|pelea|basta|loc[oa]|dios)$/i;
const limpiaPal = (w) => enm(String(w).replace(/[.,;:!?¡¿…"“”()«»\[\]]/g, '').trim());
const frases = [];
{
  let cur = [];
  const cerrar = () => { if (cur.length) frases.push(cur); cur = []; };
  for (let i = 0; i < palabras.length; i++) {
    const w = { ...palabras[i], txt: limpiaPal(palabras[i].w) }; if (!w.txt) continue;
    const prev = cur[cur.length - 1];
    const largo = cur.reduce((a, x) => a + x.txt.length + 1, 0) + w.txt.length;
    if (prev && (w.s - prev.e > 0.45 || largo > (LAYOUT === 'compacta' ? 26 : 34) || /[.?!…]$/.test(prev.w))) cerrar();
    cur.push(w);
  }
  cerrar();
}
const subs = frases.map((f, i) => {
  const cand = f.map((w, k) => ({ k, w: w.txt, peso: FUERTE.test(w.txt) ? 100 : VACIAS.has(w.txt.toLowerCase()) || w.txt.length < 4 ? 0 : w.txt.length }));
  const clave = cand.sort((a, b) => b.peso - a.peso)[0];
  const toks = f.map((w, k) => (clave && clave.peso > 0 && k === clave.k ? `[[${w.txt}]]` : w.txt));
  const plano = f.map((w) => w.txt);
  let lineas = [toks.join(' ')];
  if (LAYOUT !== 'compacta' && plano.join(' ').length > 18 && toks.length > 1) {
    let best = 1, peor = 1e9;
    for (let k = 1; k < toks.length; k++) { const a = plano.slice(0, k).join(' ').length, b = plano.slice(k).join(' ').length; if (Math.max(a, b) < peor) { peor = Math.max(a, b); best = k; } }
    lineas = [toks.slice(0, best).join(' '), toks.slice(best).join(' ')];
  }
  const sig = frases[i + 1];
  const s0 = Math.max(0, f[0].s - 0.05);
  let e0 = sig && sig[0].s - f[f.length - 1].e < 0.6 ? sig[0].s - 0.05 : f[f.length - 1].e + 0.3;
  return { s: s0, e: Math.max(e0, s0 + 0.4), lineas };
});
// línea de tiempo de estados del overlay
const D = info.duration, T_FIN = FIN ? Math.max(0.5, D - FIN) : D + 1, INTRO_SEG = PANTALLA_COMPLETA || JUEGO ? 0 : Math.min(2.5, T_FIN);
const hookLineas = partir(MAY(enm(titulo)));
const introLineas = partir(MAY(enm(intro)));
const tagNombre = (m.quien || [])[0];
const tagIni = INTRO_SEG, tagFin = INTRO_SEG + 3.5;
const cortesT = new Set([0, T_FIN, INTRO_SEG, ...(tagNombre ? [tagIni, tagFin] : []), ...subs.flatMap((x) => [x.s, x.e])].filter((t) => t >= 0 && t <= D).map((t) => +t.toFixed(3)));
for (let k = 1; k <= 8; k++) cortesT.add(+((0.32 * k) / 8).toFixed(3)); // animación «pop» de la intro
const marcas = [...cortesT, D].sort((a, b) => a - b);
const tramosOv = [];
for (let i = 0; i < marcas.length - 1; i++) {
  const s0 = marcas[i], e0 = marcas[i + 1]; if (e0 - s0 < 0.0005) continue;
  const mid = (s0 + e0) / 2;
  let estado;
  if (mid >= T_FIN) estado = { final: { texto: FUENTE ? (FUENTE.finalTexto || "SÍGUENOS PA' MÁS CLIPS") : "SÍGUENOS PA' MÁS DE LA CASA", handle: HANDLE } };
  else {
    const sb = subs.find((x) => mid >= x.s && mid < x.e);
    estado = { modo: MODO, chips: CHIPS, hook: hookLineas, credito: CREDITO, sub: sb ? sb.lineas : null };
    if (mid < INTRO_SEG) estado.intro = { lineas: introLineas, chips: CHIPS, pop: Math.min(1, +(0.45 + 0.55 * (s0 / 0.32)).toFixed(2)) }; // visible desde el cuadro 0
    if (tagNombre && mid >= tagIni && mid < tagFin) estado.tag = { nombre: tagNombre, detalle: 'CASA ALOFOKE 3' };
  }
  tramosOv.push({ s: s0, e: e0, estado });
}
if (!rutaChrome()) { console.error('ERROR Para el overlay hace falta Google Chrome instalado (o la variable CHROME).'); process.exit(1); }
fs.rmSync(path.join(W, 'capas'), { recursive: true, force: true });
let OV;
try { OV = await renderOverlay({ escala: K, dur: D, fps: 30, tramos: tramosOv }, path.join(W, 'capas'), (l) => console.log(l)); }
catch (e) { console.error('ERROR No pude dibujar el overlay: ' + e.message); process.exit(1); }

// ---------- 5) render ----------
console.log('PASO 5/6 Armando el video vertical con el overlay…');
let fc;
if (CONVENTANA) {
  // fondo oscuro del encabezado + video en la ventana de abajo (el overlay pone encabezado, línea roja y esquinas)
  const base = `color=c=0x0A0E1F:s=${OW}x${OH}:r=${FPS}[bg]`;
  if (modoPersona) {
    fc = `${base};[0:v]setpts=PTS-STARTPTS,sendcmd=f=cmds.txt,crop@c=w=${CW}:h=${CH}:x=0:y=0,scale=${OW}:${VH}:flags=lanczos,unsharp=5:5:0.4[fg];[bg][fg]overlay=0:${VY}:shortest=1[o];[o][1:v]overlay=0:0:format=auto:eof_action=repeat,format=yuv420p[v]`;
  } else {
    // sin caras claras: el 16:9 completo centrado en la ventana, con el mismo video desenfocado de relleno
    const fh = Math.round(((OW * H0) / W0) / 2) * 2;
    fc = `${base};[0:v]setpts=PTS-STARTPTS,split=2[a][b];[a]scale=${OW}:${VH}:force_original_aspect_ratio=increase,crop=${OW}:${VH},gblur=sigma=24,eq=brightness=-0.22[blur];[b]scale=${OW}:${fh}:flags=lanczos,unsharp=5:5:0.3[fg];[blur][fg]overlay=0:(${VH}-${fh})/2[win];[bg][win]overlay=0:${VY}:shortest=1[o];[o][1:v]overlay=0:0:format=auto:eof_action=repeat,format=yuv420p[v]`;
  }
} else if (modoPersona) {
  fc = `[0:v]setpts=PTS-STARTPTS,sendcmd=f=cmds.txt,crop@c=w=${CW}:h=${CH}:x=0:y=0,scale=${OW}:${OH}:flags=lanczos,unsharp=5:5:0.4[fg];[fg][1:v]overlay=0:0:format=auto:eof_action=repeat,format=yuv420p[v]`;
} else {
  const wy = ev2(600), wh = ev2(608); // ventana 16:9 del marco clásico
  fc = `color=c=0x0A0E1F:s=${OW}x${OH}:r=${FPS}[bg];[0:v]setpts=PTS-STARTPTS,scale=${OW}:${wh}:flags=lanczos,unsharp=5:5:0.3[fg];[bg][fg]overlay=0:${wy}:shortest=1[o];[o][1:v]overlay=0:0:format=auto:eof_action=repeat,format=yuv420p[v]`;
}
const salida = path.join(DIRS.listos, clipId + '.mp4');
const tmpOut = path.join(W, 'salida.mp4');
{
  const af = FIN ? `loudnorm=I=-14:TP=-1.5:LRA=11,afade=t=out:st=${Math.max(0, T_FIN).toFixed(2)}:d=${FIN}` : 'loudnorm=I=-14:TP=-1.5:LRA=11';
  const r = await run(FFMPEG, ['-y', '-v', 'error', '-progress', 'pipe:1', '-nostats', '-i', seg, '-framerate', String(OV.fps), '-i', OV.patron, '-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-af', af, '-r', String(FPS), '-t', D.toFixed(3),
    '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-profile:v', 'high', '-maxrate', RES > 1080 ? '40M' : '25M', '-bufsize', RES > 1080 ? '80M' : '50M', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', tmpOut], { cwd: W,
    onLine: (s, l) => { const k = /^out_time_us=(\d+)/.exec(l); if (k) { const sgs = Math.round(+k[1] / 1e6); if (sgs % 5 === 0) console.log(`PROGRESO ${sgs} s de ${Math.round(D)} s`); } } });
  if (r.code !== 0 || !fs.existsSync(tmpOut)) { console.error('ERROR ffmpeg no pudo armar el video. ' + r.stderr.slice(-500)); process.exit(1); }
}
fs.copyFileSync(tmpOut, salida + '.tmp'); fs.renameSync(salida + '.tmp', salida); // atómico: nadie ve un MP4 a medias
fs.rmSync(tmpOut, { force: true }); // no dejar una copia duplicada del clip en 3_CLIPS

// ---------- 6) cuadro real para la miniatura + datos del clip ----------
console.log('PASO 6/6 Sacando el cuadro para la miniatura y guardando los datos…');
// cuadro del recorte (sin texto) en el momento con la cara más grande, para que la miniatura parta de una imagen REAL del clip
let tBest = Math.min(info.duration * 0.4, Math.max(0, info.duration - FIN - 0.5));
if (muestras.length) { let mx = 0; for (const q of muestras) for (const c of q.caras) if (c.w > mx && q.t > 0.5 && q.t < info.duration - FIN - 0.5) { mx = c.w; tBest = q.t; } }
const cuadro = path.join(DIRS.listos, clipId + '_cuadro.jpg');
{
  let vf = `scale=${OW}:-2:flags=lanczos`;
  if (modoPersona) { const p = ruta.reduce((a, b) => (Math.abs(b.t - tBest) < Math.abs(a.t - tBest) ? b : a), ruta[0]); vf = `crop=${CW}:${CH}:${p.x}:0,scale=${OW}:${VH}:flags=lanczos`; }
  await run(FFMPEG, ['-y', '-v', 'error', '-ss', tBest.toFixed(2), '-i', seg, '-frames:v', '1', '-vf', vf, '-q:v', '2', cuadro]);
}
const datos = { id: clipId, momento: id, titulo, intro, quien, overlay: (FUENTE ? FUENTE.nombre : 'No Corre a Na') + ' · ' + MODO, layout: LAYOUT, cortes, tipo: m.tipo || 'conversacion', trozo: m.trozo, hora: m.hora, ts: m.ts, t0: m.t0, t1: m.t1, duracion: Math.round(info.duration * 10) / 10,
  resumen: '', salida: `${OW}×${OH}`, fin: FIN, origen: { ancho: W0, alto: H0, fps: FPS, calidad: calidadOrigen, hq: calidadOrigen !== 'grabación' }, encuadre: modoPersona ? 'persona' : 'clasico', personas: pistas.length, palabras: palabras.length,
  texto: palabras.map((p) => p.w).join(' ').slice(0, 800), creado: new Date().toISOString() };
if (FUENTE) datos.fuente = { id: FUENTE.id, nombre: FUENTE.nombre, juego: FUENTE.juego || FUENTE.nombre, perfil: FUENTE.perfil, tipo: FUENTE.tipo, credito: FUENTE.credito, creditoTexto: FUENTE.creditoTexto, hashtags: FUENTE.hashtags, aviso: FUENTE.aviso, plataforma: FUENTE.plataforma, url: FUENTE.url };
const previo = rj(path.join(DIRS.listos, clipId + '.json'), {}) || {};
wj(path.join(DIRS.listos, clipId + '.json'), { ...datos, publicar: previo.publicar, miniaturas: previo.miniaturas, titulos: previo.titulos, subido: previo.subido });
// subtítulos .es_LA.srt (Facebook) + transcripción .txt al lado del MP4
try { const t = escribirTranscripts(clipId); if (t) console.log('  subtítulos: ' + path.basename(t.srt) + ' + ' + path.basename(t.txt)); } catch (e) { console.log('AVISO no pude escribir los subtítulos: ' + e.message); }
// memes de reacción (sin texto, con el logo) de este mismo tramo en alta calidad: no cuesta descarga extra
if (!flag('sin-memes') && !FUENTE && calidadOrigen !== 'grabación') { try { const n = await memesDeVideo({ video: seg, momento: id, log: (l) => console.log('  ' + l) }); if (n) console.log('  memes: ' + n + ' imágenes nuevas en 7_MEMES'); } catch (e) { console.log('AVISO no pude hacer los memes: ' + e.message); } }
// el momento queda marcado como clip hecho
const arr = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
const mm = arr.find((x) => x.id === id); if (mm) { mm.estado = 'aprobado'; mm.clip = clipId; if (quien.length) mm.quien = quien; wj(path.join(DIRS.momentos, 'momentos.json'), arr); }
console.log(`Listo en ${Math.round((Date.now() - t00) / 1000)} s · ${Math.round(fs.statSync(salida).size / 1048576 * 10) / 10} MB`);
console.log('CLIP_LISTO ' + salida);
