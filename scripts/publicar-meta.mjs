// publicar-meta.mjs — sube clips APROBADOS como Reels a Instagram y a la página de Facebook con la API oficial de Meta (Graph API).
//
// Flujo: en el dashboard apruebas un clip → entra a 5_PUBLICAR/cola_publicacion.json → el panel (cada minuto) publica el siguiente
// cuando toca (espaciado: PUBLICAR_CADA_MIN). Solo publica si .env tiene los datos de Meta y PUBLICACION_AUTOMATICA=si.
// Mientras tanto (modo manual) la cola sirve de lista: copias el texto desde el dashboard y subes tú.
//
// Datos en <proyecto>/.env (ver .env.example). Los tokens NUNCA van en el código ni en el chat.
//   META_PAGE_ID, META_IG_USER_ID, META_PAGE_TOKEN (token de página de larga duración), META_GRAPH_VERSION (v21.0)
//
// Uso a mano:
//   node publicar-meta.mjs --probar                 → revisa el token y las cuentas (no publica nada)
//   node publicar-meta.mjs c0011 [--redes instagram,facebook]   → publica ese clip ahora (pide que esté en la cola o usa --forzar)
//
// Subida directa (sin servidor público): Instagram «resumable upload» (rupload.facebook.com/ig-api-upload) y Facebook /video_reels.
// Comprueba los detalles con la documentación de Meta al conectar por primera vez: la API cambia de versión cada pocos meses.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRS, CFG_FILE, ROOT, rj, wj, cargarEnv, arg, flag } from './common.mjs';
import { armarPublicacion } from './publicar.mjs';

export const COLA_PUB = path.join(DIRS.publicar, 'cola_publicacion.json');
let ocupado = false; // un solo clip publicándose a la vez (botón o automático)
export const PUB_TMP = new Map(); // enlaces públicos temporales de imágenes: token → archivo (se borran al terminar de publicar)
export const MIN_BLOQUEO = 10; // minutos antes de salir en que ya no se puede mover un elemento de la cola
const carril = (it) => (it && it.tipo === 'imagen' ? 'imagen' : 'video');
const ESPERA = (ms) => new Promise((r) => setTimeout(r, ms));

export function configMeta() {
  const e = { ...cargarEnv(), ...process.env };
  const c = {
    pageId: e.META_PAGE_ID || '', igId: e.META_IG_USER_ID || '', tokenPagina: e.META_PAGE_TOKEN || '', tokenIg: e.META_IG_TOKEN || '',
    version: e.META_GRAPH_VERSION || 'v21.0',
    automatico: /^(si|sí|yes|true|1)$/i.test(e.PUBLICACION_AUTOMATICA || ''),
    cadaMin: Math.max(15, +(e.PUBLICAR_CADA_MIN || 50)),
    imgCadaMin: Math.max(5, +(e.PUBLICAR_IMG_CADA_MIN || 20)), // las imágenes salen en su propio ritmo
    cloudinary: e.CLOUDINARY_CLOUD_NAME && e.CLOUDINARY_API_KEY && e.CLOUDINARY_API_SECRET ? { nombre: String(e.CLOUDINARY_CLOUD_NAME).trim(), key: String(e.CLOUDINARY_API_KEY).trim(), secret: String(e.CLOUDINARY_API_SECRET).trim() } : null, // alojamiento temporal de la imagen mientras Instagram la baja
    publicBase: /^https:\/\//i.test(e.PUBLIC_BASE_URL || '') ? String(e.PUBLIC_BASE_URL).replace(/\/+$/, '') : '', // enlace público (túnel) para que Instagram baje las imágenes
    horario: e.PUBLICAR_HORARIO || '08-24', // horas RD en las que se puede publicar (ej. 08-24)
  };
  c.imagenesListas = !!(c.cloudinary || c.publicBase);
  c.token = c.tokenIg || c.tokenPagina; // Instagram: el token de Instagram; Facebook: el de la página (cada red usa el suyo, ver tokenDe)
  const pedidas = String(e.PUBLICAR_REDES || '').split(',').map((x) => x.trim()).filter((x) => ['instagram', 'facebook'].includes(x));
  const posibles = [c.igId && c.token ? 'instagram' : null, c.pageId && c.tokenPagina ? 'facebook' : null].filter(Boolean);
  c.redes = pedidas.length ? pedidas.filter((r) => posibles.includes(r)) : posibles;
  c.faltan = [];
  if (!c.token) c.faltan.push('META_IG_TOKEN');
  if (!c.igId && !c.pageId) c.faltan.push('META_IG_USER_ID');
  c.configurado = c.faltan.length === 0 && c.redes.length > 0;
  return c;
}
const tokenDe = (cfg, red) => (red === 'facebook' ? cfg.tokenPagina : cfg.tokenIg || cfg.tokenPagina);

