// panel/server.mjs — panel visual local (solo en este PC) para clips de directos. Sin dependencias: Node + ffmpeg + los scripts del skill.
// Uso: node server.mjs [--port 4180]      → http://localhost:4180   (atajo: ABRIR_PANEL.bat en la carpeta gta 6)
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIRS, GTA_DIR, FFMPEG, readProject, writeProject, slugify } from '../common.mjs';
import { cargarGlosario, nombresPropios, sugerirParte, buscarCommons, descargarImagen, listarFuentes, buscarDirectos, cuadroDirecto, cortarDirecto, sinAcentos, clipFrasesDe } from '../broll-buscar.mjs';
import crypto from 'node:crypto';
import { buscarYoutube, infoVideo, momentosYoutube, cortarYoutube, ID_OK, pistaSubs, idiomaOtro, buscarEnSegmentos } from '../youtube-clips.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SK = path.join(here, '..');
const NODE = process.execPath;
const pi = process.argv.indexOf('--port');
const PORT = pi > 0 ? +process.argv[pi + 1] : +(process.env.PANEL_PORT || 4180);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.ass': 'text/plain', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.mov': 'video/quicktime', '.webp': 'image/webp' };
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const body = (req) => new Promise((resolve) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { try { resolve(b ? JSON.parse(b) : {}); } catch { resolve({}); } }); });
const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
const workPath = (name) => { const w = path.join(DIRS.proceso, String(name || '')); if (!String(name || '') || name.includes('..') || !fs.existsSync(path.join(w, 'project.json'))) return null; return w; };

// ---------- ajustes del panel (tema, nombre) y logo ----------
const CFG = path.join(GTA_DIR, 'panel_config.json');
const cfgLeer = () => ({ nombre: 'MK Clips', tema: 'granate', cuenta: '', ...(rj(CFG, {}) || {}) }); // cuenta = tu @ para el cierre «Comenta…» de los videos
const logoArchivo = () => ['logo.png', 'logo.webp', 'logo.jpg', 'logo.jpeg', 'logo.svg'].map((f) => path.join(GTA_DIR, f)).find((f) => fs.existsSync(f)) || null;
// caché de duraciones en disco: ffprobe es lento en esta laptop; así cada video se mide UNA sola vez (y no frena la carga del panel)
const CACHE = path.join(GTA_DIR, 'panel_cache.json');
const durCache = new Map(Object.entries(rj(CACHE, {}) || {}));
function duracionDe(f, rapido) {
  try {
    const st = fs.statSync(f); const k = f + '|' + st.size + '|' + Math.round(st.mtimeMs);
    if (durCache.has(k)) return durCache.get(k);
    if (rapido) return 0; // en la carga inicial no se mide: lo hace el calentamiento en segundo plano
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
    const d = Math.round(parseFloat(r.stdout) || 0);
    durCache.set(k, d);
    try { fs.writeFileSync(CACHE, JSON.stringify(Object.fromEntries(durCache))); } catch { /* sin caché */ }
    return d;
  } catch { return 0; }
}
async function calentar() {
  try {
    for (const d of listarDirectos()) {
      const p = rj(path.join(DIRS.proceso, d.dir, 'project.json'));
      for (const f of finalesDe((p && p.name) || d.dir, true)) { duracionDe(f.archivo, false); await new Promise((r) => setTimeout(r, 40)); } // de a un video, dejando respirar al servidor
    }
  } catch { /* el calentamiento es opcional */ }
}

// ---------- directos ----------
const PASOS = [['video', 'fuente_completa.mp4'], ['whisper', 'transcripcion_completa.json'], ['ocr', 'ocr_eventos.json'], ['voces', 'voces.json'], ['mapa', 'mapa_interes.json'], ['tablero', path.join('tablero_candidatos', 'tablero_info.json')]];
const ETQ = { video: 'Bajar el video (1080p)', whisper: 'Transcribir lo que dices', ocr: 'Leer la pantalla del juego', voces: 'Separar tu voz de los personajes', mapa: 'Buscar los momentos con más ruido, voz y acción', tablero: 'Armar el tablero con cuadros' };
function estadoDe(w) {
  const e = rj(path.join(w, 'panel_estado.json'));
  const vivo = e && e.corriendo && Date.now() - (e.actualizado || 0) < 180000;
  const steps = PASOS.map(([id, f]) => {
    const s = e && e.steps && e.steps.find((x) => x.id === id);
    const hecho = fs.existsSync(path.join(w, f));
    return { id, label: ETQ[id], estado: s && s.estado === 'en curso' && vivo ? 'en curso' : s && s.estado === 'error' && !hecho ? 'error' : hecho ? 'listo' : 'pendiente', detalle: s && s.estado === 'en curso' && vivo ? s.detalle || '' : s && s.estado === 'error' && !hecho ? s.detalle || '' : '' };
  });
  return { steps, corriendo: !!vivo, error: e && !vivo ? e.error : null, listo: steps.every((s) => s.estado === 'listo') };
}
function finalesDe(name, rapido) {
  const out = [];
  const base = path.join(DIRS.tiktok, name);
  for (const [sub, etq] of [['', 'con cámara'], ['sin_cara', 'sin cara']]) {
    const d = path.join(base, sub);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d)) if (/\.mp4$/i.test(f)) out.push({ archivo: path.join(d, f), nombre: f, version: etq, mb: +(fs.statSync(path.join(d, f)).size / 1048576).toFixed(1), seg: duracionDe(path.join(d, f), rapido) });
  }
  return out;
}
function clipsDe(w, p) {
  return (p.clips || []).filter((c) => c.keep !== false).map((c) => {
    const partes = c.partes && c.partes.length ? c.partes : [{ start: c.start, end: c.end }];
    const num = String(c.id).replace(/\D/g, '').padStart(2, '0');
    const pv = (suf) => path.join(w, 'previews', `nuevo_${c.id}${suf}.mp4`);
    return { id: c.id, titulo: c.title, partes, duracion: +partes.reduce((s, x) => s + x.end - x.start, 0).toFixed(1), cropX: c.cropX ?? 0.5, cropXs: c.cropXs ?? c.cropX ?? 0.5, zoomN: c.zoomN || [], subsJuegoEv: c.subsJuegoEv || [], subsRevisar: !!c.subsJuegoRevisar,
      previa: fs.existsSync(pv('_sincara')) ? pv('_sincara') : fs.existsSync(pv('')) ? pv('') : null, previaConCamara: fs.existsSync(pv('')) ? pv('') : null, previaSinCara: fs.existsSync(pv('_sincara')) ? pv('_sincara') : null, num };
  });
}
function listarDirectos() {
  if (!fs.existsSync(DIRS.proceso)) return [];
  const out = [];
  for (const name of fs.readdirSync(DIRS.proceso)) {
    const w = path.join(DIRS.proceso, name);
    const p = rj(path.join(w, 'project.json'));
    if (!p || !p.sourceUrl || !/youtu/i.test(p.sourceUrl)) continue;
    const est = estadoDe(w);
    const fin = finalesDe(p.name || name, true);
    out.push({ dir: name, titulo: (p.video && p.video.title) || p.name || name, url: p.sourceUrl, duracion: p.sourceInfo && p.sourceInfo.duration, estado: est, tablero: fs.existsSync(path.join(w, 'tablero_candidatos', 'tablero_info.json')), clips: clipsDe(w, p).length, finales: fin.length, minutos: Math.round(fin.reduce((s, f) => s + (f.seg || 0), 0) / 6) / 10, modificado: fs.statSync(path.join(w, 'project.json')).mtimeMs });
  }
  return out.sort((a, b) => b.modificado - a.modificado);
}

// ---------- trabajos en segundo plano ----------
const jobs = new Map();
let jobN = 0;
function lanzar(tipo, dir, cmd, args, opts = {}) {
  const id = 'j' + ++jobN;
  const job = { id, tipo, dir, estado: 'corriendo', log: [], inicio: Date.now(), fin: null, resultado: null, extra: opts.extra || {}, titulo: opts.titulo || '', estimado: opts.estimado || 0, destino: opts.destino || '' };
  jobs.set(id, job);
  const pr = spawn(cmd, args, { cwd: opts.cwd, env: opts.env ? { ...process.env, ...opts.env } : process.env, windowsHide: true });
  let buf = '';
  const feed = (d) => { buf += d.toString('utf8'); let i; while ((i = buf.search(/[\r\n]/)) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l) continue; job.log.push(l); if (job.log.length > 300) job.log.shift(); const m = /^(?:ESTILO_LISTO|VOZ_LISTA|AVATAR_LISTO)\s+(.+?)\s+·/.exec(l); if (m) job.resultado = m[1].replace(/\s*\n\s*/g, ''); const t = /^TRABAJO\s+(.+)$/.exec(l); if (t) job.dir = path.basename(t[1].trim()); if (/^YA_EXISTE/.test(l)) job.yaExiste = true; } };
  pr.stdout.on('data', feed); pr.stderr.on('data', feed);
  pr.on('error', (e) => { job.estado = 'error'; job.log.push(String(e)); job.fin = Date.now(); });
  pr.on('close', (code) => { job.estado = code === 0 ? 'listo' : 'error'; job.fin = Date.now(); if (opts.onClose) opts.onClose(job, code); });
  return job;
}
function mensajeError(j) {
  const l = j.log.filter((x) => x && !/^PASO /.test(x));
  const clave = l.filter((x) => /ERROR|No pude|todavía no terminó|no pudo|falló|Unsupported|unavailable|Sign in|confirm you/i.test(x));
  const crudo = (clave.length ? clave : l).slice(-3).join(' · ');
  const T = [[/video is unavailable|not available/i, 'YouTube dice que ese video no está disponible: revisa que el link esté completo y que el video no sea privado.'], [/private video/i, 'Ese video es privado: ponlo como "No listado" o "Público" para poder analizarlo.'], [/confirm you.?re not a bot|sign in/i, 'YouTube está pidiendo comprobar que no es un robot. Abre YouTube en Chrome con tu cuenta e intenta otra vez en unos minutos.'],
    [/todavía no terminó|is_live|is_upcoming|will begin/i, 'El directo todavía no terminó o no ha empezado. Espera a que termine y YouTube lo procese.'], [/Unsupported URL/i, 'Ese link no parece de un video de YouTube.']];
  const t = T.find(([re]) => re.test(crudo));
  return ((t ? t[1] + '  [' : '') + crudo.slice(0, 300) + (t ? ']' : '')).slice(0, 520);
}
const jobPub = (j) => {
  const w = j.dir ? workPath(j.dir) : null;
  return { id: j.id, tipo: j.tipo, dir: j.dir, estado: j.estado, log: j.log.slice(-12), resultado: j.resultado, segundos: Math.round(((j.fin || Date.now()) - j.inicio) / 1000), extra: j.extra,
    titulo: j.titulo, estimado: j.estimado, destino: j.destino, inicio: j.inicio, fin: j.fin,
    pasos: w ? estadoDe(w).steps : null, yaExiste: !!j.yaExiste, mensaje: j.estado === 'error' ? mensajeError(j) || 'El trabajo se detuvo sin dar un mensaje.' : '' };
};

