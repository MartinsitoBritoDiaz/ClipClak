// panel/server.mjs — panel «Reality Clips» (La Casa de Alofoke 3). Solo en este PC. Sin dependencias: Node + ffmpeg + los scripts de la carpeta.
// Es una COPIA adaptada del panel MK Clips de GTA (mismo look, mismas piezas: tareas en segundo plano, centro de avisos, servidor de archivos).
// Uso: node server.mjs [--port 4181]   → http://localhost:4181   (atajo: ABRIR_PANEL.bat)
// Variables: GTA_DIR (esta carpeta), GTA_TOOLS (herramientas reutilizadas), PANEL_PORT.
// NUNCA publica nada: solo prepara los clips y los textos; el usuario sube.
import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import https from 'node:https';
import { asegurarCert } from '../scripts/https-cert.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIRS, ROOT, CFG_FILE, cargarEnv, FFMPEG, FFPROBE, PY, rj, wj, libreGB, abrirEnSistema } from '../scripts/common.mjs';
import { armarPublicacion, hojaMarkdown } from '../scripts/publicar.mjs';
import { memesLeer, IDX_MEMES } from '../scripts/memes.mjs';
import { crearTrivia, IDEAS, captionDe } from '../scripts/trivia.mjs';
import { memeConTexto, ESTILOS as ESTILOS_MEME } from '../scripts/meme-texto.mjs';
import { limpiarClips, limitarClips } from '../scripts/retencion.mjs';
import { construirRendimiento } from '../scripts/ig-rendimiento.mjs';
import { descargarTodo as igDescargar } from '../scripts/ig-estadisticas.mjs';
import { estadoToken, extenderToken } from '../scripts/meta-token.mjs';
import { listarFuentes, crearFuente, revisarEnlace, accionFuente, lanzarTrabajador, rutaFuente, leerFuente, idValido, vivo as pidVivo, DIR_FUENTES } from '../scripts/fuentes.mjs';
import { editarVideo } from '../scripts/video-editar.mjs';
import { valorClip, fijarMiniatura, pendientes as valorPendientes } from '../scripts/clip-valor.mjs';
import { tic as publicadorTic, aprobar as pubAprobar, quitar as pubQuitar, colaLeer as pubCola, configMeta, probar as pubProbar, publicarAhora as pubAhora, aprobarImagen as pubAprobarImg, aprobarCarrusel as pubAprobarCar, programa as pubPrograma, mover as pubMover, rutaImagen, rutaClip, PUB_TMP } from '../scripts/publicar-meta.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SCRIPTS = path.join(here, '..', 'scripts');
const NODE = process.execPath;
const pi = process.argv.indexOf('--port');
const PORT = pi > 0 ? +process.argv[pi + 1] : +(process.env.PANEL_PORT || 4181);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.ts': 'video/mp2t', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.ass': 'text/plain', '.md': 'text/plain; charset=utf-8', '.srt': 'application/x-subrip; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((resolve) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } }); });
const dentro = (p) => { const a = path.resolve(p).toLowerCase(), r = path.resolve(ROOT).toLowerCase(); return a === r || a.startsWith(r + path.sep); };

// ---------- ajustes ----------
const CFG_DEF = {
  nombre: 'Casa Clips', tema: 'neon',
  cuentas: { tiktok: '', instagram: '', facebook: '' },
  directo: { link: 'https://www.youtube.com/watch?v=Dxi1CRQMQZo', inicio: '2026-11-23T21:00:00-04:00', titulo: 'LA CASA DE ALOFOKE 3 (GRAN PREMIER DIA 1)' },
  permiso: 'pendiente', // pendiente | si | no  (¿tienes permiso o alianza con Alofoke?)
  clipsPorDia: 0, duracionClip: 45,
  enmascarar: true,
  grabacion: { calidad: '360p', ventanaHoras: 48, discoMinimoGB: 15 },
  retencionMemesHoras: 2, // las fotos (memes y versiones con texto) se borran solas a esta hora de generadas (0 = nunca); las que están en la cola se quedan
  retencionClipsHoras: 2, // los clips terminados se borran solos a esta hora de generados (0 = nunca); 📌 Fijar los conserva
};
const cfgLeer = () => { const c = rj(CFG_FILE, {}) || {}; return { ...CFG_DEF, ...c, cuentas: { ...CFG_DEF.cuentas, ...(c.cuentas || {}) }, directo: { ...CFG_DEF.directo, ...(c.directo || {}) }, grabacion: { ...CFG_DEF.grabacion, ...(c.grabacion || {}) } }; };
const logoArchivo = () => ['logo.png', 'logo.webp', 'logo.jpg', 'logo.jpeg', 'logo.svg'].map((f) => path.join(ROOT, f)).find((f) => fs.existsSync(f)) || null;

// ---------- trabajos en segundo plano (igual que el panel de GTA) ----------
const jobs = new Map();
let jobN = 0;
let EDITANDO = false;
function lanzar(tipo, cmd, args, opts = {}) {
  const id = 'j' + ++jobN;
  const job = { id, tipo, estado: 'corriendo', log: [], inicio: Date.now(), fin: null, resultado: null, extra: opts.extra || {}, titulo: opts.titulo || '', estimado: opts.estimado || 0, destino: opts.destino || '' };
  jobs.set(id, job);
  const pr = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ? { ...process.env, ...opts.env } : process.env, windowsHide: true });
  let buf = '';
  const feed = (d) => { buf += d.toString('utf8'); let i; while ((i = buf.search(/[\r\n]/)) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l) continue; job.log.push(l); if (job.log.length > 300) job.log.shift(); const m = /^(?:CLIP_LISTO|ANALISIS_LISTO)\s+(.+)$/.exec(l); if (m) job.resultado = m[1].trim(); } };
  pr.stdout.on('data', feed); pr.stderr.on('data', feed);
  pr.on('error', (e) => { job.estado = 'error'; job.log.push(String(e)); job.fin = Date.now(); });
  pr.on('close', (code) => { job.estado = code === 0 ? 'listo' : 'error'; job.fin = Date.now(); if (opts.onClose) opts.onClose(job, code); });
  return job;
}
function mensajeError(j) {
  const l = j.log.filter((x) => x && !/^PASO /.test(x));
  const clave = l.filter((x) => /ERROR|No pude|no pudo|falló|Falta|no existe/i.test(x));
  return (clave.length ? clave : l).slice(-3).join(' · ').slice(0, 520);
}
const jobPub = (j) => ({ id: j.id, tipo: j.tipo, estado: j.estado, log: j.log.slice(-12), resultado: j.resultado, segundos: Math.round(((j.fin || Date.now()) - j.inicio) / 1000), extra: j.extra, titulo: j.titulo, estimado: j.estimado, destino: j.destino, inicio: j.inicio, fin: j.fin, mensaje: j.estado === 'error' ? mensajeError(j) || 'El trabajo se detuvo sin dar un mensaje.' : '' });

// ---------- grabación (la escribe el grabador; el panel solo lee) ----------
const ESTADO = path.join(DIRS.grab, 'estado.json');
function listarTrozos() {
  const dir = DIRS.grab; if (!fs.existsSync(dir)) return [];
  const idx = rj(path.join(dir, 'trozos.json'), []) || [];
  const conocidos = new Map(idx.map((t) => [t.archivo, t]));
  const out = [];
  const tdir = path.join(dir, 'trozos');
  if (fs.existsSync(tdir)) for (const n of fs.readdirSync(tdir)) {
    if (!/\.(mp4|ts|mkv|m4a|aac)$/i.test(n)) continue;
    const f = path.join(tdir, n), st = fs.statSync(f), k = conocidos.get(n) || {};
    out.push({ archivo: n, ruta: f, mb: +(st.size / 1048576).toFixed(1), modificado: st.mtimeMs, inicio: k.inicio || null, segundos: k.segundos || 0, analizado: !!k.analizado });
  }
  return out.sort((a, b) => a.archivo.localeCompare(b.archivo));
}
// ¿el grabador está «vivo» pero ya no avanza? (pasó hoy: lista de YouTube vieja → 2 h sin trozos nuevos)
let PROGRESO = { firma: '', desde: Date.now() };
function minutosSinAvanzar(e) {
  const firma = e ? [e.trozoActual, e.segsEnTrozo, e.ultimoSeq].join('|') : '';
  if (firma !== PROGRESO.firma) PROGRESO = { firma, desde: Date.now() };
  return Math.round((Date.now() - PROGRESO.desde) / 60000);
}
function estadoGrabacion() {
  const e = rj(ESTADO, null);
  const trozos = listarTrozos();
  const vivo = !!(e && e.estado === 'grabando' && Date.now() - (e.actualizado || 0) < 180000);
  const mb = trozos.reduce((s, t) => s + t.mb, 0);
  const cfg = cfgLeer();
  const libre = libreGB(DIRS.grab);
  const alertas = [];
  if (e && e.estado === 'grabando' && !vivo) alertas.push('El grabador no da señales hace más de 3 minutos. Revisa que la ventana del grabador siga abierta.');
  if (libre != null && libre < cfg.grabacion.discoMinimoGB) alertas.push(`Queda poco espacio en el disco (${libre} GB). El grabador se pausa solo cuando queden menos de ${cfg.grabacion.discoMinimoGB} GB.`);
  const atascado = e && e.estado === 'grabando' && vivo ? minutosSinAvanzar(e) : 0;
  if (atascado >= 15) alertas.push(`El grabador no avanza hace ${atascado} min (puede estar atascado). Toca «Reiniciar grabador».`);
  if (e && e.alerta) alertas.push(String(e.alerta));
  const pz = rj(path.join(DIRS.grab, 'pausa.json'), {}) || {};
  return { atascado: atascado >= 15 ? atascado : 0, pausa: pz.todo ? 'todo' : pz.clips ? 'clips' : null, estado: e ? (e.estado === 'grabando' && !vivo ? 'sin_señal' : e.estado) : 'sin_grabar', desde: e && e.desde, actualizado: e && e.actualizado, calidad: e && e.calidad, hq: e && e.hq, retrasoSeg: e && e.retrasoSeg, trozoActual: e && e.trozoActual, ultimoTrozo: trozos.length ? trozos[trozos.length - 1].archivo : null, trozos: trozos.length, mbTotal: Math.round(mb), horas: Math.round(trozos.reduce((s, t) => s + (t.segundos || 0), 0) / 360) / 10, libreGB: libre, alertas, directo: cfg.directo, ultimos: trozos.slice(-8).reverse() };
}

