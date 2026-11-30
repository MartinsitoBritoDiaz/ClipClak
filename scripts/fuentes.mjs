// fuentes.mjs — administración de las FUENTES ADICIONALES (otros directos o videos de donde sacar cortes: GTA VI, otro reality, un stream…).
// Cada fuente vive aislada en  fuentes/<id>/  con SU PROPIA estructura (1_GRABACIONES, 2_MOMENTOS, 3_CLIPS, 4_LISTOS…) y su fuente.json.
// Los scripts de siempre (grabador, analizar-trozo, hacer-clip) corren con GTA_DIR=fuentes/<id>: no mezclan datos con La Casa de Alofoke.
// Lo usan el panel (server.mjs) y el trabajador (fuente.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ROOT, DIRS, YTDLP, rj, wj, slugify, libreGB } from './common.mjs';
import { salida } from './hls.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const DIR_FUENTES = path.join(ROOT, 'fuentes');
export const rutaFuente = (id) => path.join(DIR_FUENTES, id);
export const idValido = (id) => /^[a-z0-9][a-z0-9-]{0,39}$/.test(String(id || ''));
export const vivo = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };

// ---------- enlace → datos del video (sin descargarlo) ----------
export function validarUrl(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch { throw new Error('Ese enlace no es válido.'); }
  if (!/^https?:$/.test(u.protocol) || String(url).length > 600) throw new Error('El enlace tiene que empezar con http:// o https://');
  return u.toString();
}
export async function revisarEnlace(url) {
  const u = validarUrl(url);
  const r = await salida(YTDLP, ['-J', '--no-playlist', '--skip-download', '--no-warnings', u], { timeoutMs: 75000 });
  if (r.code !== 0) return { error: 'No pude leer ese enlace: ' + (r.err.trim().split('\n').pop() || 'sin respuesta').slice(0, 200) };
  let j; try { j = JSON.parse(r.out); } catch { return { error: 'Respuesta rara al leer el enlace.' }; }
  const enVivo = j.live_status === 'is_live' || j.live_status === 'is_upcoming';
  const esYoutube = String(j.extractor_key || '').toLowerCase().startsWith('youtube');
  const dur = j.duration || 0;
  const alto = Math.max(0, ...(j.formats || []).filter((f) => f.vcodec && f.vcodec !== 'none').map((f) => f.height || 0));
  // tamaño aproximado según el bitrate del mejor formato que cabe en cada altura
  const tam = {};
  for (const h of [1080, 1440, 2160]) {
    const f = (j.formats || []).filter((x) => x.vcodec && x.vcodec !== 'none' && (x.height || 0) <= h).sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0))[0];
    tam[h] = f && dur ? Math.round(((f.tbr || 0) * 125 * dur + 16000 * dur) / 1e8) / 10 : null; // GB
  }
  const canal = j.channel || j.uploader || '';
  return { url: j.webpage_url || u, titulo: j.title || '', canal, handle: /^@/.test(j.uploader_id || '') ? j.uploader_id : (canal ? '@' + canal.replace(/\s+/g, '') : ''), duracion: dur, enVivo, esYoutube, plataforma: j.extractor_key || '', alturaMax: alto, tamGB: tam, libreGB: libreGB(ROOT) };
}

// ---------- crear / leer ----------
export function leerFuente(id) { return idValido(id) ? rj(path.join(rutaFuente(id), 'fuente.json'), null) : null; }