// Dónde vive un clip: en 4_LISTOS del principal o en el de alguna fuente adicional (fuentes/<id>/4_LISTOS).
export function rutaClip(id) {
  id = String(id || '').replace(/[^\w-]/g, '');
  const cands = [DIRS.listos];
  try { const d = path.join(ROOT, 'fuentes'); for (const f of fs.readdirSync(d)) cands.push(path.join(d, f, '4_LISTOS')); } catch { /* sin fuentes */ }
  for (const dir of cands) if (id && fs.existsSync(path.join(dir, id + '.json'))) return { dir, json: path.join(dir, id + '.json'), mp4: path.join(dir, id + '.mp4') };
  return { dir: DIRS.listos, json: path.join(DIRS.listos, id + '.json'), mp4: path.join(DIRS.listos, id + '.mp4') };
}

// ---------- cola ----------
export const colaLeer = () => rj(COLA_PUB, []) || [];
export const colaGuardar = (c) => wj(COLA_PUB, c);
export function aprobar(clipId, redes = ['instagram', 'facebook']) {
  const c = colaLeer();
  let it = c.find((x) => x.clip === clipId);
  if (it && it.estado === 'publicado') return it;
  if (!it) { it = { clip: clipId, aprobado: Date.now(), estado: 'pendiente', redes, resultados: {}, intentos: 0 }; c.push(it); }
  else { it.redes = redes; if (it.estado === 'error') { it.estado = 'pendiente'; it.intentos = 0; } }
  colaGuardar(c); return it;
}
export function aprobarImagen(archivo, texto = '', horaFija = 0) {
  const c = colaLeer(), id = 'img:' + archivo;
  let it = c.find((x) => x.clip === id);
  if (it && it.estado === 'publicado') return it;
  if (!it) { it = { clip: id, tipo: 'imagen', archivo, texto: String(texto || '').slice(0, 2200), aprobado: Date.now(), estado: 'pendiente', redes: ['instagram'], resultados: {}, intentos: 0, ...(horaFija ? { horaFija } : {}) }; c.push(it); }
  else { if (texto) it.texto = String(texto).slice(0, 2200); if (horaFija) it.horaFija = horaFija; if (it.estado === 'error') { it.estado = 'pendiente'; it.intentos = 0; it.error = undefined; } }
  colaGuardar(c); return it;
}
export function aprobarCarrusel(archivos, texto = '') {
  const c = colaLeer(), it = { clip: 'car:' + crypto.randomBytes(4).toString('hex'), tipo: 'imagen', carrusel: true, archivos, archivo: archivos[0], texto: String(texto || '').slice(0, 2200), aprobado: Date.now(), estado: 'pendiente', redes: ['instagram'], resultados: {}, intentos: 0 };
  c.push(it); colaGuardar(c); return it;
}
// Horario de cada elemento pendiente: los videos salen cada cadaMin y las imágenes cada imgCadaMin (cada tipo en su propio carril, en el orden de la cola).
// Faltando MIN_BLOQUEO min (o menos) ya no se puede mover de lugar.
export function programa(cola = colaLeer(), cfg = configMeta(), ahora = Date.now()) {
  const out = {};
  for (const l of ['video', 'imagen']) {
    const cada = (l === 'imagen' ? cfg.imgCadaMin : cfg.cadaMin) * 60000;
    const ult = Math.max(0, ...cola.filter((x) => carril(x) === l).map((x) => x.publicadoEn || 0));
    let t = Math.max(ahora, ult + cada);
    for (const it of cola.filter((x) => carril(x) === l && x.estado === 'pendiente' && x.horaFija)) out[it.clip] = { programado: Math.max(it.horaFija, 0), bloqueado: it.horaFija - ahora <= MIN_BLOQUEO * 60000, carril: l, fija: true }; // a una hora exacta: no gasta turno del carril
    for (const it of cola.filter((x) => carril(x) === l && x.estado === 'pendiente' && !x.horaFija)) { out[it.clip] = { programado: t, bloqueado: t - ahora <= MIN_BLOQUEO * 60000, carril: l }; t += cada; }
  }
  return out;
}
export function mover(clipId, dir, cfg = configMeta()) {
  const cola = colaLeer(), it = cola.find((x) => x.clip === clipId);
  if (!it || it.estado !== 'pendiente') return { ok: false, error: 'Ese elemento ya no está esperando en la cola.' };
  const prog = programa(cola, cfg), lista = cola.filter((x) => carril(x) === carril(it) && x.estado === 'pendiente');
  const i = lista.indexOf(it), otro = lista[i + (dir === 'arriba' ? -1 : 1)];
  if (!otro) return { ok: false, error: dir === 'arriba' ? 'Ya es el primero de su fila.' : 'Ya es el último de su fila.' };
  if (prog[it.clip].bloqueado) return { ok: false, error: `Sale en menos de ${MIN_BLOQUEO} min: ya no se puede mover.` };
  if (prog[otro.clip].bloqueado) return { ok: false, error: `Ese otro sale en menos de ${MIN_BLOQUEO} min: no se puede pasar por encima.` };
  const a = cola.indexOf(it), b = cola.indexOf(otro); [cola[a], cola[b]] = [cola[b], cola[a]];
  colaGuardar(cola); return { ok: true };
}
export function quitar(clipId) { colaGuardar(colaLeer().filter((x) => x.clip !== clipId || x.estado === 'publicado')); }