// ---------- momentos ----------
const MOM = path.join(DIRS.momentos, 'momentos.json');
const momentosLeer = () => { const m = rj(MOM, []); return Array.isArray(m) ? m : (m && m.momentos) || []; };
const momentosGuardar = (arr) => wj(MOM, arr);
function momentoPub(m) {
  const cuadros = (m.cuadros || []).map((c) => path.join(DIRS.momentos, c)).filter((f) => fs.existsSync(f));
  const trozo = m.trozo ? path.join(DIRS.grab, 'trozos', m.trozo) : null;
  return { ...m, cuadrosRuta: cuadros, trozoRuta: trozo && fs.existsSync(trozo) ? trozo : null };
}

// ---------- clips listos ----------
// clips de las FUENTES adicionales (fuentes/<id>/4_LISTOS): mismos datos que los del principal + a qué fuente pertenecen
function listarClipsFuentes() {
  const out = [], cfg = cfgLeer();
  if (!fs.existsSync(DIR_FUENTES)) return out;
  for (const fid of fs.readdirSync(DIR_FUENTES)) {
    if (!idValido(fid)) continue;
    const F = leerFuente(fid); if (!F) continue;
    const dl = path.join(rutaFuente(fid), '4_LISTOS'); if (!fs.existsSync(dl)) continue;
    for (const n of fs.readdirSync(dl)) {
      if (!/\.json$/i.test(n)) continue;
      const c = rj(path.join(dl, n)); if (!c || !c.id) continue;
      const mp4 = path.join(dl, c.id + '.mp4'), st = fs.existsSync(mp4) ? fs.statSync(mp4) : null;
      const sx = (e) => { const f = path.join(dl, c.id + e); return fs.existsSync(f) ? f : null; };
      const pb = armarPublicacion({ ...c, archivo: mp4 }, cfg);
      out.push({ id: c.id, momento: c.momento, titulo: c.titulo, intro: c.intro, tipo: c.tipo, hora: c.hora, ts: c.ts, duracion: c.duracion, salida: c.salida, origen: c.origen, overlay: c.overlay, layout: c.layout, cortes: c.cortes, creado: c.creado, archivo: st ? mp4 : null, mb: st ? +(st.size / 1048576).toFixed(1) : 0, cuadro: sx('_cuadro.jpg'), srt: sx('.es_LA.srt'), txt: sx('_transcripcion.txt'), subido: c.subido || {}, texto: (c.texto || '').slice(0, 220), modificado: st ? st.mtimeMs : fs.statSync(path.join(dl, n)).mtimeMs, fijado: !!c.fijado, valor: c.valor || null, miniaturaT: c.miniaturaT, miniaturaElegida: !!c.miniaturaElegida, pub: null, enlaces: c.enlaces || {}, textos: { instagram: c.textoIg || pb.redes.instagram.completo, facebook: pb.redes.facebook.completo, tiktok: pb.redes.tiktok.completo }, fuente: { id: fid, nombre: F.nombre, tipo: F.tipo, perfil: F.perfil } });
    }
  }
  return out;
}
function jsonClipFuentes(idC) { // ruta del .json de un clip que vive en una fuente (o null)
  if (!fs.existsSync(DIR_FUENTES)) return null;
  for (const fid of fs.readdirSync(DIR_FUENTES)) { if (!idValido(fid)) continue; const f = path.join(rutaFuente(fid), '4_LISTOS', idC + '.json'); if (fs.existsSync(f)) return f; }
  return null;
}
function listarClips() {
  if (!fs.existsSync(DIRS.listos)) return [];
  const cfg = cfgLeer(), out = [];
  for (const n of fs.readdirSync(DIRS.listos)) {
    if (!/\.json$/i.test(n)) continue;
    const c = rj(path.join(DIRS.listos, n)); if (!c || !c.id) continue;
    const mp4 = path.join(DIRS.listos, c.id + '.mp4');
    const portada = path.join(DIRS.listos, c.id + '_portada.jpg');
    const st = fs.existsSync(mp4) ? fs.statSync(mp4) : null;
    out.push({ ...c, archivo: st ? mp4 : null, mb: st ? +(st.size / 1048576).toFixed(1) : 0, portada: fs.existsSync(portada) ? portada : null, publicacion: armarPublicacion({ ...c, archivo: mp4 }, cfg), modificado: st ? st.mtimeMs : fs.statSync(path.join(DIRS.listos, n)).mtimeMs });
  }
  return out.sort((a, b) => b.modificado - a.modificado);
}

// ---------- participantes ----------
const GENTE = path.join(DIRS.gente, 'participantes.json');
const FOTOS = path.join(DIRS.gente, 'fotos');
const EXT_IMG = /\.(png|webp|jpe?g)$/i;
function gentePub() {
  const lista = rj(GENTE, []) || [];
  const clips = listarClips();
  return lista.map((p) => ({ ...p, fotoRuta: p.foto && fs.existsSync(path.join(FOTOS, p.foto)) ? path.join(FOTOS, p.foto) : null, clips: clips.filter((c) => (c.quien || []).includes(p.nombre)).length }));
}
async function guardarSubida(req, dir, nombreCrudo, extRe, max, errTipo) {
  const nombre = path.basename(String(nombreCrudo || '')).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim();
  if (!nombre || !extRe.test(nombre)) { req.resume(); return { error: errTipo }; }
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(nombre), base = nombre.slice(0, -ext.length);
  let destino = path.join(dir, nombre), k = 1;
  while (fs.existsSync(destino)) destino = path.join(dir, `${base} (${++k})${ext}`);
  const r = await new Promise((resolve) => {
    const ws = fs.createWriteStream(destino);
    let n = 0, listo = false;
    const fin = (o) => { if (listo) return; listo = true; resolve(o); };
    req.on('data', (d) => { n += d.length; if (n > max) { req.unpipe(ws); ws.destroy(); fin({ error: `Archivo demasiado grande (máximo ${Math.round(max / 1048576)} MB).` }); } });
    req.on('aborted', () => { ws.destroy(); fin({ error: 'Se cortó la carga.' }); });
    req.on('error', () => { ws.destroy(); fin({ error: 'Se cortó la carga.' }); });
    ws.on('error', (e) => fin({ error: 'No pude guardar el archivo: ' + e.message }));
    ws.on('finish', () => fin({ n }));
    req.pipe(ws);
  });
  if (r.error || !r.n) { fs.rmSync(destino, { force: true }); return { error: r.error || 'El archivo llegó vacío.' }; }
  return { ok: true, nombre: path.basename(destino), mb: +(r.n / 1048576).toFixed(1) };
}

// ---------- API ----------
const HASH_MEME = '#lacasadealofoke #lacasadealofoke3 #alofoke #memesdominicanos #republicadominicana';
function descripcionMeme({ nombre, texto, escena, participantes } = {}) {
  if (escena && !texto) { const p = (participantes || []).slice(0, 3); return (p.length ? p.join(', ') + ' 👀' : 'La casa 👀') + '\n\n' + HASH_MEME; }
  const t = String(texto || '').replace(/\s*\|\s*/g, ' ').trim().slice(0, 150); return (t || (nombre ? nombre + ' 😂' : '😂')) + '\n\n' + HASH_MEME; }