// ---------- voz: limpiar el audio del micrófono (herramienta voz-limpia.mjs) ----------
const VOZ = path.join(GTA_DIR, '6_VOZ');
const VOZ_ENT = path.join(VOZ, 'entrada'), VOZ_LIM = path.join(VOZ, 'limpia');
const EXT_VOZ = /\.(wav|mp3|m4a|aac|flac|ogg|opus|mp4|mov|mkv|webm)$/i;
const NIVELES = ['suave', 'normal', 'fuerte'];
const durDe = (f) => { const r = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }); const d = parseFloat(r.stdout); return Number.isFinite(d) ? d : 0; };
function listarVoz() {
  for (const d of [VOZ_ENT, VOZ_LIM]) fs.mkdirSync(d, { recursive: true });
  const ls = (d) => fs.readdirSync(d).filter((n) => EXT_VOZ.test(n)).map((n) => { const f = path.join(d, n), st = fs.statSync(f); return { nombre: n, ruta: f, mb: +(st.size / 1048576).toFixed(1), mod: st.mtimeMs }; }).sort((a, b) => b.mod - a.mod);
  // cada resultado limpio viene con su «original» (mismo recorte y mismo volumen) para comparar escuchando
  const pares = (arr) => arr.filter((x) => !/_original\.wav$/i.test(x.nombre)).map((x) => { const base = x.nombre.replace(/\.[^.]+$/, ''); const o = arr.find((y) => y.nombre === base + '_original.wav'); return { ...x, original: o ? o.ruta : null, nivel: (/_(suave|normal|fuerte)$/.exec(base) || [])[1] || null }; });
  return { carpeta: VOZ, entrada: ls(VOZ_ENT).map((x) => ({ ...x, seg: Math.round(durDe(x.ruta)) })), carpetaEntrada: VOZ_ENT, carpetaLimpia: VOZ_LIM, limpias: pares(ls(VOZ_LIM)) };
}
// recibe un archivo que llega como cuerpo de la petición y lo guarda en `dir` sin pisar nombres existentes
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