// ---------- Graph API ----------
const G = (cfg) => `https://graph.facebook.com/${cfg.version}`;
// Meta repite el token dentro de sus errores: nunca se muestra
const ocultar = (cfg, t) => String(t).split(cfg.tokenIg || '\u0000').join('***').split(cfg.tokenPagina || '\u0000').join('***').replace(/(EAA|IGAA)[A-Za-z0-9_-]{30,}/g, '***');
async function graph(cfg, metodo, ruta, params = {}, red = 'instagram') {
  const u = new URL(G(cfg) + ruta);
  const body = new URLSearchParams({ ...params, access_token: tokenDe(cfg, red) });
  const r = metodo === 'GET' ? await fetch(u + '?' + body, { signal: AbortSignal.timeout(60000) }) : await fetch(u, { method: metodo, body, signal: AbortSignal.timeout(60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(ocultar(cfg, `Meta ${ruta}: ${(j.error && (j.error.error_user_msg || j.error.message)) || 'HTTP ' + r.status}`));
  return j;
}
async function subirBinario(url, cfg, archivo, red = 'instagram') {
  const buf = fs.readFileSync(archivo);
  const r = await fetch(url, { method: 'POST', headers: { Authorization: 'OAuth ' + tokenDe(cfg, red), offset: '0', file_size: String(buf.length), 'Content-Type': 'application/octet-stream' }, body: buf, signal: AbortSignal.timeout(15 * 60000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error || j.success === false) throw new Error(ocultar(cfg, 'subida rechazada: ' + ((j.error && j.error.message) || j.debug_info && j.debug_info.message || 'HTTP ' + r.status)));
  return j;
}

export async function probar(cfg = configMeta()) {
  if (!cfg.token) throw new Error('Falta META_IG_TOKEN en .env');
  const out = {};
  if (cfg.pageId && cfg.tokenPagina) out.facebook = await graph(cfg, 'GET', `/${cfg.pageId}`, { fields: 'name,link' }, 'facebook');
  if (cfg.igId) out.instagram = await graph(cfg, 'GET', `/${cfg.igId}`, { fields: 'username,name' });
  return out;
}

export async function publicarInstagram(cfg, archivo, caption, log = () => {}, thumbSeg = null) {
  log('Instagram: creando el Reel…');
  const cont = await graph(cfg, 'POST', `/${cfg.igId}/media`, { media_type: 'REELS', upload_type: 'resumable', caption, share_to_feed: 'true', ...(thumbSeg != null && thumbSeg >= 0 ? { thumb_offset: String(Math.round(thumbSeg * 1000)) } : {}) });
  const uri = cont.uri || `https://rupload.facebook.com/ig-api-upload/${cfg.version}/${cont.id}`;
  log('Instagram: subiendo el video…');
  await subirBinario(uri, cfg, archivo);
  for (let k = 0; k < 90; k++) { // hasta ~15 min procesando
    const st = await graph(cfg, 'GET', `/${cont.id}`, { fields: 'status_code,status' });
    if (st.status_code === 'FINISHED') break;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error('Instagram no aceptó el video: ' + (st.status || st.status_code));
    await ESPERA(10000);
  }
  const pub = await graph(cfg, 'POST', `/${cfg.igId}/media_publish`, { creation_id: cont.id });
  const info = await graph(cfg, 'GET', `/${pub.id}`, { fields: 'permalink' }).catch(() => ({}));
  return { id: pub.id, permalink: info.permalink || '', fecha: Date.now() };
}

export async function publicarImagenInstagram(cfg, url, caption, log = () => {}) {
  log('Instagram: creando la publicación…');
  const cont = await graph(cfg, 'POST', `/${cfg.igId}/media`, { image_url: url, caption });
  for (let k = 0; k < 30; k++) {
    const st = await graph(cfg, 'GET', `/${cont.id}`, { fields: 'status_code,status' });
    if (st.status_code === 'FINISHED') break;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error('Instagram no aceptó la imagen: ' + (st.status || st.status_code));
    await ESPERA(4000);
  }
  const pub = await graph(cfg, 'POST', `/${cfg.igId}/media_publish`, { creation_id: cont.id });
  const info = await graph(cfg, 'GET', `/${pub.id}`, { fields: 'permalink' }).catch(() => ({}));
  return { id: pub.id, permalink: info.permalink || '', fecha: Date.now() };
}
export async function publicarCarruselInstagram(cfg, urls, caption, log = () => {}) {
  const hijos = [];
  for (let n = 0; n < urls.length; n++) {
    log(`Instagram: preparando la foto ${n + 1} de ${urls.length}…`);
    const h = await graph(cfg, 'POST', `/${cfg.igId}/media`, { image_url: urls[n], is_carousel_item: 'true' });
    for (let k = 0; k < 30; k++) { const st = await graph(cfg, 'GET', `/${h.id}`, { fields: 'status_code,status' }); if (st.status_code === 'FINISHED') break; if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error(`Instagram no aceptó la foto ${n + 1}: ` + (st.status || st.status_code)); await ESPERA(3000); }
    hijos.push(h.id);
  }
  log('Instagram: armando el carrusel…');
  const cont = await graph(cfg, 'POST', `/${cfg.igId}/media`, { media_type: 'CAROUSEL', children: hijos.join(','), caption });
  for (let k = 0; k < 30; k++) { const st = await graph(cfg, 'GET', `/${cont.id}`, { fields: 'status_code,status' }); if (st.status_code === 'FINISHED') break; if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') throw new Error('Instagram no aceptó el carrusel: ' + (st.status || st.status_code)); await ESPERA(4000); }
  const pub = await graph(cfg, 'POST', `/${cfg.igId}/media_publish`, { creation_id: cont.id });
  const info = await graph(cfg, 'GET', `/${pub.id}`, { fields: 'permalink' }).catch(() => ({}));
  return { id: pub.id, permalink: info.permalink || '', fecha: Date.now() };
}
export function rutaImagen(archivo) {
  const base = path.resolve(DIRS.memes), f = path.resolve(base, String(archivo || ''));
  if (!f.startsWith(base + path.sep) || !/\.jpe?g$/i.test(f) || !fs.existsSync(f)) return null;
  return f;
}
// Cloudinary: sube la imagen con firma, devuelve {url, borrar()}; la imagen se borra de Cloudinary al terminar de publicar.
export async function subirCloudinary(cfg, archivo) {
  const c = cfg.cloudinary; if (!c) throw new Error('Falta CLOUDINARY_* en .env');
  const firmar = (o) => crypto.createHash('sha1').update(Object.keys(o).sort().map((k) => `${k}=${o[k]}`).join('&') + c.secret).digest('hex');
  const id = 'nca_' + crypto.randomBytes(8).toString('hex'), ts = String(Math.floor(Date.now() / 1000));
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(archivo)], { type: 'image/jpeg' }), 'meme.jpg');
  fd.append('api_key', c.key); fd.append('timestamp', ts); fd.append('public_id', id); fd.append('signature', firmar({ public_id: id, timestamp: ts }));
  const r = await fetch(`https://api.cloudinary.com/v1_1/${c.nombre}/image/upload`, { method: 'POST', body: fd, signal: AbortSignal.timeout(120000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.secure_url) throw new Error('Cloudinary: ' + (((j.error && j.error.message) || 'HTTP ' + r.status)).split(c.secret).join('***'));
  const borrar = async () => { try { const t = String(Math.floor(Date.now() / 1000)); const b = new URLSearchParams({ public_id: j.public_id, timestamp: t, invalidate: 'true', api_key: c.key, signature: firmar({ public_id: j.public_id, timestamp: t, invalidate: 'true' }) }); const rr = await fetch(`https://api.cloudinary.com/v1_1/${c.nombre}/image/destroy`, { method: 'POST', body: b, signal: AbortSignal.timeout(30000) }); return (await rr.json().catch(() => ({}))).result; } catch { /* si no se borra, no pasa nada: es un meme público */ } };
  return { url: j.secure_url, borrar, id: j.public_id };
}
async function publicarItemImagen(it, cfg, log) {
  const nombres = it.carrusel ? (it.archivos || []) : [it.archivo];
  const fs_ = nombres.map(rutaImagen);
  if (!nombres.length || fs_.some((x) => !x)) throw new Error('No encuentro ' + (it.carrusel ? 'alguna de las fotos del carrusel.' : 'la imagen ' + it.archivo));
  if (!cfg.imagenesListas) throw new Error('Para subir imágenes faltan los datos de Cloudinary (CLOUDINARY_*) en .env.');
  if (!cfg.igId) throw new Error('Falta META_IG_USER_ID en .env.');
  it.resultados = it.resultados || {};
  if (it.resultados.instagram && it.resultados.instagram.id) return true;
  const nubes = [], tokens = [];
  try {
    const urls = [];
    for (let n = 0; n < fs_.length; n++) {
      if (cfg.cloudinary) { log(fs_.length > 1 ? `Subiendo la foto ${n + 1} de ${fs_.length}…` : 'Subiendo la imagen…'); const nb = await subirCloudinary(cfg, fs_[n]); nubes.push(nb); urls.push(nb.url); }
      else { const t = crypto.randomBytes(16).toString('hex'); PUB_TMP.set(t, fs_[n]); tokens.push(t); urls.push(`${cfg.publicBase}/pub/${t}.jpg`); }
    }
    const caption = String(it.texto || '').slice(0, 2200);
    it.resultados.instagram = it.carrusel ? await publicarCarruselInstagram(cfg, urls, caption, log) : await publicarImagenInstagram(cfg, urls[0], caption, log);
    log('instagram: publicado ' + it.resultados.instagram.permalink);
    return true;
  } catch (e) { it.resultados.instagram = { error: ocultar(cfg, e.message), fecha: Date.now() }; log('instagram: ERROR ' + it.resultados.instagram.error); return false; }
  finally { for (const t of tokens) PUB_TMP.delete(t); for (const n of nubes) await n.borrar(); }
}

export async function publicarFacebook(cfg, archivo, descripcion, log = () => {}) {
  log('Facebook: creando el Reel…');
  const ini = await graph(cfg, 'POST', `/${cfg.pageId}/video_reels`, { upload_phase: 'start' }, 'facebook');
  log('Facebook: subiendo el video…');
  await subirBinario(ini.upload_url || `https://rupload.facebook.com/video-upload/${cfg.version}/${ini.video_id}`, cfg, archivo, 'facebook');
  await graph(cfg, 'POST', `/${cfg.pageId}/video_reels`, { upload_phase: 'finish', video_id: ini.video_id, video_state: 'PUBLISHED', description: descripcion }, 'facebook');
  for (let k = 0; k < 60; k++) {
    const st = await graph(cfg, 'GET', `/${ini.video_id}`, { fields: 'status' }, 'facebook').catch(() => null);
    const v = st && st.status && st.status.video_status;
    if (v === 'ready' || v === 'published') break;
    if (v === 'error') throw new Error('Facebook no aceptó el video');
    await ESPERA(10000);
  }
  return { id: ini.video_id, permalink: `https://www.facebook.com/reel/${ini.video_id}`, fecha: Date.now() };
}

// Publica UN elemento de la cola (todas sus redes que falten). Marca el clip como subido.
export async function publicarItem(it, cfg = configMeta(), log0 = () => {}) {
  const log = (l) => { it.paso = l; log0(l); };
  if (it.tipo === 'imagen') return publicarItemImagen(it, cfg, log);
  const { json: fJson, mp4 } = rutaClip(it.clip);
  const clip = rj(fJson, null);
  if (!clip || !fs.existsSync(mp4)) throw new Error('No encuentro el clip ' + it.clip);
  const pub = armarPublicacion({ ...clip, archivo: mp4 }, rj(CFG_FILE, {}) || {});
  it.resultados = it.resultados || {};
  for (const red of it.redes.filter((r) => cfg.redes.includes(r))) {
    if (it.resultados[red] && it.resultados[red].id) continue; // ya salió en esa red
    try {
      it.resultados[red] = red === 'instagram' ? await publicarInstagram(cfg, mp4, String(it.texto || clip.textoIg || pub.redes.instagram.completo).slice(0, 2200), log, clip.miniaturaT) : await publicarFacebook(cfg, mp4, it.textoFb || pub.redes.facebook.completo, log);
      log(`${red}: publicado ${it.resultados[red].permalink}`);
      clip.subido = { ...(clip.subido || {}), [red]: true };
      clip.enlaces = { ...(clip.enlaces || {}), [red]: it.resultados[red].permalink };
      wj(fJson, clip);
    } catch (e) { it.resultados[red] = { error: e.message, fecha: Date.now() }; log(`${red}: ERROR ${e.message}`); }
  }
  const ok = it.redes.every((r) => !cfg.redes.includes(r) || (it.resultados[r] && it.resultados[r].id));
  return ok;
}

// Un «tic» del publicador (lo llama el panel cada minuto). Devuelve el estado para el dashboard.
export async function tic(log = (...a) => console.log('[publicador]', ...a)) {
  const cfg = configMeta();
  const cola = colaLeer();
  const ahora = Date.now(), prog = programa(cola, cfg, ahora);
  const h = +new Date().toLocaleString('en-US', { timeZone: 'America/Santo_Domingo', hour: 'numeric', hour12: false }) % 24;
  const [h0, h1] = cfg.horario.split('-').map(Number);
  const enHorario = h >= (h0 || 0) && h < (h1 || 24);
  const pend = cola.filter((x) => x.estado === 'pendiente' && prog[x.clip]).sort((a, b) => prog[a.clip].programado - prog[b.clip].programado);
  const prox = (l) => { const x = pend.find((y) => carril(y) === l); return x ? prog[x.clip].programado : null; };
  const estado = { configurado: cfg.configurado, faltan: cfg.faltan, automatico: cfg.automatico, cadaMin: cfg.cadaMin, imgCadaMin: cfg.imgCadaMin, imagenesListas: cfg.imagenesListas, redes: cfg.redes, horario: cfg.horario, proxima: prox('video'), proximaImg: prox('imagen'), ocupado };
  if (ocupado || !cfg.configurado || !cfg.automatico || !enHorario) return estado;
  const it = pend.find((x) => prog[x.clip].programado <= ahora);
  if (!it) return estado;
  ocupado = true;
  it.estado = 'publicando'; it.intentos = (it.intentos || 0) + 1; colaGuardar(cola);
  try {
    const ok = await publicarItem(it, cfg, (l) => log(it.clip, l));
    it.estado = ok ? 'publicado' : it.intentos >= 3 ? 'error' : 'pendiente';
    if (ok) it.publicadoEn = Date.now(); else it.error = Object.entries(it.resultados || {}).filter(([, v]) => v && v.error).map(([r, v]) => r + ': ' + v.error).join(' · ') || undefined;
  } catch (e) { it.estado = it.intentos >= 3 ? 'error' : 'pendiente'; it.error = ocultar(cfg, e.message); log(it.clip, 'ERROR', it.error); }
  finally {
    const c2 = colaLeer(); const k = c2.findIndex((x) => x.clip === it.clip); if (k >= 0) c2[k] = { ...c2[k], ...it }; colaGuardar(c2);
    ocupado = false;
  }
  return { ...estado, ocupado: false };
}


// Publica YA un clip (lo llama el botón «Publicar» del dashboard): no espera horario ni espaciado y no depende de PUBLICACION_AUTOMATICA.
// Corre en segundo plano; el dashboard ve el avance en la cola (estado + paso). Devuelve en cuanto arranca.
export function publicarAhora(clipId, { redes, texto, imagen, archivos } = {}, log = (...a) => console.log('[publicador]', ...a)) {
  const cfg = configMeta();
  if (!cfg.configurado) return { ok: false, error: 'Instagram no está conectado (falta ' + (cfg.faltan.join(', ') || 'una red') + ' en .env).' };
  const esImg = !!(imagen || archivos);
  if (esImg && !cfg.imagenesListas) return { ok: false, error: 'Para subir imágenes faltan los datos de Cloudinary (CLOUDINARY_*) en .env.' };
  if (imagen && !rutaImagen(imagen)) return { ok: false, error: 'No encuentro esa imagen (tiene que ser .jpg).' };
  if (archivos && (archivos.length < 2 || archivos.length > 10 || archivos.some((x) => !rutaImagen(x)))) return { ok: false, error: 'Un carrusel necesita de 2 a 10 fotos .jpg que existan.' };
  if (ocupado) return { ok: false, error: 'Ya estoy publicando otro elemento; espera a que termine.' };
  const cola = colaLeer();
  let it = cola.find((x) => x.clip === clipId);
  if (it && it.estado === 'publicando') return { ok: false, error: 'Ese clip ya se está publicando.' };
  if (it && it.estado === 'publicado') return { ok: false, error: 'Ese clip ya está publicado.' };
  const aqui = esImg ? ['instagram'].filter((r) => cfg.redes.includes(r)) : (redes && redes.length ? redes : cfg.redes).filter((r) => cfg.redes.includes(r));
  if (!aqui.length) return { ok: false, error: 'No hay red disponible para publicar.' };
  if (!it) { it = { clip: clipId, ...(archivos ? { tipo: 'imagen', carrusel: true, archivos, archivo: archivos[0] } : imagen ? { tipo: 'imagen', archivo: imagen } : {}), aprobado: Date.now(), resultados: {}, intentos: 0 }; cola.push(it); }
  Object.assign(it, { estado: 'publicando', redes: aqui, intentos: (it.intentos || 0) + 1, texto: texto ? String(texto).slice(0, 2200) : undefined, paso: 'Preparando…', error: undefined, inicio: Date.now() });
  colaGuardar(cola); ocupado = true;
  (async () => {
    try {
      const ok = await publicarItem(it, cfg, (l) => { log(clipId, l); const c2 = colaLeer(), k = c2.findIndex((x) => x.clip === clipId); if (k >= 0) { c2[k].paso = l; colaGuardar(c2); } });
      it.estado = ok ? 'publicado' : 'error'; if (ok) it.publicadoEn = Date.now(); else it.error = Object.entries(it.resultados || {}).filter(([, v]) => v && v.error).map(([r, v]) => r + ': ' + v.error).join(' · ') || 'No se pudo publicar';
    } catch (e) { it.estado = 'error'; it.error = ocultar(cfg, e.message); log(clipId, 'ERROR', it.error); }
    finally { it.paso = undefined; const c2 = colaLeer(), k = c2.findIndex((x) => x.clip === clipId); if (k >= 0) c2[k] = { ...c2[k], ...it }; else c2.push(it); colaGuardar(c2); ocupado = false; }
  })();
  return { ok: true };
}

// al arrancar: un «publicando» viejo = el panel se cerró a mitad. No se reintenta solo (podría duplicar): se avisa y el usuario revisa Instagram.
try {
  const c = colaLeer(); let cambio = false;
  for (const it of c) if (it.estado === 'publicando') { it.estado = 'error'; it.error = 'Se interrumpió al reiniciar el panel. Revisa en Instagram si salió antes de volver a publicar.'; cambio = true; }
  if (cambio) colaGuardar(c);
} catch { /* sin cola todavía */ }


// PRUEBA sin publicar: crea el contenedor de Instagram, sube el video y espera que lo acepte. NO llama a media_publish: no sale nada en la cuenta.
export async function probarSubida(clipId, cfg = configMeta(), log = () => {}) {
  const { mp4 } = rutaClip(clipId);
  if (!fs.existsSync(mp4)) throw new Error('No encuentro ' + clipId + '.mp4');
  const cont = await graph(cfg, 'POST', `/${cfg.igId}/media`, { media_type: 'REELS', upload_type: 'resumable', caption: '(prueba, no se publica)', share_to_feed: 'true' });
  log('contenedor creado; subiendo ' + Math.round(fs.statSync(mp4).size / 1048576) + ' MB…');
  await subirBinario(cont.uri || `https://rupload.facebook.com/ig-api-upload/${cfg.version}/${cont.id}`, cfg, mp4);
  for (let k = 0; k < 60; k++) {
    const st = await graph(cfg, 'GET', `/${cont.id}`, { fields: 'status_code,status' });
    log('estado: ' + st.status_code);
    if (st.status_code === 'FINISHED') return { ok: true };
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') return { ok: false, error: st.status || st.status_code };
    await ESPERA(5000);
  }
  return { ok: false, error: 'tardó demasiado procesando' };
}

// ---------- uso a mano ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = configMeta();
  if (flag('probar')) {
    if (!cfg.token) { console.error('ERROR Falta META_IG_TOKEN en .env (copia .env.example a .env y llénalo).'); process.exit(1); }
    probar(cfg).then((o) => { console.log('Conexión OK:'); if (o.facebook) console.log('  Facebook:', o.facebook.name, o.facebook.link || ''); if (o.instagram) console.log('  Instagram: @' + o.instagram.username); })
      .catch((e) => { console.error('ERROR ' + e.message); process.exit(1); });
  } else {
    const id = process.argv[2];
    if (!id || id.startsWith('--')) { console.error('Uso: node publicar-meta.mjs --probar | <clip> [--redes instagram,facebook] [--forzar]'); process.exit(1); }
    if (!cfg.configurado) { console.error('ERROR Falta en .env: ' + cfg.faltan.join(', ')); process.exit(1); }
    const cola = colaLeer();
    let it = cola.find((x) => x.clip === id);
    if (!it && !flag('forzar')) { console.error('ERROR ' + id + ' no está aprobado en la cola (apruébalo en el dashboard o usa --forzar).'); process.exit(1); }
    if (!it) it = aprobar(id);
    if (arg('redes', '')) it.redes = arg('redes', '').split(',');
    publicarItem(it, cfg, console.log).then((ok) => { it.estado = ok ? 'publicado' : 'error'; if (ok) it.publicadoEn = Date.now(); const c2 = colaLeer(); const k = c2.findIndex((x) => x.clip === id); if (k >= 0) c2[k] = it; else c2.push(it); colaGuardar(c2); process.exit(ok ? 0 : 1); });
  }
}