async function api(req, res, u) {
  const ruta = u.pathname, q = u.searchParams;
  if (req.method === 'GET' && ruta === '/api/config') return json(res, 200, { ...cfgLeer(), logo: !!logoArchivo(), carpeta: ROOT });
  if (req.method === 'POST' && ruta === '/api/config') {
    const b = await body(req); const c = cfgLeer();
    if (typeof b.nombre === 'string' && b.nombre.trim()) c.nombre = b.nombre.trim().slice(0, 40);
    if (['cristal', 'granate', 'neon'].includes(b.tema)) c.tema = b.tema;
    if (b.cuentas && typeof b.cuentas === 'object') for (const k of ['tiktok', 'instagram', 'facebook']) if (typeof b.cuentas[k] === 'string') { const v = b.cuentas[k].trim(); c.cuentas[k] = !v ? '' : /^@?[\w.]{1,40}$/.test(v) ? (v.startsWith('@') ? v : '@' + v) : c.cuentas[k]; }
    if (['pendiente', 'si', 'no'].includes(b.permiso)) c.permiso = b.permiso;
    if (typeof b.enmascarar === 'boolean') c.enmascarar = b.enmascarar;
    if (+b.clipsPorDia >= 0 && b.clipsPorDia !== undefined && b.clipsPorDia !== '') c.clipsPorDia = Math.min(50, Math.round(+b.clipsPorDia));
    if (+b.duracionClip >= 10 && +b.duracionClip <= 180) c.duracionClip = Math.round(+b.duracionClip);
    if (b.directo && typeof b.directo === 'object') { if (typeof b.directo.link === 'string' && /^https?:\/\//.test(b.directo.link)) c.directo.link = b.directo.link.trim(); if (typeof b.directo.inicio === 'string' && !isNaN(Date.parse(b.directo.inicio))) c.directo.inicio = b.directo.inicio; }
    if (b.grabacion && typeof b.grabacion === 'object') { const g = b.grabacion; if (['240p', '360p', '480p', '720p', 'audio'].includes(g.calidad)) c.grabacion.calidad = g.calidad; if (+g.ventanaHoras >= 6 && +g.ventanaHoras <= 720) c.grabacion.ventanaHoras = Math.round(+g.ventanaHoras); if (+g.discoMinimoGB >= 5 && +g.discoMinimoGB <= 200) c.grabacion.discoMinimoGB = Math.round(+g.discoMinimoGB); }
    wj(CFG_FILE, c);
    return json(res, 200, { ...c, logo: !!logoArchivo(), carpeta: ROOT });
  }
  if (req.method === 'GET' && ruta === '/api/resumen') {
    const mom = momentosLeer(), clips = listarClips();
    return json(res, 200, { grabacion: estadoGrabacion(), momentos: { total: mom.length, nuevos: mom.filter((m) => !m.estado || m.estado === 'nuevo').length, aprobados: mom.filter((m) => m.estado === 'aprobado').length }, clips: clips.length, gente: gentePub().length, carpeta: ROOT });
  }
  if (req.method === 'GET' && ruta === '/api/grabacion') return json(res, 200, estadoGrabacion());
  // ---------- FUENTES adicionales (otros directos o videos de donde sacar cortes) ----------
  if (req.method === 'GET' && ruta === '/api/fuentes') {
    const g = estadoGrabacion();
    return json(res, 200, { principal: { nombre: 'La Casa de Alofoke 3', tipo: 'live', estado: g.estado, pausa: g.pausa, clips: listarClips().length }, fuentes: listarFuentes(), libreGB: libreGB(ROOT) });
  }
  if (req.method === 'POST' && ruta === '/api/fuentes/revisar') {
    const b = await body(req);
    try { return json(res, 200, await revisarEnlace(b.url)); } catch (e) { return json(res, 200, { error: e.message }); }
  }
  if (req.method === 'POST' && ruta === '/api/fuentes/agregar') {
    const b = await body(req);
    try {
      const F = crearFuente(b);
      if (F.tipo !== 'archivo') lanzarTrabajador(F.id); // el archivo espera a que termine de subirse
      return json(res, 200, { ok: true, fuente: F });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && ruta === '/api/fuentes/subir') {
    // sube un video desde el teléfono/iPad/Mac a la fuente (tipo «archivo»); al terminar arranca el trabajo
    const fid = String(q.get('id') || ''), F = leerFuente(fid);
    if (!F || F.tipo !== 'archivo') { req.resume(); return json(res, 404, { error: 'No encuentro esa fuente.' }); }
    const tam = +req.headers['content-length'] || 0, libre = libreGB(ROOT);
    if (libre != null && tam && tam / 1073741824 > libre - 8) { req.resume(); return json(res, 400, { error: `No hay espacio: el video pesa ${(tam / 1073741824).toFixed(1)} GB y quedan ${libre} GB libres.` }); }
    const r = await guardarSubida(req, path.join(rutaFuente(fid), 'entrada'), q.get('nombre') || 'video.mp4', /\.(mp4|mov|mkv|webm|m4v|avi|ts)$/i, 30 * 1073741824, 'Usa un video (mp4, mov, mkv, webm).');
    if (!r.ok) return json(res, 400, r);
    lanzarTrabajador(fid);
    return json(res, 200, { ok: true, ...r });
  }
  if (req.method === 'POST' && ruta === '/api/fuentes/accion') {
    const b = await body(req);
    const r = accionFuente(String(b.id || ''), String(b.accion || ''));
    return json(res, r.error ? 400 : 200, r);
  }
  if (req.method === 'GET' && ruta === '/api/rendimiento') {
    // tab «Rendimiento»: qué clips funcionan en Instagram (solo lectura de estadísticas)
    const d = construirRendimiento();
    return json(res, 200, { ...d, conectado: !!(IG.token()), actualizando: IG.actualizando, errorIg: IG.error, token: IG.estadoTok });
  }
  if (req.method === 'POST' && ruta === '/api/rendimiento/actualizar') {
    if (!IG.token()) return json(res, 200, { error: 'Instagram no está conectado (falta META_IG_TOKEN en .env)' });
    IG.actualizar();
    return json(res, 200, { msg: 'Actualizando estadísticas de Instagram…' });
  }
  if (req.method === 'GET' && ruta === '/api/memes') {
    // tab «Memes»: imágenes sin texto con expresiones de los participantes + el logo
    const lista = memesLeer().map((m) => ({ ...m, ruta: path.join(DIRS.memes, m.archivo) })).filter((m) => fs.existsSync(m.ruta))
      .sort((a, b) => String(b.creado).localeCompare(String(a.creado)) || b.score - a.score);
    const prog = rj(path.join(DIRS.memes, '_trabajo', 'progreso.json'), null);
    const vivo = prog && prog.estado === 'trabajando' && (() => { try { process.kill(prog.pid, 0); return true; } catch { return false; } })();
    const pcola = pubCola(), pprog = pubPrograma(pcola, configMeta());
    const pubDe = (arch) => { const it = pcola.find((x) => x.clip === 'img:' + arch); return it ? { estado: it.estado, programado: (pprog[it.clip] || {}).programado, bloqueado: (pprog[it.clip] || {}).bloqueado, paso: it.paso, error: it.error, enlace: (it.resultados && it.resultados.instagram && it.resultados.instagram.permalink) || '' } : null; };
    const conTexto = []; const dirT = path.join(DIRS.memes, 'con_texto');
    if (fs.existsSync(dirT)) for (const n of fs.readdirSync(dirT).filter((x) => /\.jpe?g$/i.test(x))) { const st = fs.statSync(path.join(dirT, n)); const sc = rj(path.join(dirT, n.replace(/\.jpe?g$/i, '.json')), {}) || {}; conTexto.push({ archivo: 'con_texto/' + n, ruta: path.join(dirT, n), creado: st.mtimeMs, texto: sc.texto || '', estilo: sc.estilo || '', descripcion: sc.caption || descripcionMeme({ texto: sc.texto }), pub: pubDe('con_texto/' + n) }); }
    conTexto.sort((a, b) => b.creado - a.creado);
    return json(res, 200, { memes: lista.map((m) => ({ ...m, descripcion: descripcionMeme({ nombre: m.nombre, escena: m.tipo === 'escena', participantes: m.participantes }), pub: pubDe(m.archivo) })), conTexto: conTexto.slice(0, 30), imagenesListas: configMeta().imagenesListas, imgCadaMin: configMeta().imgCadaMin, generando: vivo ? prog : null, ultimo: prog && !vivo ? prog : null });
  }
  if (req.method === 'GET' && ruta === '/api/trivia/ideas') return json(res, 200, { ideas: IDEAS });
  if (req.method === 'POST' && ruta === '/api/trivia') {
    // trivia/interacción con fotos de los participantes + logo → 7_MEMES/con_texto/ (lista para cola, hora fija o carrusel)
    // {idea:'id'} usa una idea de la lista; {pregunta, grupo, modo} la arma a mano; {tanda:N} hace N ideas distintas
    const b = await body(req);
    const hacer = (o) => { const grupo = ['todos', 'mujeres', 'hombres'].includes(o.grupo) ? o.grupo : 'todos'; const modo = o.modo === 'duelo' ? 'duelo' : 'grid';
      const salida = path.join(DIRS.memes, 'con_texto', 'trivia_' + (o.id || grupo) + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 4) + '.jpg');
      crearTrivia({ pregunta: o.pregunta, grupo, modo, caption: o.caption || captionDe(String(o.pregunta || '').trim(), o.cierre), salida }); return 'con_texto/' + path.basename(salida); };
    try {
      if (+b.tanda > 0) { const n = Math.min(8, +b.tanda), mezcla = [...IDEAS].sort(() => Math.random() - 0.5).slice(0, n); return json(res, 200, { ok: true, hechas: mezcla.map(hacer).length }); }
      if (b.idea) { const i = IDEAS.find((x) => x.id === b.idea); if (!i) return json(res, 404, { error: 'No encuentro esa idea.' }); return json(res, 200, { ok: true, rel: hacer(i) }); }
      return json(res, 200, { ok: true, rel: hacer(b) });
    } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && ruta === '/api/memes/texto') {
    // pone texto a un meme (franja blanca / letras con borde / captura de tuit) → 7_MEMES/con_texto/
    const b = await body(req); const arch = path.basename(String(b.archivo || ''));
    const m = memesLeer().find((x) => x.archivo === arch);
    if (!m) return json(res, 404, { error: 'No encuentro ese meme.' });
    const estilo = ESTILOS_MEME.some((e) => e.id === b.estilo) ? b.estilo : 'banda';
    const salida = path.join(DIRS.memes, 'con_texto', path.basename(arch, '.jpg') + '_' + estilo + '_' + Date.now().toString(36) + '.jpg');
    try { memeConTexto({ meme: path.join(DIRS.memes, arch), texto: b.texto, estilo, salida }); wj(salida.replace(/\.jpg$/, '.json'), { texto: String(b.texto).trim().slice(0, 400), estilo, base: arch }); return json(res, 200, { ok: true, ruta: salida, archivo: path.basename(salida), rel: 'con_texto/' + path.basename(salida), descripcion: descripcionMeme({ texto: b.texto }) }); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && ruta === '/api/memes/generar') {
    const prog = rj(path.join(DIRS.memes, '_trabajo', 'progreso.json'), null);
    if (prog && prog.estado === 'trabajando') { try { process.kill(prog.pid, 0); return json(res, 200, { ok: true, msg: 'Ya se están generando memes.' }); } catch { } }
    const b = await body(req);
    fs.mkdirSync(path.join(ROOT, '_notas'), { recursive: true });
    const lf = fs.openSync(path.join(ROOT, '_notas', 'memes.log'), 'a');
    spawn(NODE, [path.join(SCRIPTS, 'memes.mjs'), '--recientes', String(Math.max(1, Math.min(15, +b.cantidad || 6)))], { env: { ...process.env, GTA_DIR: ROOT }, detached: true, stdio: ['ignore', lf, lf], windowsHide: true }).unref();
    return json(res, 200, { ok: true, msg: 'Buscando expresiones en los momentos más recientes (1–3 min).' });
  }
  if (req.method === 'POST' && ruta === '/api/memes/accion') {
    const b = await body(req); const idx = memesLeer(); const m = idx.find((x) => x.archivo === path.basename(String(b.archivo || '')));
    if (!m) return json(res, 404, { error: 'No encuentro ese meme.' });
    if (b.accion === 'borrar') { fs.rmSync(path.join(DIRS.memes, m.archivo), { force: true }); wj(IDX_MEMES, idx.filter((x) => x !== m)); return json(res, 200, { ok: true }); }
    if (b.accion === 'usado') { m.usado = !m.usado; wj(IDX_MEMES, idx); return json(res, 200, { ok: true, usado: m.usado }); }
    return json(res, 400, { error: 'acción desconocida' });
  }
  if (req.method === 'POST' && ruta === '/api/publicacion') {
    // aprobar / quitar un clip de la cola de publicación (el panel solo publica lo aprobado, y solo si .env lo permite)
    const b = await body(req); const id = String(b.id || '').replace(/[^\w-]/g, '');
    if (!id || !fs.existsSync(rutaClip(id).json)) return json(res, 404, { error: 'No encuentro ese clip.' });
    if (b.accion === 'aprobar') { const redes = Array.isArray(b.redes) && b.redes.length ? b.redes.filter((x) => ['instagram', 'facebook'].includes(x)) : ['instagram', 'facebook']; return json(res, 200, { ok: true, item: pubAprobar(id, redes) }); }
    if (b.accion === 'publicar') { const r = pubAhora(id, { texto: typeof b.texto === 'string' ? b.texto.trim() : '' }); return json(res, r.ok ? 200 : 409, r); }
    if (b.accion === 'quitar') { pubQuitar(id); return json(res, 200, { ok: true }); }
    return json(res, 400, { error: 'acción desconocida' });
  }
  if (req.method === 'POST' && ruta === '/api/clip/editar') {
    // versión nueva del clip con texto encima y/o recortada (no toca el original)
    const b = await body(req); const id = String(b.id || '').replace(/[^\w-]/g, ''); const rc = rutaClip(id);
    if (!id || !fs.existsSync(rc.json)) return json(res, 404, { error: 'No encuentro ese clip.' });
    if (EDITANDO) return json(res, 409, { error: 'Ya estoy editando otro video; espera a que termine.' });
    EDITANDO = true;
    try { const r = await editarVideo({ dir: rc.dir, id, texto: b.texto, estilo: b.estilo, pos: b.pos, ini: b.ini, fin: b.fin, formato: b.formato, ajuste: b.ajuste }); return json(res, 200, { ok: true, ...r }); }
    catch (e) { return json(res, 400, { error: e.message }); }
    finally { EDITANDO = false; }
  }
  if (req.method === 'POST' && ruta === '/api/clip/miniatura') {
    // el usuario (o el panel) elige qué cuadro es la miniatura; se usa también como portada al publicar en Instagram
    const b = await body(req); const id = String(b.id || '').replace(/[^\w-]/g, ''); const rc = rutaClip(id);
    if (!id || !fs.existsSync(rc.json)) return json(res, 404, { error: 'No encuentro ese clip.' });
    try { const t = fijarMiniatura(id, +b.t, rc.dir, true); return json(res, 200, { ok: true, t }); } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && ruta === '/api/clip/valor') {
    const b = await body(req); const id = String(b.id || '').replace(/[^\w-]/g, ''); const rc = rutaClip(id);
    if (!id || !fs.existsSync(rc.json)) return json(res, 404, { error: 'No encuentro ese clip.' });
    try { return json(res, 200, { ok: true, valor: valorClip(id, rc.dir, { forzar: true }) }); } catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'POST' && ruta === '/api/clip/texto') {
    // guarda la descripción de Instagram editada a mano (vacío = volver a la automática)
    const b = await body(req); const id = String(b.id || '').replace(/[^\w-]/g, ''); const f = rutaClip(id).json;
    if (!id || !fs.existsSync(f)) return json(res, 404, { error: 'No encuentro ese clip.' });
    const c = rj(f, {}) || {}; const t = String(b.texto || '').trim().slice(0, 2200);
    if (t) c.textoIg = t; else delete c.textoIg;
    wj(f, c); return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && ruta === '/api/imagen') {
    // imágenes (memes) a Instagram: «aprobar» = a la cola (1 cada imgCadaMin min), «publicar» = ahora, «quitar», «borrar» (solo las de con_texto)
    const b = await body(req); const arch = String(b.archivo || '');
    if (!rutaImagen(arch)) return json(res, 404, { error: 'No encuentro esa imagen (tiene que ser .jpg).' });
    const texto = typeof b.texto === 'string' ? b.texto.trim() : '';
    if (b.accion === 'aprobar') { if (!configMeta().configurado) return json(res, 409, { error: 'Instagram no está conectado.' }); return json(res, 200, { ok: true, item: pubAprobarImg(arch, texto, +b.hora > Date.now() ? +b.hora : 0) }); }
    if (b.accion === 'publicar') { const r = pubAhora('img:' + arch, { texto, imagen: arch }); return json(res, r.ok ? 200 : 409, r); }
    if (b.accion === 'quitar') { pubQuitar('img:' + arch); return json(res, 200, { ok: true }); }
    if (b.accion === 'borrar' && arch.startsWith('con_texto/')) { if (pubCola().some((x) => x.clip === 'img:' + arch && x.estado !== 'publicado')) return json(res, 409, { error: 'Está en la cola: quítalo primero.' }); const f = rutaImagen(arch); fs.rmSync(f, { force: true }); fs.rmSync(f.replace(/\.jpe?g$/i, '.json'), { force: true }); return json(res, 200, { ok: true }); }
    return json(res, 400, { error: 'acción desconocida' });
  }
  if (req.method === 'POST' && ruta === '/api/carrusel') {
    // varias fotos en una sola publicación (recap): «aprobar» = a la cola de imágenes, «publicar» = ahora, «quitar» (por id)
    const b = await body(req);
    if (b.accion === 'quitar') { const id = String(b.id || ''); if (!id.startsWith('car:')) return json(res, 400, { error: 'id inválido' }); pubQuitar(id); return json(res, 200, { ok: true }); }
    const archivos = Array.isArray(b.archivos) ? b.archivos.map(String) : [];
    if (archivos.length < 2 || archivos.length > 10 || archivos.some((x) => !rutaImagen(x))) return json(res, 400, { error: 'Un carrusel necesita de 2 a 10 fotos que existan.' });
    const texto = typeof b.texto === 'string' ? b.texto.trim() : '';
    if (b.accion === 'aprobar') { if (!configMeta().configurado) return json(res, 409, { error: 'Instagram no está conectado.' }); return json(res, 200, { ok: true, item: pubAprobarCar(archivos, texto) }); }
    if (b.accion === 'publicar') { const r = pubAhora('car:' + Date.now().toString(36), { texto, archivos }); return json(res, r.ok ? 200 : 409, r); }
    return json(res, 400, { error: 'acción desconocida' });
  }
  if (req.method === 'POST' && ruta === '/api/cola/mover') {
    const b = await body(req); const r = pubMover(String(b.id || ''), b.dir === 'arriba' ? 'arriba' : 'abajo');
    return json(res, r.ok ? 200 : 409, r);
  }
  if (req.method === 'GET' && ruta === '/api/timeline') {
    // pestaña «Cola»: lo que está por salir (en orden de hora), lo que se está publicando y lo último que salió
    const cola = pubCola(), cfg = configMeta(), prog = pubPrograma(cola, cfg), ahora = Date.now();
    const info = (it) => {
      if (it.carrusel) return { titulo: (it.texto || '').split('\n')[0].slice(0, 90) || `Carrusel de ${(it.archivos || []).length} fotos`, thumb: rutaImagen((it.archivos || [])[0]), n: (it.archivos || []).length };
      if (it.tipo === 'imagen') { const f = rutaImagen(it.archivo); const sc = rj(String(f || '').replace(/\.jpe?g$/i, '.json'), {}) || {}; const m = memesLeer().find((x) => x.archivo === it.archivo); return { titulo: (sc.texto || it.texto || '').split('\n')[0].slice(0, 90) || (m ? m.nombre + ' · ' + m.expresion : it.archivo), thumb: f }; }
      const rc = rutaClip(it.clip); const c = rj(rc.json, {}) || {}; const cu = path.join(rc.dir, it.clip + '_cuadro.jpg');
      return { titulo: c.titulo || it.clip, thumb: fs.existsSync(cu) ? cu : null };
    };
    const lane = (it) => (it.tipo === 'imagen' ? 'imagen' : 'video');
    const fila = (it) => { const p = prog[it.clip] || {}; const lista = cola.filter((x) => lane(x) === lane(it) && x.estado === 'pendiente'); const i = lista.indexOf(it);
      return { id: it.clip, tipo: lane(it), estado: it.estado, programado: p.programado || null, bloqueado: !!p.bloqueado, sube: i > 0 && !p.bloqueado && !(prog[lista[i - 1].clip] || {}).bloqueado, baja: i >= 0 && i < lista.length - 1 && !p.bloqueado && !(prog[lista[i + 1].clip] || {}).bloqueado, paso: it.paso, error: it.error, publicadoEn: it.publicadoEn || null, enlace: (it.resultados && it.resultados.instagram && it.resultados.instagram.permalink) || '', ...info(it) }; };
    const filas = cola.map(fila);
    const pendientes = filas.filter((x) => x.estado === 'pendiente').sort((a, b) => a.programado - b.programado);
    return json(res, 200, { ahora, automatico: cfg.automatico, configurado: cfg.configurado, cadaMin: cfg.cadaMin, imgCadaMin: cfg.imgCadaMin, minBloqueo: 10, imagenesListas: cfg.imagenesListas,
      publicando: filas.filter((x) => x.estado === 'publicando'), pendientes, errores: filas.filter((x) => x.estado === 'error'), salieron: filas.filter((x) => x.estado === 'publicado').sort((a, b) => (b.publicadoEn || 0) - (a.publicadoEn || 0)).slice(0, 10) });
  }
  if (req.method === 'POST' && ruta === '/api/publicacion/probar') {
    try { return json(res, 200, { ok: true, cuentas: await pubProbar() }); } catch (e) { return json(res, 200, { ok: false, error: e.message }); }
  }
  if (req.method === 'GET' && ruta === '/api/dashboard') {
    // todo lo que muestra /dashboard: grabador, cola, lo que se está creando ahora (progreso.json) y los clips listos
    const vivos = [];
    const leerProg = (dir, sub) => { if (!fs.existsSync(dir)) return; for (const d of fs.readdirSync(dir)) { const f = path.join(dir, d, sub || '', 'progreso.json'); const p = rj(f, null); if (p) vivos.push({ ...p, carpeta: d }); } };
    leerProg(DIRS.clips); leerProg(path.join(DIRS.momentos, '_trabajo'));
    const nVivos0 = vivos.length;
    for (const F of listarFuentes()) { const R = rutaFuente(F.id); const antes = vivos.length; leerProg(path.join(R, '3_CLIPS')); leerProg(path.join(R, '2_MOMENTOS', '_trabajo')); for (let i = antes; i < vivos.length; i++) vivos[i].fuente = F.nombre; }
    const vivoPid = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
    const creando = vivos.filter((p) => p.estado === 'trabajando' && vivoPid(p.pid)).sort((a, b) => a.inicio - b.inicio);
    const recientes = vivos.filter((p) => p.estado !== 'trabajando' || !vivoPid(p.pid)).sort((a, b) => (b.fin || b.actualizado) - (a.fin || a.actualizado)).slice(0, 12)
      .map((p) => ({ ...p, estado: p.estado === 'trabajando' ? 'interrumpido' : p.estado }));
    const mom = momentosLeer();
    const clips = listarClips().map((c) => { const cuadro = path.join(DIRS.listos, c.id + '_cuadro.jpg'); const mm = mom.find((x) => x.id === c.momento) || {}; return { id: c.id, momento: c.momento, titulo: c.titulo, intro: c.intro, tipo: c.tipo, hora: c.hora, ts: c.ts, duracion: c.duracion, salida: c.salida, origen: c.origen, overlay: c.overlay, cortes: c.cortes, creado: c.creado, archivo: c.archivo, mb: c.mb, cuadro: fs.existsSync(cuadro) ? cuadro : null, srt: fs.existsSync(path.join(DIRS.listos, c.id + '.es_LA.srt')) ? path.join(DIRS.listos, c.id + '.es_LA.srt') : null, txt: fs.existsSync(path.join(DIRS.listos, c.id + '_transcripcion.txt')) ? path.join(DIRS.listos, c.id + '_transcripcion.txt') : null, subido: c.subido || {}, score: mm.score, texto: (c.texto || '').slice(0, 220), modificado: c.modificado, fijado: !!c.fijado, valor: c.valor || null, miniaturaT: c.miniaturaT, miniaturaElegida: !!c.miniaturaElegida }; });
    const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' });
    const pcfg = configMeta(); const pcola = pubCola();
    const publicacion = { ...ESTADO_PUB, configurado: pcfg.configurado, faltan: pcfg.faltan, automatico: pcfg.automatico, cadaMin: pcfg.cadaMin, redes: pcfg.redes, horario: pcfg.horario, cola: pcola };
    for (const c of clips) { const it = pcola.find((x) => x.clip === c.id); c.pub = it ? { estado: it.estado, redes: it.redes, resultados: it.resultados, paso: it.paso, error: it.error } : null; const pb = armarPublicacion({ ...(rj(path.join(DIRS.listos, c.id + '.json'), {}) || {}) }, cfgLeer()); c.textos = { instagram: (rj(path.join(DIRS.listos, c.id + '.json'), {}) || {}).textoIg || pb.redes.instagram.completo, facebook: pb.redes.facebook.completo, tiktok: pb.redes.tiktok.completo }; c.enlaces = (rj(path.join(DIRS.listos, c.id + '.json'), {}) || {}).enlaces || {}; }
    const clipsF = listarClipsFuentes(); // clips de las fuentes adicionales (aparte para no tocar la lógica del principal)
    for (const c of clipsF) { const it = pcola.find((x) => x.clip === c.id); c.pub = it ? { estado: it.estado, redes: it.redes, resultados: it.resultados, paso: it.paso, error: it.error } : null; }
    return json(res, 200, { ahora: Date.now(), grabacion: estadoGrabacion(), cola: rj(path.join(DIRS.grab, 'cola.json'), null), creando, recientes, clips: clipsF.length ? [...clips, ...clipsF].sort((a, b) => b.modificado - a.modificado) : clips, fuentesN: listarFuentes().length, retencionHoras: +(cfgLeer().retencionClipsHoras ?? 2), publicacion,
      kpis: { clips: clips.length, clipsHoy: clips.filter((c) => c.creado && new Date(c.creado).toLocaleDateString('en-CA', { timeZone: 'America/Santo_Domingo' }) === hoy).length, momentosNuevos: mom.filter((x) => !x.estado || x.estado === 'nuevo').length, momentos: mom.length, subidos: clips.filter((c) => Object.values(c.subido || {}).some(Boolean)).length } });
  }
  if (req.method === 'POST' && ruta === '/api/grabador') {
    // Empezar / parar el grabador 24/7 (proceso aparte: sigue grabando aunque se cierre el panel)
    const b = await body(req); const pidf = path.join(DIRS.grab, 'grabador.pid'); const p = rj(pidf, null);
    const vivo = (() => { if (!p || !p.pid) return false; try { process.kill(p.pid, 0); return true; } catch { return false; } })();
    if (b.accion === 'parar') { if (!vivo) return json(res, 200, { ok: true, msg: 'El grabador no estaba corriendo.' }); process.kill(p.pid, 'SIGTERM'); return json(res, 200, { ok: true, msg: 'Parando el grabador: cierra el trozo actual y se detiene.' }); }
    if (['pausar', 'pausar_clips', 'reanudar', 'reanudar_clips'].includes(b.accion)) {
      const f = path.join(DIRS.grab, 'pausa.json'); const z = { todo: false, clips: false, ...(rj(f, {}) || {}) };
      if (b.accion === 'pausar') z.todo = true;
      if (b.accion === 'pausar_clips') { z.clips = true; }
      if (b.accion === 'reanudar') { z.todo = false; z.clips = false; }
      if (b.accion === 'reanudar_clips') z.clips = false;
      fs.mkdirSync(DIRS.grab, { recursive: true }); wj(f, z);
      // si se reanuda y el grabador no está corriendo, se enciende
      if (b.accion === 'reanudar' && !vivo) b.accion = 'iniciar'; // reanudar con el grabador apagado = encenderlo
      else return json(res, 200, { ok: true, pausa: z.todo ? 'todo' : z.clips ? 'clips' : null, msg: { pausar: 'Pausado: no graba ni hace clips.', pausar_clips: 'Clips en pausa: sigue grabando el directo.', reanudar: 'Reanudado.', reanudar_clips: 'Clips reanudados.' }[b.accion] });
    }
    if (b.accion === 'reiniciar') {
      // lo apaga y lo vuelve a encender recuperando la última hora (arregla la lista vieja de YouTube)
      if (vivo) { try { process.kill(p.pid, 'SIGKILL'); } catch { } }
      fs.mkdirSync(path.join(ROOT, '_notas'), { recursive: true });
      const lf2 = fs.openSync(path.join(ROOT, '_notas', 'grabador.log'), 'a');
      spawn(NODE, [path.join(SCRIPTS, 'grabador.mjs'), '--minutos', '10', '--atras', '60'], { env: { ...process.env, GTA_DIR: ROOT }, detached: true, stdio: ['ignore', lf2, lf2], windowsHide: true }).unref();
      PROGRESO = { firma: '', desde: Date.now() };
      return json(res, 200, { ok: true, msg: 'Grabador reiniciado: recupera la última hora.' });
    }
    if (b.accion === 'iniciar') {
      if (vivo) return json(res, 200, { ok: true, msg: 'El grabador ya está grabando.' });
      fs.mkdirSync(path.join(ROOT, '_notas'), { recursive: true });
      const lf = fs.openSync(path.join(ROOT, '_notas', 'grabador.log'), 'a');
      const args = [path.join(SCRIPTS, 'grabador.mjs'), '--minutos', String(Math.max(5, Math.min(60, +b.minutos || 10)))];
      if (+b.atras > 0) args.push('--atras', String(Math.min(60, +b.atras)));
      spawn(NODE, args, { env: { ...process.env, GTA_DIR: ROOT }, detached: true, stdio: ['ignore', lf, lf], windowsHide: true }).unref();
      return json(res, 200, { ok: true, msg: 'Grabador encendido. Cada 10 min busca momentos y hace solo los mejores clips en alta calidad.' });
    }
    return json(res, 400, { error: 'acción desconocida' });
  }
  if (req.method === 'GET' && ruta === '/api/momentos') return json(res, 200, momentosLeer().map(momentoPub).sort((a, b) => (b.score || 0) - (a.score || 0)));
  if (req.method === 'POST' && ruta === '/api/momento') {
    // cambia estado / tiempos / título de un momento (Aprobar, Descartar, Ajustar tiempos)
    const b = await body(req); const arr = momentosLeer(); const m = arr.find((x) => x.id === b.id);
    if (!m) return json(res, 404, { error: 'No encuentro ese momento.' });
    if (['nuevo', 'aprobado', 'descartado'].includes(b.estado)) m.estado = b.estado;
    if (Number.isFinite(+b.t0) && Number.isFinite(+b.t1) && +b.t1 > +b.t0 && +b.t1 - +b.t0 <= 300) { m.t0 = +b.t0; m.t1 = +b.t1; m.ajustado = true; }
    if (typeof b.titulo === 'string') { m.titulo = b.titulo.trim().slice(0, 120); m.tituloAuto = false; }
    if (typeof b.intro === 'string') m.intro = b.intro.trim().slice(0, 60);
    if (typeof b.tipo === 'string' && ['pelea', 'romance', 'confesion', 'conversacion', 'reto', 'gracioso'].includes(b.tipo)) m.tipo = b.tipo;
    if (Array.isArray(b.quien)) m.quien = b.quien.map(String).slice(0, 6);
    momentosGuardar(arr);
    return json(res, 200, momentoPub(m));
  }
  if (req.method === 'POST' && ruta === '/api/clip/hacer') {
    const b = await body(req); const m = momentosLeer().find((x) => x.id === b.id);
    if (!m) return json(res, 404, { error: 'No encuentro ese momento.' });
    if (!fs.existsSync(path.join(SCRIPTS, 'hacer-clip.mjs'))) return json(res, 400, { error: 'Todavía no está listo el armado de clips (se construye después de la prueba de esta noche).' });
    const dur = Math.max(10, (m.t1 || 0) - (m.t0 || 0));
    const j = lanzar('clip', NODE, [path.join(SCRIPTS, 'hacer-clip.mjs'), m.id], { env: { GTA_DIR: ROOT }, extra: { momento: m.id }, estimado: Math.round(20 + dur * 1.2), titulo: 'Armando el clip «' + (m.titulo || m.id) + '»', destino: 'Se guarda en: ' + DIRS.listos + '  ·  y aparece en «Clips listos».' });
    return json(res, 200, { job: j.id });
  }
  if (req.method === 'POST' && ruta === '/api/analizar') {
    // busca los momentos fuertes de UN trozo grabado (volumen, voz, movimiento, palabras clave; Whisper solo en los candidatos)
    const b = await body(req); const nombre = path.basename(String(b.trozo || ''));
    if (!nombre || !fs.existsSync(path.join(DIRS.grab, 'trozos', nombre))) return json(res, 404, { error: 'No encuentro ese trozo.' });
    const seg = (listarTrozos().find((t) => t.archivo === nombre) || {}).segundos || 1800;
    const j = lanzar('analizar', NODE, [path.join(SCRIPTS, 'analizar-trozo.mjs'), nombre, '--top', String(Math.max(4, Math.min(20, +b.top || 8)))], { env: { GTA_DIR: ROOT }, extra: { trozo: nombre }, estimado: Math.round(60 + seg * 0.12), titulo: 'Buscando momentos en «' + nombre + '»', destino: 'Momentos: salen ordenados por puntuación (los de arriba son los más fuertes).' });
    return json(res, 200, { job: j.id });
  }
  if (req.method === 'GET' && ruta === '/api/clips') return json(res, 200, listarClips());
  if (req.method === 'POST' && ruta === '/api/clip/hoja') {
    const b = await body(req); const c = listarClips().find((x) => x.id === b.id);
    if (!c) return json(res, 404, { error: 'No encuentro ese clip.' });
    fs.mkdirSync(DIRS.publicar, { recursive: true });
    const f = path.join(DIRS.publicar, c.id + '_hoja.md');
    fs.writeFileSync(f, hojaMarkdown(c, c.publicacion), 'utf8');
    return json(res, 200, { ok: true, ruta: f });
  }
  if (req.method === 'POST' && ruta === '/api/clip/marcar') {
    // el usuario anota dónde ya lo subió él (el panel NO publica)
    const b = await body(req); const idMarca = String(b.id || '').replace(/[^\w-]/g, ''); let f = path.join(DIRS.listos, idMarca + '.json'); if (!fs.existsSync(f)) f = jsonClipFuentes(idMarca) || f; const c = rj(f);
    if (!c) return json(res, 404, { error: 'No encuentro ese clip.' });
    c.subido = { ...(c.subido || {}) };
    if (['tiktok', 'instagram', 'facebook'].includes(b.red)) c.subido[b.red] = !!b.si;
    if (typeof b.titulo === 'string' && b.titulo.trim()) c.titulo = b.titulo.trim().slice(0, 120);
    if (typeof b.fijado === 'boolean') c.fijado = b.fijado; // 📌 no se borra solo
    wj(f, c);
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && ruta === '/api/participantes') return json(res, 200, gentePub());
  if (req.method === 'POST' && ruta === '/api/participante') {
    const b = await body(req); const lista = rj(GENTE, []) || [];
    const nombre = String(b.nombre || '').trim().slice(0, 60);
    if (b.borrar && b.id) { wj(GENTE, lista.filter((p) => p.id !== b.id)); return json(res, 200, { ok: true }); }
    if (!nombre) return json(res, 400, { error: 'Escribe el nombre.' });
    let p = b.id ? lista.find((x) => x.id === b.id) : null;
    if (!p) { p = { id: 'p' + Date.now().toString(36), nombre, foto: null }; lista.push(p); }
    p.nombre = nombre; if (typeof b.apodo === 'string') p.apodo = b.apodo.trim().slice(0, 40); if (typeof b.pais === 'string') p.pais = b.pais.trim().slice(0, 40);
    wj(GENTE, lista);
    return json(res, 200, p);
  }
  if (req.method === 'POST' && ruta === '/api/participante/foto') {
    const lista = rj(GENTE, []) || []; const p = lista.find((x) => x.id === q.get('id'));
    if (!p) { req.resume(); return json(res, 404, { error: 'No encuentro a esa persona.' }); }
    const r = await guardarSubida(req, FOTOS, p.id + '_' + (q.get('nombre') || 'foto.jpg'), EXT_IMG, 15 * 1048576, 'Usa una imagen (jpg, png o webp).');
    if (!r.ok) return json(res, 400, r);
    if (p.foto) fs.rmSync(path.join(FOTOS, p.foto), { force: true });
    p.foto = r.nombre; wj(GENTE, lista);
    return json(res, 200, { ok: true, foto: r.nombre });
  }
  if (req.method === 'GET' && ruta === '/api/jobs') return json(res, 200, [...jobs.values()].slice(-40).reverse().map(jobPub));
  if (req.method === 'GET' && ruta === '/api/job') { const j = jobs.get(q.get('id')); return j ? json(res, 200, jobPub(j)) : json(res, 404, { error: 'no existe' }); }
  if (req.method === 'POST' && ruta === '/api/abrir') {
    const b = await body(req); const p = path.resolve(String(b.ruta || ''));
    if (!dentro(p) || !fs.existsSync(p)) return json(res, 404, { error: 'No encuentro esa ruta.' });
    abrirEnSistema(p, fs.statSync(p).isFile());
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && ruta === '/api/cuadro') {
    // un cuadro de un trozo grabado (para ver cómo se ve el directo o un momento); se guarda en disco y se saca SIN bloquear el servidor
    const f = path.join(DIRS.grab, 'trozos', path.basename(String(q.get('trozo') || '')));
    if (!fs.existsSync(f)) return json(res, 404, { error: 'No hay ese trozo.' });
    const tt = Math.max(0, Math.round(+q.get('t') || 0)), ww = Math.min(1280, +q.get('w') || 640);
    const cdir = path.join(DIRS.momentos, 'cuadros_panel'); fs.mkdirSync(cdir, { recursive: true });
    const cf = path.join(cdir, `${path.basename(f)}_${tt}_${ww}.jpg`);
    const sacar = (seg) => new Promise((resolve) => { const pr = spawn(FFMPEG, ['-y', '-v', 'error', '-ss', String(seg), '-i', f, '-frames:v', '1', '-vf', `scale=${ww}:-2`, '-q:v', '4', cf], { windowsHide: true }); pr.on('error', resolve); pr.on('close', resolve); });
    if (!fs.existsSync(cf)) await sacar(tt);
    if (!fs.existsSync(cf)) await sacar(1); // si el segundo pedido queda después del final del trozo, se usa el segundo 1
    if (!fs.existsSync(cf)) return json(res, 404, { error: 'No pude sacar un cuadro de ese trozo.' });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' }); return fs.createReadStream(cf).pipe(res);
  }
  return json(res, 404, { error: 'ruta desconocida' });
}

function archivo(req, res, u) {
  const p = path.resolve(decodeURIComponent(u.searchParams.get('p') || ''));
  if (!dentro(p) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end('no'); }
  const st = fs.statSync(p), ct = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) {
    const a = range[1] ? +range[1] : 0, z = range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
    res.writeHead(206, { 'Content-Type': ct, 'Content-Range': `bytes ${a}-${z}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': z - a + 1 });
    const rs = fs.createReadStream(p, { start: a, end: z }); res.on('close', () => rs.destroy()); rs.on('error', () => res.destroy()); // si el navegador corta, se suelta el archivo (si no, Windows no deja borrarlo)
    return rs.pipe(res);
  }
  const extra = u.searchParams.get('dl') ? { 'Content-Disposition': `attachment; filename="${path.basename(p).replace(/"/g, '')}"` } : {};
  res.writeHead(200, { 'Content-Type': ct, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache', ...extra });
  const rs2 = fs.createReadStream(p); res.on('close', () => rs2.destroy()); rs2.on('error', () => res.destroy());
  rs2.pipe(res);
}

// ---------- acceso desde la red (teléfono) ----------
// En la red de la casa el panel pide una CLAVE (enlace con ?k=… → cookie). Desde el propio Mac (127.0.0.1) no pide nada.
// panel_config.json → red: true/false (abrir a la red), claveRed (se crea sola).
function claveRed() {
  const c = rj(CFG_FILE, {}) || {};
  if (!c.claveRed) { c.claveRed = crypto.randomBytes(9).toString('base64url'); wj(CFG_FILE, c); }
  return c.claveRed;
}
// «Local» = alguien sentado en este Mac. Una visita que llega por un túnel/proxy (Cloudflare, ngrok…) también entra desde 127.0.0.1,
// pero trae cabeceras de proxy: esa NUNCA cuenta como local (siempre pide la clave).
const viaProxy = (req) => ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-host', 'forwarded', 'cf-access-jwt-assertion'].some((h) => req.headers[h] !== undefined);
const esLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !viaProxy(req);
const cookieDe = (req, k) => ((req.headers.cookie || '').split(/;\s*/).find((x) => x.startsWith(k + '=')) || '').slice(k.length + 1);
function ipsRed() { return Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address); }
function permitido(req, res, u) {
  if (esLocal(req)) return true;
  const clave = claveRed();
  if (cookieDe(req, 'ccclave') === clave) return true;
  if (u.searchParams.get('k') === clave) { // primera vez: el enlace trae la clave → se guarda en una cookie y se limpia la URL
    u.searchParams.delete('k');
    res.writeHead(302, { 'Set-Cookie': `ccclave=${clave}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${String(req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : ''}`, Location: u.pathname + (u.search || '') });
    res.end(); return false;
  }
  res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="font:16px system-ui;background:#0A0E1F;color:#fff;padding:24px"><h2>Falta la clave</h2><p>Abre el dashboard en el Mac y toca <b>«Abrir en el teléfono»</b>: escanea el código QR o copia el enlace.</p></body>');
  return false;
}

const RED = process.env.PANEL_RED ? process.env.PANEL_RED === '1' : (rj(CFG_FILE, {}) || {}).red !== false; // abierto a la red de la casa salvo red:false
const ESTATICOS = { '/': 'index.html', '/index.html': 'index.html', '/comun.js': 'comun.js', '/vistas.js': 'vistas.js', '/dashboard': 'dashboard.html' };
// ---------- HTTPS local (para «Guardar en Fotos» desde el iPad: Safari solo comparte archivos en páginas seguras) ----------
const PORT_S = +(process.env.PANEL_PORT_HTTPS || PORT + 1);
const CERT = RED ? asegurarCert() : null;
const urlsRed = () => { const k = claveRed(); const o = { http: ipsRed().map((ip) => `http://${ip}:${PORT}/dashboard?k=${k}`) }; if (CERT) { o.https = [`https://${CERT.host}:${PORT_S}/dashboard?k=${k}`, ...ipsRed().map((ip) => `https://${ip}:${PORT_S}/dashboard?k=${k}`)]; o.certificado = `http://${CERT.host}:${PORT}/certificado?k=${k}`; o.certificadoIp = ipsRed().map((ip) => `http://${ip}:${PORT}/certificado?k=${k}`); } return o; };
const atender = async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    const mp = /^\/pub\/([a-f0-9]{32})\.jpg$/.exec(u.pathname); // enlace secreto y temporal para que Instagram baje una imagen (solo existe mientras se publica)
    if (mp) { const f = PUB_TMP.get(mp[1]); if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end('no'); } res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'Content-Length': fs.statSync(f).size }); return fs.createReadStream(f).pipe(res); }
    if (!permitido(req, res, u)) return;
    if (u.pathname === '/api/red') { if (!esLocal(req)) return json(res, 403, { error: 'solo desde el Mac' }); return json(res, 200, { activa: RED, urls: urlsRed().http, ...urlsRed() }); }
    if (u.pathname === '/api/abrir' && !esLocal(req)) return json(res, 403, { error: 'Eso solo funciona en el Mac.' });
    if (u.pathname === '/ca.crt' && CERT) { res.writeHead(200, { 'Content-Type': 'application/x-x509-ca-cert', 'Content-Disposition': 'attachment; filename="CasaClips.crt"' }); return res.end(fs.readFileSync(CERT.certPath)); }
    if (u.pathname === '/certificado') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(paginaCertificado(req)); }
    if (u.pathname.startsWith('/api/')) return await api(req, res, u);
    if (u.pathname === '/f') return archivo(req, res, u);
    if (u.pathname.startsWith('/fuentes/')) { const f = path.join(here, '..', 'diseno', 'fuentes', path.basename(u.pathname)); if (!fs.existsSync(f)) { res.writeHead(404); return res.end('no'); } res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'max-age=86400' }); return fs.createReadStream(f).pipe(res); }
    if (u.pathname === '/logo') { const l = logoArchivo(); if (!l) { res.writeHead(404); return res.end('no'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(l).toLowerCase()] || 'image/png', 'Cache-Control': 'no-cache' }); return fs.createReadStream(l).pipe(res); }
    const est = ESTATICOS[u.pathname];
    if (est) { res.writeHead(200, { 'Content-Type': MIME[path.extname(est)] || 'text/plain', 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(path.join(here, est))); }
    res.writeHead(404); res.end('no');
  } catch (e) { console.error('ERROR en', req.url, e); if (res.headersSent) res.destroy(); else json(res, 500, { error: String(e.message || e) }); }
};
function paginaCertificado(req) {
  const k = claveRed(), u = urlsRed();
  const html = (c) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Guardar en Fotos · conexión segura</title><body style="font:16px/1.5 -apple-system,system-ui,sans-serif;background:#0A0E1F;color:#fff;margin:0;padding:22px;max-width:640px"><style>a.b{display:block;background:#E0102F;color:#fff;text-decoration:none;font-weight:800;padding:14px 18px;border-radius:12px;text-align:center;margin:12px 0}li{margin:10px 0}code{background:#1C2547;padding:2px 6px;border-radius:6px}</style>${c}</body>`;
  if (!CERT) return html('<h2>Conexión segura no disponible</h2><p>No se pudo crear el certificado (falta <code>openssl</code>).</p>');
  return html(`<h2>📲 Guardar videos e imágenes directo en Fotos</h2>
  <p>El iPad solo deja guardar en <b>Fotos</b> (en vez de Archivos) cuando la página es <b>segura (https)</b>. Se activa <b>una sola vez</b>, en 3 pasos:</p>
  <ol>
   <li>Toca el botón y elige <b>Permitir</b> cuando diga que la página intenta descargar un perfil de configuración.<a class="b" href="/ca.crt">1 · Descargar certificado</a></li>
   <li>Abre <b>Ajustes</b> → arriba sale <b>«Perfil descargado»</b> → <b>Instalar</b> (pide tu código) → <b>Instalar</b>.</li>
   <li>Ajustes → <b>General</b> → <b>Información</b> → <b>Ajustes de confianza de certificados</b> → activa <b>«Casa Clips (local)»</b> → Continuar.</li>
  </ol>
  <a class="b" style="background:#2F5BFF" href="${u.https[0]}">4 · Abrir el dashboard seguro (https)</a>
  <p style="color:#8A93B8;font-size:14px">Después, en cada clip o meme aparece <b>«Guardar en Fotos»</b>: toca y en la hoja que sale elige <b>Guardar video</b> / <b>Guardar imagen</b>.<br>
  El certificado solo sirve para este Mac (<code>${CERT.host}</code>) y su llave privada nunca sale de él. Si cambias de Mac o de nombre, se repite el proceso. Para quitarlo: Ajustes → General → VPN y gestión de dispositivos.</p>`);
}
http.createServer(atender).listen(PORT, RED ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`PANEL_LISTO http://localhost:${PORT}  (carpeta: ${ROOT})`);
  if (RED) for (const ip of ipsRed()) console.log(`  En el teléfono (misma wifi): http://${ip}:${PORT}/dashboard?k=${claveRed()}`);
})
  .on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso: probablemente el panel ya está abierto en otra ventana.` : String(e)); process.exit(1); });

if (CERT) https.createServer({ key: CERT.key, cert: CERT.cert }, atender).listen(PORT_S, '0.0.0.0', () => console.log(`  HTTPS para guardar en Fotos (iPad): https://${CERT.host}:${PORT_S}/dashboard?k=${claveRed()}  ·  instalar el certificado una vez: http://${CERT.host}:${PORT}/certificado?k=${claveRed()}`))
  .on('error', (e) => console.error('HTTPS no disponible: ' + e.message));