// ---------- avatar: calavera que habla con tu voz (herramienta avatar-habla.mjs) ----------
const VID9 = path.join(GTA_DIR, '9_VIDEOS');
// ---------- b-roll automático: créditos de las imágenes de internet (Commons) y utilidades ----------
const credF = (id) => path.join(VID9, id, 'broll', 'creditos.json');
const creditosDe = (id) => rj(credF(id), {}) || {};
const creditoPon = (id, n, c) => { const o = creditosDe(id); if (c) o[n] = c; else delete o[n]; fs.mkdirSync(path.dirname(credF(id)), { recursive: true }); fs.writeFileSync(credF(id), JSON.stringify(o, null, 1)); };
// texto corto para el video (solo si la licencia lo pide) y línea larga para la descripción
const creditoVideoDe = (c) => c && c.requiere ? (c.tipo === 'clip' ? 'Clip: ' + c.autor + ' (YouTube)' + (/^CC/.test(c.licencia) ? ' · ' + c.licencia : '') : 'Foto: ' + c.autor + ' · ' + c.licencia).slice(0, 70) : '';
const creditoLargoDe = (c) => c ? `${c.titulo} — ${c.autor} — ${c.licencia} — ${c.fuente || 'Wikimedia Commons'} — ${c.pagina}` : '';
// ---------- logo del juego (estilo «Corto»): 9_VIDEOS\recursos\logo_juego.<ext> ----------
const RECURSOS = path.join(GTA_DIR, '9_VIDEOS', 'recursos');
const logoRuta = () => { try { const f = fs.readdirSync(RECURSOS).find((x) => /^logo_juego\.(png|webp|jpe?g)$/i.test(x)); return f ? path.join(RECURSOS, f) : null; } catch { return null; } };
// ---------- directos virales de OTROS streamers: skill «beyondgtaclips» (instalada en ~\.claude\skills; todo lo suyo se guarda en 10_VIRALES) ----------
const VIRALES = path.join(GTA_DIR, '10_VIRALES');
const BGC = path.join(os.homedir(), '.claude', 'skills', 'beyondgtaclips', 'scripts', 'beyondgtaclips.py');
const BGC_ENV = path.join(os.homedir(), '.beyondgtaclips');
const bgcEstado = () => ({ skill: fs.existsSync(BGC), listo: fs.existsSync(path.join(BGC_ENV, 'venv', 'Scripts', 'python.exe')) && fs.existsSync(path.join(BGC_ENV, 'models', 'whisper')) });
function clipsVirales() { // carpetas con POSTING.md: <fecha>/<tema>/<creador>__<título>/ (con los mp4 de los clips)
  const out = [];
  const walk = (d, depth) => {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    if (ents.some((e) => e.isFile() && e.name === 'POSTING.md')) {
      const videos = ents.filter((e) => e.isFile() && /\.mp4$/i.test(e.name)).map((e) => { const f = path.join(d, e.name), st = fs.statSync(f); return { nombre: e.name, ruta: f, mb: +(st.size / 1048576).toFixed(1) }; }).sort((a, b) => a.nombre.localeCompare(b.nombre));
      let posting = ''; try { posting = fs.readFileSync(path.join(d, 'POSTING.md'), 'utf8').slice(0, 6000); } catch { /* sin hoja */ }
      out.push({ carpeta: d, nombre: path.basename(d), videos, posting, mod: fs.statSync(d).mtimeMs }); return;
    }
    if (depth < 4) for (const e of ents) if (e.isDirectory() && !/^(\.|checks$|work$|cache$)/i.test(e.name)) walk(path.join(d, e.name), depth + 1);
  };
  if (fs.existsSync(VIRALES)) walk(VIRALES, 0);
  return out.sort((a, b) => b.mod - a.mod).slice(0, 20);
}
// ---------- videos de YouTube: lo transcrito del audio (cuando no hay subtítulos) y palabras para buscar ----------
const TRANS_DIR = path.join(GTA_DIR, '9_VIDEOS', '_cache_broll', 'trans');
const transF = (id) => path.join(TRANS_DIR, id + '.json');
const PARO_EN = new Set('a an the of and in on with for to video game screen person people man woman at is from'.split(' '));
function clavesExtra(texto) { // lo que escribió (español) + las palabras de las frases en inglés del reconocimiento (helicóptero → helicopter)
  const w = new Set(); sinAcentos(texto).split(/[^a-z0-9]+/).filter((x) => x.length >= 4).forEach((x) => w.add(x));
  if (texto.trim()) for (const f of clipFrasesDe(texto, '', cargarGlosario())) sinAcentos(f).split(/[^a-z0-9]+/).filter((x) => x.length >= 4 && !PARO_EN.has(x)).forEach((x) => w.add(x));
  return [...w];
}
// ---------- «Para publicar»: títulos, textos y hashtags por red (salen de ideas.json → publicar; si faltan, se arman con lo que haya) ----------
const PUBLICAR_DIR = path.join(GTA_DIR, '5_PUBLICAR');
// cierre «Comenta X» según la idea: idea.cierre = {palabra, texto}; si no lo trae, la palabra clave del gancho (hook.clave) y la promesa «y te paso las fuentes» (todas las ideas traen sus fuentes)
const cierreDe = (idea) => { const c = idea.cierre || {}; const pal = String(c.palabra || (idea.hook && idea.hook.clave) || 'GTA').toUpperCase().replace(/[^A-ZÁÉÍÓÚÑ0-9]/g, '').slice(0, 14) || 'GTA'; return { palabra: pal, texto: String(c.texto || 'y te paso las fuentes').slice(0, 44) }; };
const AVISO_FAN ='Contenido de fan, sin relación con Rockstar Games ni Take-Two Interactive.'; // recomendado por el kit de Viegas Estudio (referencias/derechos.md)
const lineasCredDe = (id, idea) => { const cr = creditosDe(id), out = []; for (const p of (idea && idea.partes) || []) { const bl = fs.existsSync(path.join(VID9, id, 'broll')) && fs.readdirSync(path.join(VID9, id, 'broll')).some((f) => new RegExp(`^parte_${p.n}\\.`).test(f)); if (bl && cr[p.n]) out.push(`Parte ${p.n} (${p.etiqueta}): ${creditoLargoDe(cr[p.n])}`); } return out; };
const tagsN = (s, n) => String(s || '#GTA6 #GTAVI').split(/\s+/).filter(Boolean).slice(0, n).join(' ');
function publicarDe(idea, lineasCred) {
  const p = idea.publicar || {}, base = p.titulo || idea.titulo, tags = p.hashtags || '#GTA6 #GTAVI';
  const titulos = (p.titulos && p.titulos.length ? p.titulos : [base, idea.titulo, String(idea.gancho || '').replace(/…\s*$/, '').slice(0, 95)]).filter((t, i, a) => t && a.indexOf(t) === i);
  const tk = p.tiktok || { texto: p.descripcion || base, hashtags: tagsN(tags, 4) }, ig = p.instagram || { texto: p.descripcion || base, hashtags: tagsN(tags, 5) };
  const yt = p.youtube || { titulo: (base + ' #Shorts').slice(0, 100), descripcion: p.descripcion || base, hashtags: tagsN(tags, 3) };
  const cred = lineasCred.length ? '\n\nCréditos (imágenes y clips):\n' + lineasCred.map((l) => l.replace(/^Parte \d+ \([^)]*\):\s*/, '')).join('\n') : '';
  return { titulos, verificar: Array.isArray(idea.verificar) ? idea.verificar.join(' ') : String(idea.verificar || ''), tiktok: { ...tk, completo: tk.texto + '\n' + tk.hashtags }, instagram: { ...ig, completo: ig.texto + '\n\n' + AVISO_FAN + '\n.\n' + ig.hashtags }, youtube: { ...yt, completo: yt.descripcion + cred + '\n\n' + AVISO_FAN + '\n\n' + yt.hashtags }, creditos: lineasCred };
}
function escribirHoja(id, idea) {
  const pub = publicarDe(idea, lineasCredDe(id, idea)), dir = path.join(VID9, id);
  const vids = fs.existsSync(path.join(dir, 'salidas')) ? fs.readdirSync(path.join(dir, 'salidas')).filter((f) => /\.(mp4|mov)$/i.test(f)) : [];
  const L = [`# Hoja de publicación — ${idea.titulo}`, '', 'Reglas rápidas: sin hashtags en X; 3 a 5 en Instagram; pocos en TikTok y Shorts. Si el tema es una teoría o algo sin confirmar, dilo en el texto («según jugadores», «teoría»).', ''];
  if (vids.length) L.push('Videos armados: ' + vids.map((v) => '`' + path.join(dir, 'salidas', v) + '`').join(' · '), '');
  if (pub.verificar) L.push('**Antes de publicar, confirma:** ' + pub.verificar, '');
  L.push('## Títulos posibles (elige uno)', ...pub.titulos.map((t, i) => `${i + 1}. ${t}`), '', '## TikTok', pub.tiktok.completo, '', '## Instagram (Reels)', pub.instagram.completo, '', '## YouTube Shorts', 'Título: ' + pub.youtube.titulo, 'Descripción:', pub.youtube.completo, '');
  const f = path.join(dir, 'hoja_publicacion.md'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, L.join('\r\n'), 'utf8'); return f;
}
const ideasTodas = () => (rj(path.join(GTA_DIR, '7_IDEAS', 'ideas.json'), { ideas: [] }).ideas || []);
const ctxBroll = () => ({ glosario: cargarGlosario(), nombres: nombresPropios(ideasTodas()) });
const sinBroll = (dir, n) => { for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (new RegExp(`^parte_${n}\\.`).test(f)) fs.rmSync(path.join(dir, f), { force: true }); };
const legibleMedia = (f) => { const c = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f], { encoding: 'utf8', timeout: 30000 }); return c.status === 0 && /^[1-9]\d*,[1-9]\d*/.test(String(c.stdout).trim()); };
const AV = path.join(GTA_DIR, '8_AVATAR'), AV_CAL = path.join(AV, 'calaveras'), AV_VID = path.join(AV, 'videos'), AV_CFG = path.join(AV, 'calaveras.json');
const EXT_IMG = /\.(png|webp|jpe?g)$/i;
// Las IA casi nunca entregan PNG transparente: si la imagen no trae transparencia se quita el fondo LISO (color de las 4 esquinas, ffmpeg colorkey) y se recortan
// los márgenes vacíos; el original se guarda en 8_AVATAR\originales. `sincrop` = no recortar (la calavera de ejemplo, cuya línea de la boca ya está medida).
function prepararCalavera(nombre, sincrop) {
  const f = path.join(AV_CAL, nombre);
  const pr = JSON.parse(spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=pix_fmt,width,height', '-of', 'json', f], { encoding: 'utf8' }).stdout || '{}').streams?.[0];
  if (!pr || !pr.width) throw new Error('no pude leer la imagen');
  const { width: w, height: h, pix_fmt: pix } = pr;
  const alfa = /^(rgba|bgra|argb|abgr|ya8|ya16|gbrap|yuva)/.test(pix);
  const raw = (vf, fmt) => { const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, ...(vf ? ['-vf', vf] : []), '-pix_fmt', fmt, '-f', 'rawvideo', '-'], { maxBuffer: 1 << 29 }); if (r.status !== 0) throw new Error('ffmpeg no pudo leer la imagen'); return r.stdout; };
  let filtro = '', aviso = '';
  if (!alfa) {
    const rgb = raw('', 'rgb24');
    const esq = [[0, 0], [w - 5, 0], [0, h - 5], [w - 5, h - 5]].map(([x0, y0]) => { let s = [0, 0, 0], n = 0; for (let y = y0; y < y0 + 5; y++) for (let x = x0; x < x0 + 5; x++) { const o = (y * w + x) * 3; s[0] += rgb[o]; s[1] += rgb[o + 1]; s[2] += rgb[o + 2]; n++; } return s.map((v) => v / n); });
    const dif = Math.max(...[0, 1, 2].map((k) => Math.max(...esq.map((e) => e[k])) - Math.min(...esq.map((e) => e[k]))));
    if (dif > 45) aviso = 'El fondo no es de un solo color, así que no pude quitarlo solo. Genérala otra vez con fondo verde liso (#00FF00).';
    else {
      const c = [0, 1, 2].map((k) => Math.round(esq.reduce((a, e) => a + e[k], 0) / 4));
      // sin «despill»: cambiaba los turquesas de la calavera a azul. En su lugar se encoge 2 px el borde para comerse la franja medio verde del contorno
      filtro = `colorkey=0x${c.map((v) => v.toString(16).padStart(2, '0')).join('')}:0.22:0.10,format=rgba,split[ka][kb];[ka]alphaextract,erosion,erosion[km];[kb][km]alphamerge`;
    }
  }
  // caja que ocupa la calavera (columnas/filas con al menos 3 píxeles visibles, para que una mota suelta no agrande el recorte)
  let crop = '';
  if (!sincrop && (alfa || filtro)) {
    const px = raw((filtro ? filtro + ',' : '') + 'format=rgba', 'rgba');
    const col = new Uint32Array(w), fil = new Uint32Array(h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 24) { col[x]++; fil[y]++; }
    const prim = (a) => a.findIndex((v) => v >= 3), ult = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] >= 3) return i; return -1; };
    const x0 = prim(col), x1 = ult(col), y0 = prim(fil), y1 = ult(fil);
    if (x0 >= 0 && y0 >= 0 && x1 > x0 && y1 > y0) {
      const mx = Math.round((x1 - x0) * 0.03), my = Math.round((y1 - y0) * 0.03);
      const cx = Math.max(0, x0 - mx), cy = Math.max(0, y0 - my), cw = Math.min(w, x1 + mx + 1) - cx, ch = Math.min(h, y1 + my + 1) - cy;
      if (cw < w * 0.97 || ch < h * 0.97) crop = `crop=${cw}:${ch}:${cx}:${cy}`;
    } else if (filtro) { aviso = 'Al quitar el fondo no quedó nada visible: revisa que la calavera no sea del mismo color que el fondo.'; filtro = ''; }
  }
  if (!filtro && !crop) return { fondoQuitado: false, recortado: false, aviso };
  const base = nombre.replace(/\.[^.]+$/, ''), tmp = path.join(AV_CAL, base + '.tmp.png'), dest = path.join(AV_CAL, base + '.png');
  const vf = [filtro, 'format=rgba', crop].filter(Boolean).join(',');
  const o = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', f, '-vf', vf, '-frames:v', '1', tmp]);
  if (o.status !== 0 || !fs.existsSync(tmp)) throw new Error('no pude guardar la imagen preparada');
  fs.mkdirSync(path.join(AV, 'originales'), { recursive: true });
  fs.renameSync(f, path.join(AV, 'originales', nombre.replace(/\.[^.]+$/, '') + '_' + Date.now() + path.extname(nombre)));
  fs.renameSync(tmp, dest);
  return { nombre: base + '.png', fondoQuitado: !!filtro, recortado: !!crop, aviso };
}
const radarEstado = { corriendo: false, ultimoIntento: 0, error: '' };
function correrRadar() {
  if (radarEstado.corriendo) return;
  const dir = path.join(GTA_DIR, '7_IDEAS'); fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'radar_config.json'))) { radarEstado.error = 'Falta radar_config.json'; return; }
  radarEstado.corriendo = true; radarEstado.ultimoIntento = Date.now(); radarEstado.error = '';
  const p = spawn(NODE, [path.join(SK, 'radar-youtube.mjs'), dir], { windowsHide: true });
  let err = ''; p.stderr.on('data', (d) => { err += d.toString(); });
  p.on('error', (e) => { radarEstado.corriendo = false; radarEstado.error = String(e); });
  p.on('close', (c) => { radarEstado.corriendo = false; if (c !== 0) radarEstado.error = err.slice(0, 300) || 'El radar terminó con error ' + c; });
}
function listarAvatar() {
  for (const d of [AV_CAL, AV_VID, VOZ_ENT, VOZ_LIM]) fs.mkdirSync(d, { recursive: true });
  const cfg = rj(AV_CFG, {});
  const ls = (d, re) => fs.readdirSync(d).filter((n) => re.test(n) && !/_original\.wav$/i.test(n)).map((n) => { const f = path.join(d, n), st = fs.statSync(f); return { nombre: n, ruta: f, mb: +(st.size / 1048576).toFixed(1), mod: st.mtimeMs }; }).sort((a, b) => b.mod - a.mod);
  const voces = [...ls(VOZ_LIM, EXT_VOZ).map((x) => ({ ...x, origen: 'limpia' })), ...ls(VOZ_ENT, EXT_VOZ).map((x) => ({ ...x, origen: 'entrada' }))].map((x) => ({ ...x, seg: Math.round(durDe(x.ruta)) }));
  return { carpeta: AV, carpetaVideos: AV_VID, carpetaCalaveras: AV_CAL, calaveras: ls(AV_CAL, EXT_IMG).map((x) => ({ ...x, cfg: { corte: 0.667, ancho: 0.38, modo: 'caja', ...(cfg[x.nombre] || {}), caja: { x: 0.3, y: 0.32, w: 0.4, h: 0.18, ...((cfg[x.nombre] || {}).caja || {}) } } })), voces, videos: ls(AV_VID, /\.(mp4|mov)$/i) };
}
// ---------- zooms automáticos (picos de volumen de TU voz y del juego, en el audio ya extraído) ----------
function autoZoom(w, partes) {
  const wav = path.join(w, 'audio.wav');
  if (!fs.existsSync(wav)) return [];
  const fd = fs.openSync(wav, 'r');
  const peaks = [];
  let off = 0;
  for (const x of partes) {
    const d = x.end - x.start, n = Math.floor(d * 4);
    const buf = Buffer.alloc(4000 * 2);
    for (let k = 0; k < n; k++) {
      const pos = 44 + Math.floor((x.start + k * 0.25) * 16000) * 2;
      const len = fs.readSync(fd, buf, 0, buf.length, pos);
      let s = 0, c = 0;
      for (let i = 0; i + 1 < len; i += 2) { const v = buf.readInt16LE(i) / 32768; s += v * v; c++; }
      peaks.push({ t: off + k * 0.25, v: c ? Math.sqrt(s / c) : 0 });
    }
    off += d;
  }
  fs.closeSync(fd);
  if (peaks.length < 8) return [];
  const m = peaks.reduce((a, b) => a + b.v, 0) / peaks.length;
  const sd = Math.sqrt(peaks.reduce((a, b) => a + (b.v - m) ** 2, 0) / peaks.length) || 1e-6;
  const cand = peaks.filter((p, i) => p.v >= (peaks[i - 1] ? peaks[i - 1].v : 0) && p.v >= (peaks[i + 1] ? peaks[i + 1].v : 0) && p.v > m + 0.8 * sd && p.t > 1 && p.t < off - 1.5).sort((a, b) => b.v - a.v);
  const N = Math.max(1, Math.min(5, Math.round(off / 14)));
  const sel = [];
  for (const c of cand) { if (sel.some((s) => Math.abs(s.t - c.t) < 5)) continue; sel.push(c); if (sel.length >= N) break; }
  return sel.sort((a, b) => a.t - b.t).map((s, i) => ({ t: +Math.max(0, s.t - 0.1).toFixed(1), amp: i === 0 ? 0.28 : 0.22 }));
}