export function crearFuente(d) {
  const nombre = String(d.nombre || '').trim().slice(0, 40);
  if (!nombre) throw new Error('Ponle un nombre a la fuente (por ejemplo «GTA VI»).');
  const tipo = ['live', 'video', 'archivo'].includes(d.tipo) ? d.tipo : 'video';
  const url = tipo === 'archivo' ? '' : validarUrl(d.url);
  const perfil = d.perfil === 'personas' ? 'personas' : 'juego';
  fs.mkdirSync(DIR_FUENTES, { recursive: true });
  const existentes = fs.readdirSync(DIR_FUENTES).filter((n) => idValido(n) && fs.existsSync(path.join(DIR_FUENTES, n, 'fuente.json')));
  let id = slugify(nombre).toLowerCase().replace(/_/g, '-').slice(0, 30) || 'fuente', k = 1;
  while (fs.existsSync(rutaFuente(id)) || id === 'principal') id = id.replace(/-\d+$/, '') + '-' + ++k;
  const num = existentes.reduce((m, n) => Math.max(m, +((/^s(\d+)$/.exec((leerFuente(n) || {}).prefijo || '') || [])[1] || 0)), 0) + 1;
  const hashtags = (Array.isArray(d.hashtags) ? d.hashtags : String(d.hashtags || '').split(/[\s,]+/)).map((h) => String(h).replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '')).filter(Boolean).map((h) => '#' + h).slice(0, 8);
  const chip1 = String(d.chip1 || nombre).toUpperCase().slice(0, 16), chip2 = String(d.chip2 === undefined ? (perfil === 'juego' ? '[GAMEPLAY]' : '') : d.chip2).toUpperCase().slice(0, 18);
  const F = {
    id, prefijo: 's' + num, nombre, juego: nombre, tipo, url, perfil,
    layout: perfil === 'juego' ? 'juego' : 'alternar',
    idioma: ['es', 'en', 'auto'].includes(d.idioma) ? d.idioma : (perfil === 'juego' ? 'auto' : 'es'),
    altura: [1080, 1440, 2160].includes(+d.altura) ? +d.altura : 1440,
    maxClips: Math.max(1, Math.min(40, +d.maxClips || 10)), minScore: Math.max(0, Math.min(10, d.minScore != null && d.minScore !== '' ? +d.minScore : 6)),
    chunkMin: Math.max(2, Math.min(30, +d.chunkMin || 10)),
    credito: String(d.credito || '').trim().slice(0, 50), creditoTexto: String(d.creditoTexto || (d.canal ? `Fuente: ${d.canal} (${/youtube/i.test(d.plataforma || 'YouTube') ? 'YouTube' : d.plataforma})` : `Fuente: ${nombre}`)).slice(0, 160),
    plataforma: String(d.plataforma || 'YOUTUBE').toUpperCase().slice(0, 14).replace(/EXTRACTOR.*/, 'YOUTUBE'),
    chips: [{ t: chip1, tipo: 'rojo' }, ...(chip2 ? [{ t: chip2, tipo: 'noche' }] : [])],
    hashtags: hashtags.length ? hashtags : (perfil === 'juego' ? ['#' + slugify(nombre).toLowerCase().replace(/_/g, ''), '#gaming', '#videojuegos', '#republicadominicana'] : ['#republicadominicana']),
    aviso: 'Página de clips, no oficial. Todos los derechos son de sus dueños.',
    final: !!d.final, finalTexto: String(d.finalTexto || "SÍGUENOS PA' MÁS CLIPS").slice(0, 40),
    meta: { titulo: String(d.titulo || '').slice(0, 200), canal: String(d.canal || '').slice(0, 80), duracion: +d.duracion || 0 },
    creado: new Date().toISOString(),
  };
  const R = rutaFuente(id);
  for (const sub of ['1_GRABACIONES/trozos', '2_MOMENTOS', '3_CLIPS', '4_LISTOS', '5_PUBLICAR', 'entrada']) fs.mkdirSync(path.join(R, sub), { recursive: true });
  wj(path.join(R, 'fuente.json'), F);
  // configuración propia de la fuente (copia lo de marca del principal; nunca la clave de red ni los datos de Meta)
  const c = rj(path.join(ROOT, 'panel_config.json'), {}) || {};
  wj(path.join(R, 'panel_config.json'), { nombre: F.nombre, marca: c.marca, cuentas: c.cuentas, enmascarar: c.enmascarar !== false, resolucionSalida: c.resolucionSalida || 1440, overlayLayout: F.layout, grabacion: { calidad: '360p', ventanaHoras: 24, discoMinimoGB: 10 }, directo: { link: url, titulo: nombre }, red: false });
  return F;
}

