// fuente.mjs — trabajador de UNA fuente adicional.   Uso: node fuente.mjs <id>     (lo lanza el panel; es seguro repetirlo: retoma donde quedó)
//   · video o archivo: descarga (yt-dlp) → corta en trozos de N min → busca momentos en cada trozo → arma los mejores clips
//   · directo (YouTube): enciende el grabador de ESA fuente (grabador.mjs con su propia carpeta) y termina; el grabador hace el resto solo
// Todo lo pesado corre con GTA_DIR=fuentes/<id>: datos aislados de La Casa de Alofoke. Cede el paso al directo principal (es lo que tiene prisa).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, DIRS, YTDLP, FFMPEG, rj, wj, libreGB, probe } from './common.mjs';
import { rutaFuente, leerFuente, vivo } from './fuentes.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const id = process.argv[2];
const F = leerFuente(id);
if (!F) { console.error('ERROR No existe la fuente ' + id); process.exit(1); }
const R = rutaFuente(id);
const EST = path.join(R, 'estado.json');
let cur = rj(EST, {}) || {};
const est = (o) => { cur = { ...cur, ...o, pid: process.pid, actualizado: Date.now() }; wj(EST, cur); };
const log = (...a) => console.log(new Date().toLocaleTimeString('es-DO'), ...a);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const envFuente = { GTA_DIR: R, GTA_TOOLS: DIRS.tools };

// ---------- directo: encender SU grabador y listo ----------
if (F.tipo === 'live') {
  const pf = path.join(R, '1_GRABACIONES', 'grabador.pid');
  if (vivo((rj(pf, {}) || {}).pid)) { log('El grabador de esta fuente ya está corriendo.'); process.exit(0); }
  fs.mkdirSync(path.join(R, '1_GRABACIONES'), { recursive: true });
  const lf = fs.openSync(path.join(R, 'grabador.log'), 'a');
  spawn(process.execPath, [path.join(aqui, 'grabador.mjs'), '--minutos', String(F.chunkMin || 10)], { env: { ...process.env, ...envFuente }, detached: true, stdio: ['ignore', lf, lf], windowsHide: true }).unref();
  log('Grabador de «' + F.nombre + '» encendido.');
  process.exit(0);
}

// ---------- ayudas ----------
let hijo = null, detenido = false;
function correr(cmd, args, { env, onLine } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { env: { ...process.env, ...(env || {}) }, windowsHide: true }); hijo = p;
    let err = '';
    const feed = (st) => { let b = ''; return (d) => { b += d.toString(); let i; while ((i = b.search(/\r\n|\n|\r/)) >= 0) { const l = b.slice(0, i); b = b.slice(i + (b[i] === '\r' && b[i + 1] === '\n' ? 2 : 1)); if (st === 'err') err += l + '\n'; if (onLine) onLine(l, st); } }; };
    p.stdout.on('data', feed('out')); p.stderr.on('data', feed('err'));
    p.on('error', (e) => resolve({ code: -1, stderr: String(e) }));
    p.on('close', (code) => { hijo = null; resolve({ code, stderr: err }); });
  });
}
process.on('SIGTERM', () => { detenido = true; if (hijo) hijo.kill('SIGTERM'); est({ estado: 'detenido', fase: 'detenida', texto: 'Detenida. Toca Reanudar para seguir donde quedó.' }); setTimeout(() => process.exit(0), 600); });

// el directo principal tiene prisa (YouTube solo guarda ~1 h en 1080p): si está trabajando, esperamos (máx. 15 min para no quedarnos esperando para siempre)
async function cederAlPrincipal(maxMs = 15 * 60e3) {
  const t0 = Date.now();
  while (!detenido && Date.now() - t0 < maxMs) {
    const c = rj(path.join(ROOT, '1_GRABACIONES', 'cola.json'), null);
    const ocupado = c && Date.now() - (c.actualizado || 0) < 5 * 60e3 && (c.actual || (c.pendientes || []).length);
    if (!ocupado) return;
    est({ texto: 'Esperando a que el directo principal termine sus clips…' }); await espera(15000);
  }
}
// una sola fuente a la vez trabaja pesado (si no, el Mac se satura)
const LOCK = path.join(path.dirname(R), '.turno');
async function tomarTurno() {
  const pf = path.join(LOCK, 'pid');
  while (!detenido) {
    try { fs.mkdirSync(LOCK); fs.writeFileSync(pf, String(process.pid)); return; } catch { /* ocupado */ }
    let dueno = 0; try { dueno = +fs.readFileSync(pf, 'utf8'); } catch { /* aún no escribió su pid */ }
    const viejo = (() => { try { return Date.now() - fs.statSync(LOCK).mtimeMs > 30000; } catch { return true; } })();
    if ((dueno && !vivo(dueno)) || (!dueno && viejo)) { fs.rmSync(LOCK, { recursive: true, force: true }); continue; }
    est({ texto: 'Esperando turno (otra fuente está trabajando)…' }); await espera(10000);
  }
}
const soltarTurno = () => { try { fs.rmSync(LOCK, { recursive: true, force: true }); } catch { /* nada */ } };