// ---------- rutas ----------
async function api(req, res, u) {
  const q = u.searchParams;
  const ruta = u.pathname;
  if (req.method === 'GET' && ruta === '/api/directos') return json(res, 200, listarDirectos());
  if (req.method === 'GET' && ruta === '/api/estado') { const w = workPath(q.get('dir')); return w ? json(res, 200, estadoDe(w)) : json(res, 404, { error: 'no existe' }); }
  if (req.method === 'POST' && ruta === '/api/analizar') {
    const b = await body(req);
    const url = String(b.url || '').trim();
    if (!/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(url)) return json(res, 400, { error: 'Pega un link de YouTube (youtube.com o youtu.be).' });
    const j = lanzar('analizar', null, NODE, [path.join(SK, 'analizar-directo.mjs'), url], { titulo: 'Analizando el directo', estimado: 3000, destino: 'Directos: el directo aparece en la lista apenas se lee, y cuando termina sale el botón «Abrir tablero».' });
    return json(res, 200, { job: j.id });
  }
  if (req.method === 'POST' && ruta === '/api/reanalizar') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    const p0 = readProject(w);
    const j = lanzar('analizar', b.dir, NODE, [path.join(SK, 'analizar-directo.mjs'), w], { titulo: 'Reanudando el análisis de «' + ((p0.video && p0.video.title) || b.dir) + '»', estimado: 1500, destino: 'Directos: esa tarjeta va marcando cada paso; al final sale «Abrir tablero».' });
    return json(res, 200, { job: j.id });
  }
  if (req.method === 'GET' && ruta === '/api/jobs') return json(res, 200, [...jobs.values()].slice(-40).reverse().map(jobPub));
  if (req.method === 'POST' && ruta === '/api/abrir') {
    const b = await body(req); const p = path.resolve(String(b.ruta || ''));
    if (!p.toLowerCase().startsWith(path.resolve(GTA_DIR).toLowerCase()) || !fs.existsSync(p)) return json(res, 404, { error: 'No encuentro esa ruta.' });
    spawn('explorer.exe', [fs.statSync(p).isFile() ? '/select,' + p : p], { detached: true, stdio: 'ignore' }).unref();
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && ruta === '/api/voz') { return json(res, 200, listarVoz()); }
  if (req.method === 'POST' && ruta === '/api/voz/subir') {
    const r = await guardarSubida(req, VOZ_ENT, q.get('nombre'), EXT_VOZ, 3 * 1024 ** 3, 'Ese tipo de archivo no sirve: usa audio (mp3, wav, m4a…) o video (mp4, mov…).');
    return json(res, r.ok ? 200 : 400, r);
  }
  if (req.method === 'POST' && ruta === '/api/voz/limpiar') {
    const b = await body(req); const nombre = path.basename(String(b.archivo || ''));
    const f = path.join(VOZ_ENT, nombre);
    if (!nombre || !EXT_VOZ.test(nombre) || !fs.existsSync(f)) return json(res, 404, { error: 'No encuentro ese archivo en la carpeta de entrada.' });
    const nivel = NIVELES.includes(b.nivel) ? b.nivel : 'normal';
    const esVideo = /\.(mp4|mov)$/i.test(nombre); // video → mismo video con la voz limpia; audio → .wav
    fs.mkdirSync(VOZ_LIM, { recursive: true });
    const out = path.join(VOZ_LIM, `${nombre.replace(/\.[^.]+$/, '')}_limpia_${nivel}.${esVideo ? 'mp4' : 'wav'}`);
    const d = durDe(f);
    const j = lanzar('voz', null, NODE, [path.join(SK, 'voz-limpia.mjs'), '--entrada', f, '--salida', out, '--nivel', nivel, '--ab'],
      { titulo: `Limpiando la voz de «${nombre}» (nivel ${nivel})`, estimado: Math.round(d * 0.2) + 8, destino: 'Voz → «Mis grabaciones limpias». Tu archivo original no se toca.' });
    return json(res, 200, { job: j.id });
  }
  // ideas y guiones: Claude escribe 7_IDEAS\ideas.json; lo que el usuario decide (estado de cada idea) va aparte en ideas_estado.json para no pisar nada
  if (req.method === 'GET' && ruta === '/api/ideas') {
    const dir = path.join(GTA_DIR, '7_IDEAS');
    const d = rj(path.join(dir, 'ideas.json'), { ideas: [] });
    const est = rj(path.join(dir, 'ideas_estado.json'), {});
    return json(res, 200, { carpeta: dir, actualizado: d.actualizado || '', nota: d.nota || '', ideas: (d.ideas || []).map((i) => ({ ...i, estado: est[i.id] || 'idea' })) });
  }
  if (req.method === 'POST' && ruta === '/api/ideas/estado') {
    const b = await body(req);
    if (!['idea', 'grabar', 'grabada', 'publicada', 'descartada'].includes(b.estado) || !/^[\w-]{1,20}$/.test(String(b.id || ''))) return json(res, 400, { error: 'Estado no válido.' });
    const dir = path.join(GTA_DIR, '7_IDEAS'); fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, 'ideas_estado.json'); const est = rj(f, {}); est[b.id] = b.estado;
    fs.writeFileSync(f, JSON.stringify(est, null, 1), 'utf8');
    return json(res, 200, { ok: true });
  }
  if (req.method === 'GET' && ruta === '/api/avatar') return json(res, 200, listarAvatar());
  if (req.method === 'POST' && ruta === '/api/avatar/subir') {
    const r = await guardarSubida(req, AV_CAL, q.get('nombre'), EXT_IMG, 60 * 1048576, 'La calavera debe ser una imagen PNG, JPG o WEBP.');
    if (r.ok) { try { Object.assign(r, prepararCalavera(r.nombre, q.get('sincrop') === '1')); } catch (e) { r.aviso = 'No pude quitar el fondo ni recortar (' + e.message + '): se usa la imagen tal cual.'; } }
    return json(res, r.ok ? 200 : 400, r);
  }
  if (req.method === 'POST' && ruta === '/api/avatar/config') {
    const b = await body(req); const nombre = path.basename(String(b.nombre || ''));
    if (!EXT_IMG.test(nombre) || !fs.existsSync(path.join(AV_CAL, nombre))) return json(res, 404, { error: 'No encuentro esa calavera.' });
    const cfg = rj(AV_CFG, {}); const cl = (v, d, lo, hi) => Math.min(hi, Math.max(lo, Number.isFinite(+v) && v !== null && v !== '' ? +v : d)), c0 = b.caja || {};
    cfg[nombre] = { corte: cl(b.corte, 0.667, 0.2, 0.95), ancho: cl(b.ancho, 0.38, 0.1, 0.9), modo: b.modo === 'caja' ? 'caja' : 'linea', pose: b.pose !== undefined ? !!b.pose : !!(cfg[nombre] && cfg[nombre].pose), rol: ['base', 'inicio', 'final', 'normal'].includes(b.rol) ? b.rol : ((cfg[nombre] && cfg[nombre].rol) || 'normal'), caja: { x: cl(c0.x, 0.3, 0, 0.95), y: cl(c0.y, 0.6, 0, 0.95), w: cl(c0.w, 0.4, 0.05, 1), h: cl(c0.h, 0.25, 0.05, 1) } };
    fs.mkdirSync(AV, { recursive: true }); fs.writeFileSync(AV_CFG, JSON.stringify(cfg, null, 1), 'utf8');
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && ruta === '/api/avatar/crear') {
    const b = await body(req); const cal = path.basename(String(b.calavera || ''));
    const calP = path.join(AV_CAL, cal), usarPoses = !!b.poses;
    if (!usarPoses && (!EXT_IMG.test(cal) || !fs.existsSync(calP))) return json(res, 404, { error: 'Elige una calavera.' });
    const vozP = path.resolve(String(b.voz || ''));
    if (!vozP.toLowerCase().startsWith(path.resolve(VOZ).toLowerCase() + path.sep) || !fs.existsSync(vozP) || !EXT_VOZ.test(vozP)) return json(res, 404, { error: 'Elige una voz de la lista.' });
    const final = b.calidad === 'final', transp = b.fondo === 'transparente', verde = b.fondo === 'verde';
    const apertura = { poca: 0.07, normal: 0.10, mucha: 0.14 }[b.apertura] || 0.10; // con personaje (modo caja) la apertura es 4 × este valor × alto de la mandíbula
    const escala = { grande: 1, mas: 1.25, mediano: 0.75, chico: 0.5 }[b.tamano] || 1;
    const cfg = (rj(AV_CFG, {}))[cal] || { corte: 0.667, ancho: 0.38 };
    const cajaArgs = cfg.modo === 'caja' && cfg.caja ? ['--caja', [cfg.caja.x, cfg.caja.y, cfg.caja.w, cfg.caja.h].map((v) => (+v).toFixed(4)).join(',')] : [];
    const nombre = `${path.basename(vozP).replace(/\.[^.]+$/, '')}__${usarPoses ? 'poses' : cal.replace(/\.[^.]+$/, '')}_${final ? 'final' : 'preview'}${transp ? '_transparente' : verde ? '_fondo_verde' : ''}`.replace(/[<>:"/\\|?*]/g, '_');
    const out = path.join(AV_VID, nombre + (transp ? '.mov' : '.mp4'));
    const d = durDe(vozP);
    const est = Math.round(d * (transp ? (final ? 1.4 : 0.5) : final ? 0.3 : 0.12)) + 8; // medido en esta laptop: 33 s de voz → preview 3 s, final 10 s, transparente 40 s
    if (usarPoses) {
      // cambio de pose en las pausas de la voz: todas las calaveras marcadas como «pose» (con su caja de mandíbula y su papel)
      const todas = rj(AV_CFG, {});
      const lista = fs.readdirSync(AV_CAL).filter((n) => EXT_IMG.test(n) && todas[n] && todas[n].pose).map((n) => ({ imagen: path.join(AV_CAL, n), rol: todas[n].rol || 'normal', caja: todas[n].modo === 'caja' && todas[n].caja ? [todas[n].caja.x, todas[n].caja.y, todas[n].caja.w, todas[n].caja.h] : undefined }));
      if (lista.length < 2) return json(res, 400, { error: 'Marca al menos 2 calaveras como «pose» (en el editor de cada una) para cambiar de pose.' });
      const pj = path.join(os.tmpdir(), 'avatar_poses_' + Date.now() + '.json'); fs.writeFileSync(pj, JSON.stringify(lista));
      const estP = Math.round(d * (transp ? (final ? 1.6 : 0.6) : final ? 0.45 : 0.22)) + 8;
      const jp = lanzar('avatar', null, NODE, [path.join(SK, 'avatar-escenas.mjs'), '--audio', vozP, '--poses', pj, '--salida', out, '--calidad', final ? 'final' : 'preview', '--fondo', transp ? 'transparente' : verde ? '#00ff00' : 'oscuro', '--escala', String(escala), '--apertura', String(apertura)],
        { titulo: (final ? 'Avatar final' : 'Vista previa del avatar') + ' con cambio de pose, hablando con «' + path.basename(vozP) + '»', estimado: estP, destino: 'Avatar → «Mis videos del avatar»: sale con reproductor. Archivo: ' + out });
      return json(res, 200, { job: jp.id });
    }
    const args = [path.join(SK, 'avatar-habla.mjs'), '--audio', vozP, '--imagen', calP, '--salida', out, '--corte', String(cfg.corte), '--ancho', String(cfg.ancho), '--apertura', String(apertura), '--calidad', final ? 'final' : 'preview', '--fondo', transp ? 'transparente' : verde ? '#00ff00' : 'oscuro', '--escala', String(escala), ...cajaArgs];
    const j = lanzar('avatar', null, NODE, args, { titulo: (final ? 'Avatar final' : 'Vista previa del avatar') + ' hablando con «' + path.basename(vozP) + '»', estimado: est, destino: 'Avatar → «Mis videos del avatar»: sale con reproductor. Archivo: ' + out });
    return json(res, 200, { job: j.id });
  }
  // ---------- radar de virales: lo corre radar-youtube.mjs (sin Claude) cada hora mientras el panel está abierto y con el botón «Actualizar ahora» ----------
  if (req.method === 'GET' && ruta === '/api/radar') {
    const r = rj(path.join(GTA_DIR, '7_IDEAS', 'radar.json'), null);
    return json(res, 200, { radar: r, corriendo: radarEstado.corriendo, ultimoIntento: radarEstado.ultimoIntento, error: radarEstado.error, cadaMin: 60 });
  }
  if (req.method === 'POST' && ruta === '/api/radar/actualizar') { correrRadar(); return json(res, 200, { ok: true, corriendo: radarEstado.corriendo }); }
  // ---------- armar video: idea + tus imágenes por parte + tu voz + personaje (armar-video.mjs) ----------
  if (req.method === 'GET' && ruta === '/api/armar') {
    const id = String(q.get('idea') || 'libre'); if (!/^[\w-]{1,20}$/.test(id)) return json(res, 400, { error: 'Idea no válida.' });
    const base = path.join(VID9, id); for (const d of ['broll', 'salidas']) fs.mkdirSync(path.join(base, d), { recursive: true });
    const idea = id === 'libre' ? null : (rj(path.join(GTA_DIR, '7_IDEAS', 'ideas.json'), { ideas: [] }).ideas || []).find((x) => x.id === id) || null;
    const brollDe = (n) => { const f = fs.readdirSync(path.join(base, 'broll')).find((x) => new RegExp(`^parte_${n}\\.`).test(x)); return f ? { nombre: f, ruta: path.join(base, 'broll', f), tipo: /\.(mp4|mov|mkv|webm|m4v)$/i.test(f) ? 'video' : 'imagen' } : null; };
    const av = listarAvatar(), cfgAll = rj(AV_CFG, {});
    const ls = (d, re) => fs.readdirSync(d).filter((n) => re.test(n)).map((n) => { const f = path.join(d, n), st = fs.statSync(f); return { nombre: n, ruta: f, mb: +(st.size / 1048576).toFixed(1), mod: st.mtimeMs }; }).sort((a, b) => b.mod - a.mod);
    const hojaF = path.join(base, 'hoja_publicacion.md');
    const hojasDirectos = fs.existsSync(PUBLICAR_DIR) ? fs.readdirSync(PUBLICAR_DIR, { withFileTypes: true }).filter((x) => x.isDirectory() && fs.existsSync(path.join(PUBLICAR_DIR, x.name, 'hoja_publicacion.md'))).map((x) => ({ nombre: x.name, ruta: path.join(PUBLICAR_DIR, x.name, 'hoja_publicacion.md') })) : [];
    return json(res, 200, { idea: idea ? { id: idea.id, titulo: idea.titulo, duracion: idea.duracion } : null, carpeta: base,
      publicar: idea ? publicarDe(idea, lineasCredDe(id, idea)) : null, hoja: fs.existsSync(hojaF) ? hojaF : null, hojasDirectos, carpetaPublicar: PUBLICAR_DIR, logo: logoRuta(),
      cuenta: cfgLeer().cuenta, cierreSug: idea ? cierreDe(idea) : null,
      partes: idea ? (() => { const cx = ctxBroll(), cr = creditosDe(id); return idea.partes.map((p) => { const b = brollDe(p.n); return { n: p.n, etiqueta: p.etiqueta, texto: p.texto, sugerida: p.broll, broll: b, sug: sugerirParte(p, cx), credito: b && cr[p.n] ? cr[p.n] : null }; }); })() : [],
      voces: av.voces, referencias: (() => { const d = path.join(VID9, 'referencias'); fs.mkdirSync(d, { recursive: true }); return fs.readdirSync(d).filter((n) => /\.(mp4|mov|mkv|webm|m4v)$/i.test(n)).map((n) => { const f = path.join(d, n), st = fs.statSync(f); return { nombre: n, ruta: f, mb: +(st.size / 1048576).toFixed(1), mod: st.mtimeMs }; }).sort((a, b) => b.mod - a.mod); })(), carpetaReferencias: path.join(VID9, 'referencias'), poses: av.calaveras.filter((c) => c.cfg.pose).length, videos: ls(path.join(base, 'salidas'), /\.(mp4|mov)$/i).map((v) => { const pj = v.ruta.replace(/\.(mp4|mov)$/i, '_portada.jpg'); return { ...v, portada: fs.existsSync(pj) ? pj : null }; }), carpetaSalidas: path.join(base, 'salidas') });
  }
  if (req.method === 'POST' && ruta === '/api/armar/subir') {
    const id = String(q.get('idea') || ''), n = parseInt(q.get('parte'), 10);
    if (!/^[\w-]{1,20}$/.test(id) || !(n >= 1 && n <= 40)) { req.resume(); return json(res, 400, { error: 'Parte no válida.' }); }
    const dir = path.join(VID9, id, 'broll');
    const r = await guardarSubida(req, dir, q.get('nombre'), /\.(png|jpe?g|webp|bmp|mp4|mov|mkv|webm|m4v)$/i, 1024 ** 3, 'Sube una imagen (png, jpg, webp) o un video (mp4, mov).');
    if (!r.ok) return json(res, 400, r);
    const ext = path.extname(r.nombre).toLowerCase();
    for (const f of fs.readdirSync(dir)) if (new RegExp(`^parte_${n}\\.`).test(f)) fs.rmSync(path.join(dir, f), { force: true }); // reemplaza la anterior de esa parte
    creditoPon(id, n, null); // lo que sube el usuario es suyo: sin crédito de internet
    const destino = path.join(dir, `parte_${n}${ext}`);
    fs.renameSync(path.join(dir, r.nombre), destino);
    // que de verdad sea una imagen o un video: un archivo dañado dejaba el armado dando vueltas
    const chk = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', destino], { encoding: 'utf8', timeout: 30000 });
    if (chk.status !== 0 || !/^[1-9]\d*,[1-9]\d*/.test(String(chk.stdout).trim())) { fs.rmSync(destino, { force: true }); return json(res, 400, { error: 'Ese archivo no se puede leer como imagen o video (¿está dañado?). Prueba con otro.' }); }
    return json(res, 200, { ok: true, nombre: `parte_${n}${ext}`, original: r.nombre, mb: r.mb });
  }
  if (req.method === 'POST' && ruta === '/api/armar/referencia') {
    // un video con el estilo que quiere copiar (para que Claude lo analice: cortes, subtítulos, sonidos, ritmo)
    const r = await guardarSubida(req, path.join(VID9, 'referencias'), q.get('nombre'), /\.(mp4|mov|mkv|webm|m4v)$/i, 2 * 1024 ** 3, 'Sube un video (mp4, mov, webm…).');
    if (!r.ok) return json(res, 400, r);
    const f = path.join(VID9, 'referencias', r.nombre), chk = spawnSync(process.env.FFPROBE || 'ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', f], { encoding: 'utf8', timeout: 30000 });
    if (chk.status !== 0 || !/^[1-9]\d*,[1-9]\d*/.test(String(chk.stdout).trim())) { fs.rmSync(f, { force: true }); return json(res, 400, { error: 'Ese archivo no se puede leer como video (¿está dañado?).' }); }
    return json(res, 200, r);
  }
  if (req.method === 'POST' && ruta === '/api/armar/quitar') {
    const b = await body(req), id = String(b.idea || ''), n = parseInt(b.parte, 10);
    if (!/^[\w-]{1,20}$/.test(id) || !(n >= 1)) return json(res, 400, { error: 'Parte no válida.' });
    const dir = path.join(VID9, id, 'broll'); if (!fs.existsSync(dir)) return json(res, 200, { ok: true });
    try { for (const f of fs.readdirSync(dir)) if (new RegExp(`^parte_${n}\\.`).test(f)) fs.rmSync(path.join(dir, f), { force: true }); } // solo la copia que se subió al panel
    catch { return json(res, 200, { error: 'No pude quitarla ahora: el archivo está en uso (¿se está viendo su vista previa?). Espera unos segundos y vuelve a intentar.' }); }
    creditoPon(id, n, null);
    return json(res, 200, { ok: true });
  }
  // ---------- virales: los directos de GTA 6 más vistos (de otros) y los clips que Claude saca de ellos con la skill beyondgtaclips ----------
  if (req.method === 'GET' && ruta === '/api/virales') {
    const f = path.join(VIRALES, 'last_find.json'), d = rj(f, null);
    return json(res, 200, { ...bgcEstado(), carpeta: VIRALES, ultima: d ? { topic: d.topic, trends: d.trends || [], found: (d.found || []).slice(0, 20), actualizado: fs.statSync(f).mtimeMs } : null, clips: clipsVirales() });
  }
  if (req.method === 'POST' && ruta === '/api/virales/buscar') {
    const b = await body(req), cuando = ['24h', '48h', 'week'].includes(b.cuando) ? b.cuando : '48h', st = bgcEstado();
    if (!st.skill) return json(res, 200, { error: 'La skill beyondgtaclips no está instalada.' });
    if (!st.listo) return json(res, 200, { error: 'La skill todavía no terminó de prepararse (se hace una sola vez). Pídele a Claude que corra su «setup».' });
    fs.mkdirSync(VIRALES, { recursive: true });
    const j = lanzar('virales', null, 'python', [BGC, 'find', '--within', cuando, '--count', '8'], { env: { BEYONDGTACLIPS_HOME: VIRALES, PYTHONIOENCODING: 'utf-8' },
      titulo: 'Buscando los directos de GTA 6 más vistos (' + ({ '24h': 'últimas 24 horas', '48h': 'últimas 48 horas', week: 'última semana' })[cuando] + ')', estimado: 150, destino: 'Virales: la lista sale con vistas, edad, canal y por qué quedó arriba. No usa tu cuenta de YouTube.' });
    return json(res, 200, { job: j.id });
  }
  // ---------- logo del juego para el estilo «Corto» (opcional) ----------
  if (req.method === 'POST' && ruta === '/api/armar/logo') {
    const r = await guardarSubida(req, RECURSOS, q.get('nombre'), /\.(png|webp|jpe?g)$/i, 20 * 1048576, 'Sube el logo como imagen (png con fondo transparente es lo mejor).');
    if (!r.ok) return json(res, 400, r);
    const tmpF = path.join(RECURSOS, r.nombre);
    if (!legibleMedia(tmpF)) { fs.rmSync(tmpF, { force: true }); return json(res, 400, { error: 'Esa imagen no se puede leer (¿está dañada?).' }); }
    for (const f of fs.readdirSync(RECURSOS)) if (/^logo_juego\./i.test(f)) fs.rmSync(path.join(RECURSOS, f), { force: true });
    fs.renameSync(tmpF, path.join(RECURSOS, 'logo_juego' + path.extname(r.nombre).toLowerCase()));
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && ruta === '/api/armar/logo-libre') {
    // baja de Wikimedia Commons el logo de GTA VI con licencia libre (dominio público); solo cuando el usuario pulsa el botón
    try {
      const l = (await buscarCommons('Grand Theft Auto VI logo', 12)).filter((x) => /logo/i.test(x.titulo) && !x.requiereCredito);
      const x = l.find((y) => /gradient/i.test(y.titulo)) || l[0];
      if (!x) return json(res, 200, { error: 'No encontré un logo libre en Wikimedia Commons. Sube tu propio logo.' });
      fs.mkdirSync(RECURSOS, { recursive: true });
      const f = await descargarImagen(x.url, path.join(RECURSOS, '_logo_nuevo'));
      if (!legibleMedia(f)) { fs.rmSync(f, { force: true }); return json(res, 200, { error: 'El logo que bajé no se puede leer. Sube el tuyo.' }); }
      for (const g of fs.readdirSync(RECURSOS)) if (/^logo_juego\./i.test(g)) fs.rmSync(path.join(RECURSOS, g), { force: true });
      fs.renameSync(f, path.join(RECURSOS, 'logo_juego' + path.extname(f)));
      return json(res, 200, { ok: true, titulo: x.titulo, licencia: x.licencia, pagina: x.pagina });
    } catch (e) { return json(res, 200, { error: 'No pude bajar el logo: ' + String(e.message || e).slice(0, 120) }); }
  }
  if (req.method === 'POST' && ruta === '/api/armar/logo-quitar') {
    try { for (const f of fs.existsSync(RECURSOS) ? fs.readdirSync(RECURSOS) : []) if (/^logo_juego\./i.test(f)) fs.rmSync(path.join(RECURSOS, f), { force: true }); } catch { return json(res, 200, { error: 'No pude quitar el logo ahora (¿está en uso?).' }); }
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && ruta === '/api/armar/hoja') {
    const b = await body(req), id = String(b.idea || ''), idea = /^[\w-]{1,20}$/.test(id) && id !== 'libre' ? ideasTodas().find((x) => x.id === id) : null;
    if (!idea) return json(res, 404, { error: 'Elige una idea para armar su hoja.' });
    return json(res, 200, { ok: true, ruta: escribirHoja(id, idea) });
  }
  // ---------- b-roll automático: buscar en internet (licencia libre) y en tus directos ----------
  if (req.method === 'GET' && ruta === '/api/broll/buscar') {
    const texto = String(q.get('q') || '').trim().slice(0, 100);
    if (!texto) return json(res, 400, { error: 'Escribe qué quieres mostrar (por ejemplo: mando).' });
    const cx = ctxBroll(), g = cx.glosario.find((x) => x.re.test(sinAcentos(texto)));
    const en = String(q.get('en') || '').trim().slice(0, 100) || (g && g.en && g.en[0]) || texto;
    let claves = String(q.get('claves') || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
    if (!claves.length) claves = g && g.dir && g.dir.length ? g.dir : sinAcentos(texto).split(/\s+/).filter((w) => w.length >= 4);
    const quiereNet = q.get('internet') !== '0', quiereDir = q.get('directos') !== '0';
    const [net, dir] = await Promise.all([
      quiereNet ? buscarCommons(en, 8).then((r) => ({ r })).catch((e) => ({ err: /fetch failed|ENOTFOUND|timeout|abort/i.test(String(e)) ? 'No pude conectarme a internet ahora.' : 'Commons no respondió: ' + String(e.message || e).slice(0, 80) })) : { r: null },
      quiereDir ? Promise.resolve(buscarDirectos(claves, listarFuentes())) : Promise.resolve(null)]);
    return json(res, 200, { interpretado: en, claves, internet: net.r, errorInternet: net.err || null,
      directos: dir ? { total: dir.total || 0, sinVideo: dir.sinVideo || 0, hits: dir.hits.map((h) => ({ ...h, t0: Math.max(0, Math.round((h.t - 1) * 10) / 10), cuadro: '/api/broll/cuadro?dir=' + encodeURIComponent(h.dir) + '&t=' + Math.round(h.t + 1.5) })) } : null });
  }
  if (req.method === 'GET' && ruta === '/api/broll/cuadro') {
    // un cuadro (recorte vertical sin tu cámara) del directo en ese segundo, para mostrar la miniatura
    const f = listarFuentes().find((x) => x.dir === q.get('dir') && x.video), t = Math.max(0, Math.min(86400, Math.round(+q.get('t') || 0)));
    if (!f) { res.writeHead(404); return res.end('no'); }
    const out = path.join(VID9, '_cache_broll', f.dir.replace(/[^\w-]/g, '_').slice(0, 40) + '_' + t + '.jpg');
    const ok = await cuadroDirecto(f, t, out);
    if (!ok) { res.writeHead(404); return res.end('no'); }
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' }); return fs.createReadStream(out).pipe(res);
  }
  if (req.method === 'POST' && ruta === '/api/broll/usar') {
    // baja la imagen de internet que el usuario eligió (solo Wikimedia Commons) y la deja como b-roll de esa parte, guardando su crédito
    const b = await body(req), id = String(b.idea || ''), n = parseInt(b.parte, 10);
    if (!/^[\w-]{1,20}$/.test(id) || id === 'libre' || !(n >= 1 && n <= 40)) return json(res, 400, { error: 'Parte no válida.' });
    const dir = path.join(VID9, id, 'broll'); fs.mkdirSync(dir, { recursive: true });
    let nuevo;
    try { nuevo = await descargarImagen(String(b.url || ''), path.join(dir, '_nuevo_' + n)); } catch (e) { return json(res, 400, { error: String(e.message || e) }); }
    if (!legibleMedia(nuevo)) { fs.rmSync(nuevo, { force: true }); return json(res, 400, { error: 'La imagen que bajé no se puede leer. Prueba con otra.' }); }
    sinBroll(dir, n);
    fs.renameSync(nuevo, path.join(dir, `parte_${n}${path.extname(nuevo)}`));
    const c = { titulo: String(b.titulo || '').slice(0, 120), autor: String(b.autor || 'autor desconocido').slice(0, 80), licencia: String(b.licencia || 'sin dato').slice(0, 40), pagina: String(b.pagina || '').slice(0, 300), fuente: 'Wikimedia Commons', requiere: b.requiereCredito !== false };
    creditoPon(id, n, c);
    return json(res, 200, { ok: true, credito: c });
  }
  // ---------- b-roll de OTROS videos de YouTube (licencia Creative Commons; los de licencia normal solo si el usuario lo confirma) ----------
  if (req.method === 'GET' && ruta === '/api/broll/youtube') {
    const texto = String(q.get('q') || '').trim().slice(0, 100);
    if (!texto) return json(res, 400, { error: 'Escribe qué quieres mostrar.' });
    try { return json(res, 200, { consulta: texto, videos: await buscarYoutube(texto, { otros: q.get('otros') === '1', max: 8 }) }); }
    catch (e) { return json(res, 200, { consulta: texto, videos: [], error: /fetch failed|ENOTFOUND|timeout|abort/i.test(String(e)) ? 'No pude conectarme a YouTube ahora.' : String(e.message || e).slice(0, 120) }); }
  }
  if (req.method === 'GET' && ruta === '/api/broll/youtube-momentos') {
    const id = String(q.get('id') || ''); if (!ID_OK.test(id)) return json(res, 400, { error: 'Video no válido.' });
    try {
      const info = await infoVideo(id);
      // palabras: las del cliente + las de lo que se escribió (en español y en inglés, para videos en inglés)
      const claves = [...new Set([...String(q.get('claves') || '').split(',').map((x) => x.trim()).filter(Boolean), ...clavesExtra(String(q.get('q') || ''))])].slice(0, 20);
      const m = claves.length ? await momentosYoutube(id, claves, { info }) : { hits: [], sinSubs: !pistaSubs(info) };
      // lo transcrito del audio (si ya se escuchó el video): sirve cuando no hay subtítulos o YouTube no dejó bajarlos
      let trans = { hecha: false };
      if (fs.existsSync(transF(id))) {
        const T = rj(transF(id), {}) || {}; trans = { hecha: true, hasta: T.hasta, idioma: T.idioma, frases: (T.segments || []).length };
        if (!m.hits.length && claves.length) m.hits = buscarEnSegmentos((T.segments || []).map((s) => ({ t: s.t0, texto: s.texto })), claves, 6, 'audio');
      }
      const hasta = Math.min(info.duracion || 0, 1800);
      // además de lo anterior, SIEMPRE van las capturas del video (hojas de miniaturas de YouTube) para elegir mirando: así no se pierde ningún video
      return json(res, 200, { ...m, trans, necesitaTrans: !trans.hecha && !idiomaOtro(info) && !!(m.sinSubs || m.errorSubs), idioma: info.idioma, idiomaOtro: idiomaOtro(info), transEst: 15 + Math.round(hasta * 0.17), transHasta: hasta, duracion: info.duracion, cc: info.cc, licencia: info.licencia, canal: info.canal, titulo: info.titulo, tira: info.tira,
        respaldo: info.tira ? null : [0.25, 0.5, 0.75].map((f, k) => ({ t: Math.round(info.duracion * f), thumb: `https://i.ytimg.com/vi/${id}/${k + 1}.jpg` })) });
    } catch (e) { return json(res, 200, { error: String(e.message || e).slice(0, 200), hits: [] }); } // error del VIDEO (no se pudo leer); un fallo de subtítulos NO llega aquí
  }
  if (req.method === 'POST' && ruta === '/api/broll/transcribir') {
    // «escucha» el video (solo su audio) con Whisper y guarda las frases con su tiempo; sirve para videos sin subtítulos
    const b = await body(req), vid = String(b.id || '');
    if (!ID_OK.test(vid)) return json(res, 400, { error: 'Video no válido.' });
    let info; try { info = await infoVideo(vid); } catch (e) { return json(res, 500, { error: String(e.message || e) }); }
    if (info.vivo) return json(res, 400, { error: 'Ese video es un directo en vivo: elige otro.' });
    if (fs.existsSync(transF(vid))) return json(res, 200, { cache: true });
    const hasta = Math.min(info.duracion || 600, 1800), est = 15 + Math.round(hasta * 0.17); // medido: 8 min con voz → 91 s (bajar audio + Whisper small en CPU)
    fs.mkdirSync(TRANS_DIR, { recursive: true });
    const j = lanzar('transcribir', null, NODE, [path.join(SK, 'transcribir-youtube.mjs'), '--id', vid, '--salida', transF(vid), '--hasta', String(hasta)],
      { titulo: 'Escuchando «' + String(info.titulo || '').slice(0, 38) + '» para encontrar los momentos', estimado: est, destino: 'Armar video → parte → «📺 De otros videos de YouTube» → «Ver capturas»: salen los momentos donde se dice la palabra' + (info.duracion > 1800 ? ' (solo los primeros 30 min del video).' : '.'), extra: { id: vid } });
    return json(res, 200, { job: j.id, hasta, est });
  }
  if (req.method === 'POST' && ruta === '/api/broll/usar-youtube') {
    const b = await body(req), id = String(b.idea || ''), n = parseInt(b.parte, 10), vid = String(b.id || ''), d = Math.min(10, Math.max(3, +b.dur || 6));
    if (!/^[\w-]{1,20}$/.test(id) || id === 'libre' || !(n >= 1 && n <= 40) || !ID_OK.test(vid)) return json(res, 400, { error: 'Parte o video no válidos.' });
    let info; try { info = await infoVideo(vid); } catch (e) { return json(res, 500, { error: String(e.message || e) }); }
    if (info.vivo) return json(res, 400, { error: 'Ese video es un directo en vivo: elige otro.' });
    if (!info.cc && b.acepto !== true) return json(res, 403, { error: 'Ese video no tiene licencia Creative Commons. Para usarlo hay que confirmar que asumes el riesgo.' });
    const t0 = Math.max(0, Math.min(+b.t0 || 0, Math.max(0, info.duracion - d))), dir = path.join(VID9, id, 'broll'), tmp = path.join(dir, `_nuevo_${n}.mp4`);
    fs.mkdirSync(dir, { recursive: true });
    try { await cortarYoutube(vid, t0, d, tmp); } catch (e) { return json(res, 500, { error: String(e.message || e) }); }
    if (!legibleMedia(tmp)) { fs.rmSync(tmp, { force: true }); return json(res, 500, { error: 'El clip salió dañado. Prueba con otro momento.' }); }
    sinBroll(dir, n); fs.renameSync(tmp, path.join(dir, `parte_${n}.mp4`));
    const c = { tipo: 'clip', titulo: String(info.titulo || '').slice(0, 120), autor: String(info.canal || 'canal desconocido').slice(0, 80), licencia: info.cc ? 'CC BY' : 'Licencia estándar de YouTube (otro creador)', pagina: `https://youtu.be/${vid}?t=${Math.floor(t0)}`, fuente: 'YouTube', requiere: true };
    creditoPon(id, n, c);
    return json(res, 200, { ok: true, credito: c, segundos: d });
  }
  // ---------- reconocimiento de imágenes: «mirar» las capturas de un video de YouTube y marcar las que muestran lo pedido (CLIP en el CPU) ----------
  if (req.method === 'POST' && ruta === '/api/broll/clip') {
    const b = await body(req), vid = String(b.id || ''), texto = String(b.texto || '').trim().slice(0, 80);
    if (!ID_OK.test(vid)) return json(res, 400, { error: 'Video no válido.' });
    if (!texto) return json(res, 400, { error: 'Escribe qué quieres que busque en las capturas (por ejemplo: helicóptero).' });
    const frases = clipFrasesDe(texto, String(b.en || '').slice(0, 80), cargarGlosario());
    if (!frases.length) return json(res, 200, { error: 'No sé cómo buscar «' + texto + '» en imágenes. Escríbelo en inglés (por ejemplo: helicopter, boat, map).' });
    if (!fs.existsSync(path.join(GTA_DIR, 'herramientas', 'modelos', 'clip', 'onnx', 'vision_model_quantized.onnx'))) return json(res, 200, { error: 'Falta instalar el modelo de reconocimiento de imágenes.' });
    let info; try { info = await infoVideo(vid); } catch (e) { return json(res, 500, { error: String(e.message || e) }); }
    if (!info.tira || !info.tira.det) return json(res, 200, { error: 'YouTube todavía no publicó las capturas de este video: elige mirando a mano.' });
    const key = vid + '__' + crypto.createHash('sha1').update(frases.join('|').toLowerCase()).digest('hex').slice(0, 10);
    const dirC = path.join(VID9, '_cache_broll', 'clip'), out = path.join(dirC, key + '.json');
    if (fs.existsSync(out)) return json(res, 200, { cache: true, key, frases }); // ya se había mirado ese video con esas frases
    fs.mkdirSync(dirC, { recursive: true });
    const D = info.tira.det, tf = path.join(dirC, key + '_tira.json'); fs.writeFileSync(tf, JSON.stringify({ w: D.w, h: D.h, rows: D.rows, cols: D.cols, fps: D.fps, total: D.total, frag: D.frag }));
    const n = Math.min(300, D.total), est = 10 + Math.round(n * 0.14) + Math.round(D.frag.length * 0.3);
    const j = lanzar('clip', null, NODE, [path.join(SK, 'clip-youtube.mjs'), '--tira', tf, '--frases', JSON.stringify(frases), '--salida', out],
      { titulo: 'Mirando «' + info.titulo.slice(0, 38) + '» para encontrar «' + texto + '»', estimado: est, destino: 'Armar video → parte → «📺 De otros videos de YouTube» → «Ver capturas»: las capturas que se parecen salen marcadas con su porcentaje.', extra: { key }, onClose: () => { try { fs.rmSync(tf, { force: true }); } catch { /* temporal */ } } });
    return json(res, 200, { job: j.id, key, frases });
  }
  if (req.method === 'GET' && ruta === '/api/broll/clip-resultado') {
    const key = String(q.get('key') || ''); if (!/^[\w-]{11}__[0-9a-f]{10}$/.test(key)) return json(res, 400, { error: 'Resultado no válido.' });
    const f = path.join(VID9, '_cache_broll', 'clip', key + '.json');
    return fs.existsSync(f) ? json(res, 200, rj(f, {})) : json(res, 404, { error: 'Todavía no hay resultado.' });
  }
  if (req.method === 'POST' && ruta === '/api/broll/usar-directo') {
    // corta un clip vertical de tu directo (sin tu cámara) y lo deja como b-roll de esa parte
    const b = await body(req), id = String(b.idea || ''), n = parseInt(b.parte, 10), t0 = Math.max(0, +b.t0 || 0), d = Math.min(10, Math.max(3, +b.dur || 6));
    if (!/^[\w-]{1,20}$/.test(id) || id === 'libre' || !(n >= 1 && n <= 40)) return json(res, 400, { error: 'Parte no válida.' });
    const f = listarFuentes().find((x) => x.dir === b.dir && x.video);
    if (!f) return json(res, 404, { error: 'No encuentro el video de ese directo en tu disco.' });
    const dir = path.join(VID9, id, 'broll'), tmp = path.join(dir, `_nuevo_${n}.mp4`);
    try { await cortarDirecto(f, t0, d, tmp); } catch (e) { return json(res, 500, { error: String(e.message || e) }); }
    if (!legibleMedia(tmp)) { fs.rmSync(tmp, { force: true }); return json(res, 500, { error: 'El clip salió dañado. Prueba con otro momento.' }); }
    sinBroll(dir, n); fs.renameSync(tmp, path.join(dir, `parte_${n}.mp4`)); creditoPon(id, n, null);
    return json(res, 200, { ok: true, segundos: d });
  }
  if (req.method === 'POST' && ruta === '/api/armar/crear') {
    const b = await body(req), id = /^[\w-]{1,20}$/.test(String(b.idea || '')) ? String(b.idea) : 'libre';
    const idea = id === 'libre' ? null : (rj(path.join(GTA_DIR, '7_IDEAS', 'ideas.json'), { ideas: [] }).ideas || []).find((x) => x.id === id) || null;
    const vozP = path.resolve(String(b.voz || ''));
    if (!vozP.toLowerCase().startsWith(path.resolve(VOZ).toLowerCase() + path.sep) || !fs.existsSync(vozP) || !EXT_VOZ.test(vozP)) return json(res, 404, { error: 'Elige tu voz de la lista.' });
    const base = path.join(VID9, idea ? id : 'libre'); for (const d of ['broll', 'salidas', 'trabajo']) fs.mkdirSync(path.join(base, d), { recursive: true });
    const brollDe = (n) => { const f = fs.readdirSync(path.join(base, 'broll')).find((x) => new RegExp(`^parte_${n}\\.`).test(x)); return f ? path.join(base, 'broll', f) : null; };
    const cfgAll = rj(AV_CFG, {});
    let poses = fs.readdirSync(AV_CAL).filter((n) => EXT_IMG.test(n) && cfgAll[n] && cfgAll[n].pose).map((n) => ({ imagen: path.join(AV_CAL, n), rol: cfgAll[n].rol || 'normal', caja: cfgAll[n].modo === 'caja' && cfgAll[n].caja ? [cfgAll[n].caja.x, cfgAll[n].caja.y, cfgAll[n].caja.w, cfgAll[n].caja.h] : undefined }));
    if (!poses.length) return json(res, 400, { error: 'Primero marca tus calaveras como «pose» en Avatar (al menos la de frente).' });
    if (b.poses === false || poses.length < 2) poses = [poses.find((p) => p.rol === 'base') || poses[0]]; // una sola imagen
    const final = b.calidad === 'final';
    const apertura = { poca: 0.07, normal: 0.10, mucha: 0.14 }[b.apertura] || 0.10, estilo = b.estilo === 'simple' ? 'simple' : b.estilo === 'short' ? 'short' : 'blooby';
    // en el estilo Blooby el personaje es más chico para que quepan la tarjeta de imagen y los subtítulos; «mediano» = 62 % del ancho. En el estilo Corto es aún más chico: la franja de juego llega hasta su cabeza
    const escala = (estilo === 'blooby' ? { grande: 0.72, mas: 0.9, mediano: 0.62, chico: 0.5 } : estilo === 'short' ? { grande: 0.62, mas: 0.72, mediano: 0.5, chico: 0.42 } : { grande: 1, mas: 1.25, mediano: 0.75, chico: 0.5 })[b.tamano] || (estilo === 'blooby' ? 0.62 : estilo === 'short' ? 0.5 : 1);
    const cred = creditosDe(id), lineasCred = [];
    const partes = idea ? idea.partes.map((p) => { const bl = brollDe(p.n), c = bl ? cred[p.n] : null; if (c) lineasCred.push(`Parte ${p.n} (${p.etiqueta}): ${creditoLargoDe(c)}`); return { n: p.n, etiqueta: p.etiqueta, chip: p.chip, tags: p.tags, flechas: p.flechas, texto: String(p.texto).replace(/⚠\s*\[[^\]]*\]/g, '').trim(), broll: bl, creditoVideo: creditoVideoDe(c) }; }) : [];
    if (lineasCred.length) { try { fs.writeFileSync(path.join(base, 'creditos.txt'), 'Créditos de las imágenes y clips (pégalos en la descripción del video):\r\n\r\n' + lineasCred.join('\r\n') + '\r\n', 'utf8'); } catch { /* el txt es un extra */ } }
    const nombre = `${path.basename(vozP).replace(/\.[^.]+$/, '')}_${final ? 'final' : 'preview'}`.replace(/[<>:"/\\|?*]/g, '_');
    const out = path.join(base, 'salidas', nombre + '.mp4');
    const plan = { voz: vozP, salida: out, trabajo: path.join(base, 'trabajo'), calidad: final ? 'final' : 'preview', estilo, logo: estilo === 'short' && b.logo !== false ? logoRuta() : null, hook: idea && idea.hook, credito: b.credito, partes, poses, subs: b.subs !== false, sfx: b.sfx !== false, flash: b.flash !== false, escala, apertura,
      acortarPausas: b.acortar === true, musica: /^[a-z0-9-]{3,24}$/i.test(String(b.musica || '')) ? String(b.musica) : 'sin', musicaDb: Math.max(-40, Math.min(-12, +b.musicaDb || -22)), sfxNivel: ['sutil', 'normal'].includes(b.sfxNivel) ? b.sfxNivel : 'normal',
      cierre: b.cierre && String(b.cierre.palabra || '').trim() ? { palabra: String(b.cierre.palabra).trim().slice(0, 14), texto: String(b.cierre.texto || '').trim().slice(0, 44), nombre: String(b.cierre.nombre || cfgLeer().cuenta || '').trim().slice(0, 28) } : null };
    const pf = path.join(base, 'trabajo', 'plan.json'); fs.writeFileSync(pf, JSON.stringify(plan, null, 1));
    const d = durDe(vozP), hayCache = fs.readdirSync(path.join(base, 'trabajo')).some((f) => /^palabras_/.test(f));
    const musNueva = plan.musica !== 'sin' && !fs.existsSync(path.join(GTA_DIR, 'herramientas', 'audio', 'cache', plan.musica + '_60.wav')); // la 1.ª vez que se usa una música hay que componerla (~1 min)
    const est = (hayCache ? 4 : 24) + 12 + Math.round(d * (final ? 0.85 : 0.75)) + 8 + (musNueva ? 70 : 0); // medido: 33 s de voz → 38 s con la transcripción ya guardada (preview y final casi igual: pesa más el número de escenas)
    const j = lanzar('armar', null, NODE, [path.join(SK, 'armar-video.mjs'), '--plan', pf], { titulo: (final ? 'Video final' : 'Vista previa del video') + (idea ? ' de «' + idea.titulo + '»' : ' (solo mi voz)'), estimado: est, destino: 'Armar video → «Mis videos armados»: sale con reproductor. Archivo: ' + out + (idea ? '. Los títulos y hashtags para publicar están más abajo, en «Para publicar».' : ''),
      onClose: (jj, code) => { if (code === 0 && idea) { try { escribirHoja(id, idea); } catch { /* la hoja es un extra */ } } } });
    return json(res, 200, { job: j.id });
  }  if (req.method === 'GET' && ruta === '/api/job') { const j = jobs.get(q.get('id')); return j ? json(res, 200, jobPub(j)) : json(res, 404, { error: 'no existe' }); }
  if (req.method === 'GET' && ruta === '/api/tablero') {
    const w = workPath(q.get('dir'));
    if (!w) return json(res, 404, { error: 'no existe' });
    const info = rj(path.join(w, 'tablero_candidatos', 'tablero_info.json'), []);
    const sug = rj(path.join(w, 'sugerencias.json'), []);
    const p = readProject(w);
    const usados = clipsDe(w, p).flatMap((c) => c.partes.map((x) => ({ id: c.id, ...x })));
    return json(res, 200, { dir: q.get('dir'), tarjetas: info.map((c) => ({ ...c, imagen: '/f?p=' + encodeURIComponent(path.join(w, 'tablero_candidatos', c.imagenTarjeta)), sugerencia: sug.find((s) => s.n === c.n) || null, usadoEn: [...new Set(usados.filter((x) => x.end > c.start - 8 && x.start < c.start + 32).map((x) => x.id))] })), sugerencias: sug.length });
  }
  if (req.method === 'GET' && ruta === '/api/clips') {
    const w = workPath(q.get('dir'));
    if (!w) return json(res, 404, { error: 'no existe' });
    const p = readProject(w);
    const f = (p.name && finalesDe(p.name)) || [];
    return json(res, 200, { dir: q.get('dir'), clips: clipsDe(w, p), finales: f, camRect: (p.style && p.style.camRect) || null, subsJuego: !!(p.style && p.style.subsJuego) });
  }
  if (req.method === 'POST' && ruta === '/api/clip') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    const partes = (b.partes || []).map((x) => ({ start: +x.start, end: +x.end })).filter((x) => x.end > x.start + 0.5);
    if (!partes.length) return json(res, 400, { error: 'El clip necesita al menos una escena con inicio y fin.' });
    const p = readProject(w);
    let c = b.id ? p.clips.find((x) => x.id === b.id) : null;
    if (!c) { const n = Math.max(0, ...p.clips.map((x) => +String(x.id).replace(/\D/g, '') || 0)) + 1; c = { id: 'c' + n, keep: true, layout: 'split' }; p.clips.push(c); }
    c.title = String(b.titulo || 'Clip nuevo').slice(0, 120); c.partes = partes; c.start = partes[0].start; c.end = partes[partes.length - 1].end; c.keep = true;
    if (typeof b.cropX === 'number') c.cropX = Math.min(1, Math.max(0, b.cropX));
    if (typeof b.cropXs === 'number') c.cropXs = Math.min(1, Math.max(0, b.cropXs));
    if (Array.isArray(b.zoomN)) c.zoomN = b.zoomN.map((z) => ({ t: +z.t, amp: Math.min(0.45, +z.amp || 0.22) })).filter((z) => z.t >= 0);
    if (Array.isArray(b.subsJuegoEv)) { c.subsJuegoEv = b.subsJuegoEv.map((z) => ({ s: +z.s, e: +z.e, text: String(z.text || '').trim() })).filter((z) => z.text && z.e > z.s); c.subsJuegoRevisar = !!b.subsRevisar; }
    writeProject(w, p);
    return json(res, 200, { ok: true, id: c.id });
  }
  if (req.method === 'POST' && ruta === '/api/clip/borrar') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    const p = readProject(w); const c = p.clips.find((x) => x.id === b.id);
    if (c) { c.keep = false; writeProject(w, p); }
    return json(res, 200, { ok: true });
  }
  if (req.method === 'POST' && ruta === '/api/autozoom') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    return json(res, 200, { zoomN: autoZoom(w, (b.partes || []).map((x) => ({ start: +x.start, end: +x.end }))) });
  }
  if (req.method === 'POST' && ruta === '/api/ocrsubs') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    const pc = readProject(w); const cc = (pc.clips || []).find((x) => x.id === b.clip);
    const j = lanzar('ocrsubs', b.dir, NODE, [path.join(SK, 'ocr-subs-clip.mjs'), w, b.clip], { extra: { clip: b.clip }, titulo: 'Leyendo los subtítulos del juego de «' + (cc ? cc.title : b.clip) + '»', estimado: 15, destino: 'Clips → «' + (cc ? cc.title : b.clip) + '» → recuadro «Subtítulos del juego en neón» (revísalos antes del final).' });
    return json(res, 200, { job: j.id });
  }
  if (req.method === 'POST' && ruta === '/api/render') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    const p = readProject(w);
    const c = p.clips.find((x) => x.id === b.clip && x.keep !== false);
    if (!c) return json(res, 404, { error: 'no existe ese clip' });
    const final = b.calidad === 'final';
    const args = [path.join(SK, 'estilo-nuevo.mjs'), w, '--clip', c.id, '--calidad', final ? 'final' : 'preview'];
    if (b.sincara !== false) args.push('--sincara');
    if (final) {
      const num = String(c.id).replace(/\D/g, '').padStart(2, '0');
      const sc = b.sincara !== false;
      const out = path.join(DIRS.tiktok, p.name, sc ? 'sin_cara' : '', `${num}_${slugify(c.title)}${sc ? '_sin_cara' : ''}.mp4`);
      args.push('--salida', out);
    }
    const dClip = (c.partes && c.partes.length ? c.partes : [{ start: c.start, end: c.end }]).reduce((s, x) => s + x.end - x.start, 0);
    const sc2 = b.sincara !== false;
    const est = final ? Math.round(dClip * (sc2 ? 2.6 : 1.2)) + 10 : Math.round(dClip * (sc2 ? 1.0 : 0.45)) + 8; // medido en esta laptop
    const finalOut = final ? args[args.indexOf('--salida') + 1] : null;
    const j = lanzar('render', b.dir, NODE, args, { extra: { clip: c.id, calidad: b.calidad, sincara: sc2 }, estimado: est,
      titulo: (final ? 'Render final' : 'Vista previa') + ' de «' + c.title + '» (' + (sc2 ? 'sin tu cara' : 'con tu cámara') + ')',
      destino: final ? 'Se guarda en: ' + finalOut + '  ·  también en Clips → «' + c.title + '» → Finales.' : 'Clips → «' + c.title + '» → recuadro «Vista previa» (y en el carrusel de Inicio).' });
    return json(res, 200, { job: j.id });
  }
  if (req.method === 'GET' && ruta === '/api/frame') {
    const w = workPath(q.get('dir'));
    const f = w && path.join(w, 'fuente_completa.mp4');
    if (!f || !fs.existsSync(f)) return json(res, 404, { error: 'no hay video' });
    // cuadro guardado en disco (panel_cache) y sacado SIN bloquear el servidor
    const tt = Math.round(+q.get('t') || 60), ww = Math.min(1920, +q.get('w') || 960);
    const cdir = path.join(w, 'panel_cache'); fs.mkdirSync(cdir, { recursive: true });
    const cf = path.join(cdir, `f_${tt}_${ww}.jpg`);
    if (!fs.existsSync(cf)) {
      await new Promise((resolve) => { const pr = spawn(FFMPEG, ['-y', '-v', 'error', '-ss', String(tt), '-i', f, '-frames:v', '1', '-vf', `scale=${ww}:-2`, '-q:v', '4', cf], { windowsHide: true }); pr.on('error', resolve); pr.on('close', resolve); });
    }
    if (!fs.existsSync(cf)) return json(res, 500, { error: 'ffmpeg falló' });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' }); return fs.createReadStream(cf).pipe(res);
  }
  if (req.method === 'GET' && ruta === '/api/config') return json(res, 200, { ...cfgLeer(), logo: !!logoArchivo() });
  if (req.method === 'POST' && ruta === '/api/config') {
    const b = await body(req); const c = cfgLeer();
    if (typeof b.nombre === 'string' && b.nombre.trim()) c.nombre = b.nombre.trim().slice(0, 40);
    if (['cristal', 'granate', 'neon'].includes(b.tema)) c.tema = b.tema;
    if (typeof b.cuenta === 'string') { const q2 = b.cuenta.trim(); if (!q2) c.cuenta = ''; else if (/^@?[\w.]{1,28}$/.test(q2)) c.cuenta = q2.startsWith('@') ? q2 : '@' + q2; }
    fs.writeFileSync(CFG, JSON.stringify(c, null, 1), 'utf8');
    return json(res, 200, { ...c, logo: !!logoArchivo() });
  }
  if (req.method === 'POST' && ruta === '/api/ajustes') {
    const b = await body(req); const w = workPath(b.dir);
    if (!w) return json(res, 404, { error: 'no existe' });
    const p = readProject(w);
    if (b.camRect) { const r = b.camRect; p.style = { ...p.style, camRect: { x: Math.round(+r.x), y: Math.round(+r.y), w: Math.round(+r.w), h: Math.round(+r.h) } }; }
    if (typeof b.subsJuego === 'boolean') p.style = { ...p.style, subsJuego: b.subsJuego };
    writeProject(w, p);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: 'ruta desconocida' });
}