// ---------- estado (para el panel) ----------
export function contarClips(id) {
  const d = path.join(rutaFuente(id), '4_LISTOS');
  try { return fs.readdirSync(d).filter((n) => /^s\d+c\d+\.mp4$/.test(n)).length; } catch { return 0; }
}
export function estadoDe(F) {
  const R = rutaFuente(F.id);
  if (F.tipo === 'live') {
    const pid = (rj(path.join(R, '1_GRABACIONES', 'grabador.pid'), {}) || {}).pid, corre = vivo(pid);
    const e = rj(path.join(R, '1_GRABACIONES', 'estado.json'), {}) || {}, c = rj(path.join(R, '1_GRABACIONES', 'cola.json'), {}) || {};
    const act = c.actual ? (c.actual.tipo === 'clip' ? 'haciendo clip ' + c.actual.id : 'buscando momentos') : '';
    const txt = !corre ? 'Detenida' : e.estado === 'esperando_directo' ? 'Esperando que empiece el directo' : e.estado === 'pausado' ? 'En pausa' : 'Grabando el directo' + (act ? ' · ' + act : '') + ((c.pendientes || []).length ? ` · ${(c.pendientes || []).length} en cola` : '');
    return { fase: corre ? (e.estado || 'grabando') : 'detenida', texto: txt, activo: corre, pct: null, error: e.alerta || null };
  }
  const e = rj(path.join(R, 'estado.json'), {}) || {};
  const corre = e.estado === 'trabajando' && vivo(e.pid);
  const estado = e.estado === 'trabajando' && !corre ? 'interrumpido' : (e.estado || 'nuevo');
  return { fase: e.fase || estado, texto: estado === 'interrumpido' ? 'Se interrumpió: toca Reanudar' : (e.texto || ''), activo: corre, listo: estado === 'listo', error: e.error || null, pct: e.pct != null ? e.pct : null, estado, paso: e.paso, pasos: e.pasos };
}
export function listarFuentes() {
  if (!fs.existsSync(DIR_FUENTES)) return [];
  return fs.readdirSync(DIR_FUENTES).filter(idValido).map((id) => leerFuente(id)).filter(Boolean)
    .map((F) => ({ ...F, ...{ estadoFuente: estadoDe(F) }, clips: contarClips(F.id), libreGB: undefined })).sort((a, b) => String(b.creado).localeCompare(String(a.creado)));
}

// ---------- acciones ----------
export function lanzarTrabajador(id) {
  const R = rutaFuente(id); fs.mkdirSync(R, { recursive: true });
  const lf = fs.openSync(path.join(R, 'fuente.log'), 'a');
  spawn(process.execPath, [path.join(aqui, 'fuente.mjs'), id], { env: { ...process.env, GTA_TOOLS: DIRS.tools }, detached: true, stdio: ['ignore', lf, lf], windowsHide: true }).unref();
}
const dentroDeFuentes = (p) => { const a = path.resolve(p), r = path.resolve(DIR_FUENTES) + path.sep; return a.startsWith(r) && a.length > r.length; };
export function accionFuente(id, accion) {
  const F = leerFuente(id); if (!F) return { error: 'No encuentro esa fuente.' };
  const R = rutaFuente(id), st = estadoDe(F);
  if (accion === 'detener') {
    const pid = F.tipo === 'live' ? (rj(path.join(R, '1_GRABACIONES', 'grabador.pid'), {}) || {}).pid : (rj(path.join(R, 'estado.json'), {}) || {}).pid;
    if (vivo(pid)) process.kill(pid, 'SIGTERM');
    return { ok: true, msg: 'Deteniendo…' };
  }
  if (accion === 'reanudar' || accion === 'reintentar') {
    if (st.activo) return { ok: true, msg: 'Ya está trabajando.' };
    if (st.estado === 'listo') { // «Buscar más»: pide 5 clips más y baja un punto el mínimo (sin pasar de 3) para encontrar candidatos
      wj(path.join(R, 'fuente.json'), { ...F, maxClips: Math.min(60, (F.maxClips || 10) + 5), minScore: Math.max(3, (F.minScore ?? 6) - 1) });
      lanzarTrabajador(id); return { ok: true, msg: 'Buscando 5 clips más…' };
    }
    lanzarTrabajador(id); return { ok: true, msg: 'Reanudando…' };
  }
  if (accion === 'liberar' || accion === 'borrar') {
    if (st.activo) return { error: 'Primero detenla.' };
    if (accion === 'borrar') { if (!dentroDeFuentes(R)) return { error: 'Ruta no permitida.' }; fs.rmSync(R, { recursive: true, force: true }); return { ok: true, msg: 'Fuente y sus clips borrados.' }; }
    let n = 0; // libera espacio: video descargado, trozos y archivos de trabajo (los clips terminados y la lista de momentos se quedan)
    for (const sub of ['entrada', '1_GRABACIONES/trozos', '3_CLIPS', '2_MOMENTOS/_trabajo', '2_MOMENTOS/cuadros']) { const d = path.join(R, sub); if (fs.existsSync(d) && dentroDeFuentes(d)) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); n++; } }
    return { ok: true, msg: 'Espacio liberado: los clips terminados se quedan.' };
  }
  return { error: 'Acción desconocida.' };
}