// ---------- 1) el video ----------
async function conseguirVideo() {
  const ent = path.join(R, 'entrada');
  fs.mkdirSync(ent, { recursive: true });
  const buscar = () => fs.readdirSync(ent).find((n) => /\.(mp4|mov|mkv|webm|m4v|avi|ts)$/i.test(n) && !/\.part$|\.ytdl$/i.test(n));
  if (buscar()) return path.join(ent, buscar());
  if (F.tipo === 'archivo') throw new Error('No encuentro el archivo subido (tienes que volver a subirlo).');
  const libre = libreGB(R);
  if (libre != null && libre < 12) throw new Error(`Poco espacio en el disco (${libre} GB libres). Libera espacio y toca Reanudar.`);
  est({ fase: 'descargando', texto: 'Descargando el video…', pct: 0 });
  log('Descargando', F.url, 'hasta', F.altura + 'p');
  const fmt = `bv*[height<=${F.altura}]+ba/b[height<=${F.altura}]/bv*+ba/b`;
  const r = await correr(YTDLP, ['--no-playlist', '--newline', '--no-warnings', '-f', fmt, '--merge-output-format', 'mkv', '-o', path.join(ent, 'video.%(ext)s'), F.url],
    { onLine: (l) => { const m = /\[download\]\s+([\d.]+)%/.exec(l); if (m) { const p = Math.round(+m[1]); if (p !== cur.pct) est({ pct: p, texto: `Descargando el video… ${p} %` }); } } });
  if (detenido) return null;
  if (r.code !== 0 || !buscar()) throw new Error('No pude descargar el video: ' + (r.stderr.trim().split('\n').pop() || 'error').slice(0, 200));
  return path.join(ent, buscar());
}