function archivo(req, res, u) {
  const p = path.resolve(decodeURIComponent(u.searchParams.get('p') || ''));
  if (!p.toLowerCase().startsWith(path.resolve(GTA_DIR).toLowerCase()) || !fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404); return res.end('no'); }
  const st = fs.statSync(p), ct = MIME[path.extname(p).toLowerCase()] || 'application/octet-stream';
  const range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (range) {
    const a = range[1] ? +range[1] : 0, z = range[2] ? Math.min(+range[2], st.size - 1) : st.size - 1;
    res.writeHead(206, { 'Content-Type': ct, 'Content-Range': `bytes ${a}-${z}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': z - a + 1 });
    const rs = fs.createReadStream(p, { start: a, end: z }); res.on('close', () => rs.destroy()); // si el navegador corta (cambia de página, cierra el video), se suelta el archivo: si no, Windows no deja borrarlo ni reemplazarlo
    return rs.pipe(res);
  }
  res.writeHead(200, { 'Content-Type': ct, 'Content-Length': st.size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' });
  const rs2 = fs.createReadStream(p); res.on('close', () => rs2.destroy());
  rs2.pipe(res);
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname.startsWith('/api/')) return await api(req, res, u);
    if (u.pathname === '/f') return archivo(req, res, u);
    if (u.pathname === '/logo') { const l = logoArchivo(); if (!l) { res.writeHead(404); return res.end('no'); } res.writeHead(200, { 'Content-Type': { '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml' }[path.extname(l).toLowerCase()], 'Cache-Control': 'no-cache' }); return fs.createReadStream(l).pipe(res); }
    if (u.pathname === '/' || u.pathname === '/index.html') { res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store' }); return res.end(fs.readFileSync(path.join(here, 'index.html'))); }
    res.writeHead(404); res.end('no');
  } catch (e) { json(res, 500, { error: String(e.message || e) }); }
}).listen(PORT, '127.0.0.1', () => { console.log(`PANEL_LISTO http://localhost:${PORT}`); setTimeout(calentar, 1500);
  // radar de virales: si lo último tiene más de 55 min se actualiza al encender el panel, y luego cada hora
  setTimeout(() => { const f = path.join(GTA_DIR, '7_IDEAS', 'radar.json'); if (!fs.existsSync(f) || Date.now() - fs.statSync(f).mtimeMs > 55 * 60000) correrRadar(); }, 20000);
  setInterval(correrRadar, 60 * 60 * 1000);
})
  .on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso: probablemente el panel ya está abierto en otra ventana.` : String(e)); process.exit(1); });