// último seguro: un error suelto no debe tumbar el panel (el grabador y los clips siguen aunque el panel falle)
process.on('uncaughtException', (e) => console.error('ERROR no controlado (el panel sigue):', e));

// ---------- retención de clips: borra los clips terminados pasada la hora (principal y fuentes adicionales) ----------
function limpiezaClips() {
  try {
    const horas = +(cfgLeer().retencionClipsHoras ?? 2);
    if (!(horas > 0) && !(+(cfgLeer().maxClipsSinCola ?? 15) > 0)) return;
    const raices = [{ listos: DIRS.listos, publicar: DIRS.publicar, trabajo: DIRS.clips, nombre: 'principal' }, ...listarFuentes().map((F) => { const R = rutaFuente(F.id); return { listos: path.join(R, '4_LISTOS'), publicar: path.join(R, '5_PUBLICAR'), trabajo: path.join(R, '3_CLIPS'), nombre: F.nombre }; })];
    const max = +(cfgLeer().maxClipsSinCola ?? 15);
    if (max > 0) { const r = limitarClips({ raices, colaDir: DIRS.publicar, max }); if (r.borrados) console.log(new Date().toISOString(), `[retención] tope de ${max} clips sin cola: borré ${r.borrados} (${r.mb} MB) los más viejos`); }
    for (const x of raices) { const r = limpiarClips({ ...x, horas, colaDir: DIRS.publicar }); if (r.borrados) console.log(new Date().toISOString(), `[retención] ${x.nombre}: borré ${r.borrados} clips (${r.mb} MB) con más de ${horas} h${r.protegidos ? ` · ${r.protegidos} protegidos` : ''}`); }
  } catch (e) { console.error('ERROR retención de clips:', e.message); }
}
// puntúa los clips nuevos (cuánto creo que gustan + mejor miniatura): uno a la vez, sin estorbar
let PUNTUANDO = false;
function puntuarPendientes() {
  if (PUNTUANDO || !fs.existsSync(DIRS.listos)) return;
  const id = valorPendientes()[0]; if (!id) return;
  PUNTUANDO = true;
  setImmediate(() => { try { valorClip(id); } catch (e) { const f = path.join(DIRS.listos, id + '.json'); const c = rj(f); if (c) { c.valor = { puntos: null, error: e.message }; wj(f, c); } } finally { PUNTUANDO = false; } });
}
setTimeout(puntuarPendientes, 15000); setInterval(puntuarPendientes, 20000);
setTimeout(limpiezaClips, 20000); setInterval(limpiezaClips, 60e3); // cada minuto: el tope de 15 se cumple apenas se crean más
// ---------- retención de fotos: memes y versiones con texto se borran a las 2 h (menos las que están en la cola) ----------
function limpiezaMemes() {
  try {
    const horas = +(cfgLeer().retencionMemesHoras ?? 2);
    if (!(horas > 0)) return;
    const limite = Date.now() - horas * 3600e3, desde = Date.parse(cfgLeer().retencionMemesDesde) || 0; // «desde»: las fotos creadas antes de activar la regla no se tocan solas
    const enCola = new Set(pubCola().filter((x) => x.estado === 'pendiente' || x.estado === 'publicando').flatMap((x) => x.carrusel ? (x.archivos || []) : x.tipo === 'imagen' ? [x.archivo] : []));
    const idx = memesLeer(); let n = 0, mb = 0;
    const quedan = idx.filter((m) => {
      const f = path.join(DIRS.memes, m.archivo), t = Date.parse(m.creado) || (fs.existsSync(f) ? fs.statSync(f).mtimeMs : 0);
      if (t > limite || t < desde || enCola.has(m.archivo)) return true;
      if (fs.existsSync(f)) { mb += fs.statSync(f).size / 1048576; fs.rmSync(f, { force: true }); } n++; return false;
    });
    if (quedan.length !== idx.length) wj(IDX_MEMES, quedan);
    const ct = path.join(DIRS.memes, 'con_texto');
    if (fs.existsSync(ct)) for (const nm of fs.readdirSync(ct)) {
      if (!/\.jpe?g$/i.test(nm)) continue;
      const f = path.join(ct, nm), st = fs.statSync(f);
      if (st.mtimeMs > limite || st.mtimeMs < desde || enCola.has('con_texto/' + nm)) continue;
      mb += st.size / 1048576; n++; fs.rmSync(f, { force: true }); fs.rmSync(f.replace(/\.jpe?g$/i, '.json'), { force: true });
    }
    if (n) console.log(new Date().toISOString(), `[retención] fotos: borré ${n} (${Math.round(mb)} MB) con más de ${horas} h`);
  } catch (e) { console.error('ERROR retención de fotos:', e.message); }
}
// Imagen o carrusel ya publicado → se borra de la pestaña Memes (cada minuto). Las que siguen en cola o fallaron no se tocan.
function borrarImagenesPublicadas() {
  try {
    const arch = new Set(pubCola().filter((x) => x.estado === 'publicado').flatMap((x) => x.carrusel ? (x.archivos || []) : x.tipo === 'imagen' ? [x.archivo] : []).filter(Boolean));
    const pend = new Set(pubCola().filter((x) => x.estado !== 'publicado').flatMap((x) => x.carrusel ? (x.archivos || []) : x.tipo === 'imagen' ? [x.archivo] : []).filter(Boolean)); // en otra publicación todavía pendiente
    let n = 0; const idx = memesLeer(); let cambio = false;
    for (const a of arch) {
      if (pend.has(a)) continue;
      const f = rutaImagen(a); if (!f) continue;
      fs.rmSync(f, { force: true }); fs.rmSync(f.replace(/\.jpe?g$/i, '.json'), { force: true }); n++;
      const k = idx.findIndex((m) => m.archivo === a); if (k >= 0) { idx.splice(k, 1); cambio = true; }
    }
    if (cambio) wj(IDX_MEMES, idx);
    if (n) console.log(new Date().toISOString(), `[memes] borré ${n} imagen(es) ya publicadas`);
  } catch (e) { console.error('ERROR borrar publicadas:', e.message); }
}
setTimeout(borrarImagenesPublicadas, 20000); setInterval(borrarImagenesPublicadas, 60e3);
setTimeout(limpiezaMemes, 25000); setInterval(limpiezaMemes, 5 * 60e3);