// ---------- 2) cortar en trozos (sin recodificar) ----------
async function trocear(archivo) {
  const dir = path.join(R, '1_GRABACIONES', 'trozos'), idxF = path.join(R, '1_GRABACIONES', 'trozos.json');
  fs.mkdirSync(dir, { recursive: true });
  const previo = rj(idxF, []) || [];
  if (previo.length && previo.every((t) => fs.existsSync(path.join(dir, t.archivo)))) return;
  est({ fase: 'preparando', texto: 'Preparando el video (cortándolo en trozos de ' + (F.chunkMin || 10) + ' min)…', pct: null });
  const total = probe(archivo).duration;
  const r = await correr(FFMPEG, ['-y', '-v', 'error', '-i', archivo, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-f', 'segment', '-segment_time', String((F.chunkMin || 10) * 60), '-reset_timestamps', '1', '-segment_format', 'matroska', path.join(dir, F.prefijo + '_%03d.mkv')]);
  if (detenido) return;
  const files = fs.readdirSync(dir).filter((n) => n.startsWith(F.prefijo + '_') && n.endsWith('.mkv')).sort();
  if (r.code !== 0 || !files.length) throw new Error('No pude cortar el video en trozos: ' + r.stderr.slice(-200));
  let desde = 0; const base = Date.parse(F.creado) || Date.now();
  const idx = files.map((n) => { const dur = probe(path.join(dir, n)).duration; const t = { archivo: n, inicio: new Date(base + desde * 1000).toISOString(), segundos: Math.round(dur * 10) / 10, desde: Math.round(desde * 10) / 10, hq: true, analizado: false }; desde += dur; return t; });
  if (total && desde < total - Math.max(5, total * 0.03)) throw new Error(`El corte quedó incompleto (${Math.round(desde)} s de ${Math.round(total)} s). Se conserva el video original.`); // solo preocupa si los trozos cubren MENOS que el video (más es normal: cada trozo trae un pequeño desfase)
  wj(idxF, idx);
  fs.rmSync(archivo, { force: true }); // los trozos ya tienen todo el video: se borra el original para no ocupar el doble de disco
  log(idx.length + ' trozos listos');
}

// ---------- 3) buscar momentos ----------
async function analizar() {
  const idxF = path.join(R, '1_GRABACIONES', 'trozos.json');
  const todos = (rj(idxF, []) || []);
  for (let i = 0; i < todos.length && !detenido; i++) {
    const t = (rj(idxF, []) || [])[i]; if (!t || t.analizado) continue;
    await cederAlPrincipal(); await tomarTurno(); if (detenido) return;
    est({ fase: 'analizando', texto: `Buscando los mejores momentos (trozo ${i + 1} de ${todos.length})…`, pct: Math.round((i / todos.length) * 100), paso: i + 1, pasos: todos.length });
    const r = await correr(process.execPath, [path.join(aqui, 'analizar-trozo.mjs'), t.archivo, '--top', '8'], { env: envFuente });
    soltarTurno();
    if (r.code !== 0 && !detenido) log('AVISO falló el análisis de ' + t.archivo + ': ' + r.stderr.trim().split('\n').pop());
  }
}

// ---------- 4) armar los mejores clips ----------
async function clips() {
  const fm = path.join(R, '2_MOMENTOS', 'momentos.json');
  const mom = rj(fm, []) || [];
  const hechos = mom.filter((m) => m.clip).length;
  const faltan = Math.max(0, (F.maxClips || 10) - hechos);
  let cand = mom.filter((m) => !m.clip && m.estado !== 'descartado' && (m.score || 0) >= (F.minScore ?? 6)).sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, faltan);
  let aviso = '';
  if (!cand.length && !hechos && mom.length) { cand = mom.filter((m) => m.estado !== 'descartado').sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, Math.min(3, faltan)); aviso = ' (no hubo momentos muy fuertes: hice los 3 mejores)'; }
  for (let i = 0; i < cand.length && !detenido; i++) {
    await cederAlPrincipal(); await tomarTurno(); if (detenido) return;
    est({ fase: 'clips', texto: `Armando clips (${i + 1} de ${cand.length}) · ${cand[i].titulo || cand[i].id}`, pct: Math.round((i / cand.length) * 100), paso: i + 1, pasos: cand.length });
    const r = await correr(process.execPath, [path.join(aqui, 'hacer-clip.mjs'), cand[i].id], { env: envFuente });
    soltarTurno();
    if (r.code !== 0 && !detenido) log('AVISO falló el clip ' + cand[i].id + ': ' + r.stderr.trim().split('\n').pop());
  }
  return aviso;
}

try {
  est({ estado: 'trabajando', fase: 'empezando', texto: 'Empezando…', error: null, inicio: cur.inicio || Date.now(), fin: null });
  // si el video ya está cortado en trozos (reanudar, «Buscar más»…) NO se vuelve a bajar: el original se borró a propósito
  const yaTroceado = () => { const d = path.join(R, '1_GRABACIONES', 'trozos'), p = rj(path.join(R, '1_GRABACIONES', 'trozos.json'), []) || []; return p.length > 0 && p.every((t) => fs.existsSync(path.join(d, t.archivo))); };
  if (!yaTroceado()) {
    const video = await conseguirVideo();
    if (video && !detenido) await trocear(video);
  }
  if (!detenido) await analizar();
  const aviso = detenido ? '' : await clips();
  if (!detenido) {
    const n = fs.readdirSync(path.join(R, '4_LISTOS')).filter((x) => /\.mp4$/.test(x)).length;
    est({ estado: 'listo', fase: 'listo', texto: `Listo: ${n} clips${aviso || ''}`, pct: 100, fin: Date.now() });
    log('LISTO', n, 'clips');
  }
} catch (e) {
  soltarTurno();
  est({ estado: 'error', fase: 'error', texto: 'Falló: ' + e.message, error: e.message, fin: Date.now() });
  console.error('ERROR ' + e.message); process.exit(1);
}