// ---------- estadísticas de Instagram: se bajan solas cada 3 h y el token de 60 días se renueva cuando le quedan menos de 15 ----------
const IG = {
  actualizando: false, error: null, estadoTok: null,
  token: () => !!(cargarEnv().META_IG_TOKEN && cargarEnv().META_IG_USER_ID),
  async actualizar() {
    if (IG.actualizando || !IG.token()) return; IG.actualizando = true; IG.error = null;
    try {
      let t = await estadoToken().catch(() => null);
      if (t && t.valido && t.dias != null && t.dias < 15) t = await extenderToken().catch((e) => { IG.error = 'No pude renovar el token: ' + e.message; return t; });
      IG.estadoTok = t && { valido: t.valido, dias: t.dias, vence: t.vence };
      if (t && !t.valido) IG.error = 'El token de Instagram venció: genera uno nuevo en Meta y pégalo en .env (META_IG_TOKEN)';
      else await igDescargar({ max: 100 });
    } catch (e) { IG.error = e.message; console.error('ERROR estadísticas Instagram:', e.message); }
    IG.actualizando = false;
  },
};
setTimeout(() => IG.actualizar(), 30000); setInterval(() => IG.actualizar(), 3 * 3600e3);

// ---------- publicador (cada minuto): publica lo APROBADO, espaciado, solo si .env tiene PUBLICACION_AUTOMATICA=si ----------
let ESTADO_PUB = {};
const tPub = async () => { try { ESTADO_PUB = await publicadorTic((...a) => console.log(new Date().toISOString(), '[publicador]', ...a)); } catch (e) { console.error('ERROR publicador:', e.message); } };
setTimeout(tPub, 5000); setInterval(tPub, 60000);
