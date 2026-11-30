// grabador.mjs — graba el directo 24/7 en TROZOS baratos (360p + audio) bajando los segmentos HLS de YouTube tal cual (sin recodificar, casi sin CPU).
//   · cada trozo = N minutos; se nombra con la hora RD del primer segmento: 1_GRABACIONES/trozos/AAAAMMDD_HHMMSS.mp4
//   · anota en trozos.json la secuencia del primer segmento y la duración de cada uno → después se puede pedir ESE tramo en 1080p (hls.mjs)
//   · si se pierden segmentos, cierra el trozo y abre otro (los tiempos nunca se desfasan)
//   · escribe 1_GRABACIONES/estado.json (lo lee el panel), se pausa si queda poco disco, borra lo viejo (nunca lo que tiene clips)
//   · al cerrar cada trozo lanza analizar-trozo.mjs (los momentos aparecen solos en el panel)
//   · si el directo se cae o el link caduca, espera y vuelve a intentar solo. En Mac no deja dormir la máquina (caffeinate).
// Uso: node grabador.mjs [--minutos 15] [--atras 0] [--sin-analisis] [--sin-clips] [--auto-min 7.5] [--auto-max 4]
//   --atras N : al arrancar, empieza N minutos ATRÁS (lo que YouTube guarda en su ventana DVR, máx. ~60)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIRS, ROOT, CFG_FILE, rj, wj, libreGB, arg, flag } from './common.mjs';
import { fuentesDirecto, leerPlaylist, bajarSegmento, nombreRD, unir } from './hls.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const MIN = Math.max(2, +arg('minutos', 10)); // trozos cortos: los clips se hacen mientras YouTube aún tiene el tramo en 1080p
const ATRAS = Math.max(0, Math.min(60, +arg('atras', 0)));
const TROZOS = path.join(DIRS.grab, 'trozos'), PARTES = path.join(DIRS.grab, '_partes');
const ESTADO = path.join(DIRS.grab, 'estado.json'), IDX = path.join(DIRS.grab, 'trozos.json'), PIDF = path.join(DIRS.grab, 'grabador.pid');
fs.mkdirSync(TROZOS, { recursive: true }); fs.mkdirSync(PARTES, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toLocaleTimeString('es-DO', { timeZone: 'America/Santo_Domingo' }), ...a);

const cfgG = () => { const c = rj(CFG_FILE, {}) || {}; const g = c.grabacion || {}; return { link: (c.directo && c.directo.link) || 'https://www.youtube.com/watch?v=Dxi1CRQMQZo', calidad: g.calidad || '360p', ventanaHoras: g.ventanaHoras || 48, discoMinimoGB: g.discoMinimoGB || 15 }; };

// ---- un solo grabador a la vez ----
const otro = rj(PIDF, null);
if (otro && otro.pid && otro.pid !== process.pid) { try { process.kill(otro.pid, 0); console.error('ERROR Ya hay un grabador corriendo (pid ' + otro.pid + ').'); process.exit(1); } catch { /* murió: seguimos */ } }
wj(PIDF, { pid: process.pid, desde: Date.now() });
if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-s', '-m', '-w', String(process.pid)], { stdio: 'ignore' }).unref();

const st = { estado: 'arrancando', desde: Date.now(), actualizado: Date.now(), calidad: null, hq: null, trozoActual: null, segsEnTrozo: 0, ultimoSeq: null, retrasoSeg: 0, alerta: null, minutosPorTrozo: MIN };
const guardarEstado = (extra = {}) => { Object.assign(st, extra, { actualizado: Date.now() }); try { wj(ESTADO, st); } catch { /* el panel volverá a leer */ } };

// ---- trozo en curso ----
let trozo = null; // { nombre, inicio(ms), seq0, durs:[], vF, aF }
let calidadDesc = '';
function abrirTrozo(seg) {
  const nombre = nombreRD(seg.pdt || Date.now());
  trozo = { nombre, inicio: seg.pdt || Date.now(), seq0: seg.seq, durs: [], vF: path.join(PARTES, nombre + '.v.ts'), aF: path.join(PARTES, nombre + '.a.aac'), conVideo: cfgG().calidad !== 'audio' };
  for (const f of [trozo.vF, trozo.aF]) fs.rmSync(f, { force: true });
  log('Trozo nuevo:', nombre, '(secuencia ' + seg.seq + ')');
  guardarEstado({ trozoActual: nombre + '.mp4', segsEnTrozo: 0 });
}
async function cerrarTrozo(motivo = '') {
  if (!trozo) return;
  const t = trozo; trozo = null;
  guardarEstado({ trozoActual: null, segsEnTrozo: 0 });
  if (!t.durs.length) return;
  const seg = t.durs.reduce((a, b) => a + b, 0);
  if (seg < 20) { log('Trozo muy corto, lo descarto:', t.nombre); for (const f of [t.vF, t.aF]) fs.rmSync(f, { force: true }); return; }
  const archivo = t.nombre + '.mp4', destino = path.join(TROZOS, archivo);
  const r = await unir(t.conVideo ? t.vF : null, t.aF, destino);
  if (r.code !== 0 || !fs.existsSync(destino)) { log('ERROR no pude unir el trozo', t.nombre, r.stderr.slice(-200)); guardarEstado({ alerta: 'No pude unir el trozo ' + t.nombre }); return; }
  for (const f of [t.vF, t.aF]) fs.rmSync(f, { force: true });
  const idx = rj(IDX, []) || [];
  idx.push({ archivo, inicio: new Date(t.inicio).toISOString(), segundos: Math.round(seg * 10) / 10, seq0: t.seq0, durs: t.durs.map((d) => Math.round(d * 1000) / 1000), calidad: calidadDesc, analizado: false });
  wj(IDX, idx);
  log(`Trozo listo: ${archivo} · ${Math.round(seg / 60)} min · ${(fs.statSync(destino).size / 1048576).toFixed(0)} MB${motivo ? ' · ' + motivo : ''}`);
  limpiarViejos();
  if (!flag('sin-analisis')) encolarAnalisis(archivo);
}

// ---- trabajo automático (uno a la vez): buscar momentos → hacer los mejores clips en 1080p ANTES de que salgan de la ventana DVR (~1 h) ----
const AUTO_MIN = +arg('auto-min', 7.5), AUTO_MAX = +arg('auto-max', 4); // puntos mínimos y máximo de clips automáticos por trozo
// ---- pausa (la pone el panel en 1_GRABACIONES/pausa.json): todo = no graba ni hace clips · clips = sigue grabando pero no hace clips ----
const PAUSA_F = path.join(DIRS.grab, 'pausa.json');
let _pausaT = 0, _pausa = { todo: false, clips: false };
const leerPausa = () => { if (Date.now() - _pausaT > 800) { _pausa = { todo: false, clips: false, ...(rj(PAUSA_F, {}) || {}) }; _pausaT = Date.now(); } return _pausa; };
const cola = []; let ocupado = false;
const COLA_F = path.join(DIRS.grab, 'cola.json'); let actualT = null; const historial = [];
const publicarCola = () => { try { wj(COLA_F, { actualizado: Date.now(), actual: actualT, pendientes: cola, historial: historial.slice(-40) }); } catch { } };
function encolarAnalisis(archivo) { cola.push({ tipo: 'analizar', archivo, encolado: Date.now() }); publicarCola(); siguiente(); }
function correr(script, args, etiqueta) {
  return new Promise((resolve) => {
    const lf = fs.openSync(path.join(ROOT, '_notas', 'analisis.log'), 'a');
    const p = spawn(process.execPath, [path.join(aqui, script), ...args], { env: { ...process.env, GTA_DIR: ROOT }, stdio: ['ignore', lf, lf], windowsHide: true });
    p.on('close', (code) => { fs.closeSync(lf); if (code !== 0) log('AVISO falló: ' + etiqueta + ' (mira _notas/analisis.log)'); resolve(code); });
  });
}
async function siguiente() {
  if (ocupado || !cola.length) return;
  const PZ = leerPausa(); if (PZ.todo || PZ.clips) return; // en pausa: lo pendiente espera (lo que se venza se descarta solo al reanudar)
  ocupado = true; // UNA tarea a la vez (sin esto se lanzaban varias en paralelo)
  // 1) descartar lo que ya no se puede hacer en 1080p (YouTube guarda ~1 h): nunca clips automáticos en baja calidad
  const VENTANA = 55 * 60e3, ahora = Date.now();
  const idxT = rj(IDX, []) || [], momT = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
  const finTrozo = (a) => { const t = idxT.find((x) => x.archivo === a); return t ? Date.parse(t.inicio) + (t.segundos || 0) * 1000 : ahora; };
  const tsMom = (id) => { const m = momT.find((x) => x.id === id); return m && m.ts ? Date.parse(m.ts) : ahora; };
  const saltados = [];
  for (let k = cola.length - 1; k >= 0; k--) {
    const t = cola[k];
    const viejo = t.tipo === 'analizar' ? ahora - finTrozo(t.archivo) > VENTANA - 5 * 60e3 : ahora - tsMom(t.id) > VENTANA;
    if (viejo) { saltados.push(t.archivo || t.id); cola.splice(k, 1); if (t.tipo === 'analizar') { const e = idxT.find((x) => x.archivo === t.archivo); if (e) e.saltado = true; } }
  }
  if (saltados.length) { wj(IDX, idxT); log(`Salto ${saltados.length} tareas atrasadas (YouTube ya no tiene esos tramos en 1080p): ${saltados.slice(0, 6).join(', ')}${saltados.length > 6 ? '…' : ''}`); }
  if (!cola.length) { ocupado = false; publicarCola(); return; }
  // 2) prioridad: clips (los que vencen antes primero) y luego el trozo MÁS RECIENTE
  cola.sort((a, b) => (a.tipo === b.tipo ? (a.tipo === 'clip' ? tsMom(a.id) - tsMom(b.id) : finTrozo(b.archivo) - finTrozo(a.archivo)) : a.tipo === 'clip' ? -1 : 1));
  const t = cola.shift();
  actualT = { ...t, desde: Date.now() }; publicarCola();
  if (t.tipo === 'analizar') {
    log('Buscando momentos en', t.archivo, '…');
    const code = await correr('analizar-trozo.mjs', [t.archivo, '--top', '8'], 'análisis de ' + t.archivo);
    if (actualT) actualT.ok = code === 0;
    if (code === 0 && !flag('sin-clips')) {
      const mom = (rj(path.join(DIRS.momentos, 'momentos.json'), []) || []).filter((m) => m.trozo === t.archivo && (!m.estado || m.estado === 'nuevo') && (m.score || 0) >= AUTO_MIN);
      mom.sort((a, b) => b.score - a.score).slice(0, AUTO_MAX).sort((a, b) => a.t0 - b.t0).forEach((m) => cola.unshift({ tipo: 'clip', id: m.id, score: m.score, hora: m.hora, encolado: Date.now() }));
      log(`Momentos listos de ${t.archivo} · ${Math.min(mom.length, AUTO_MAX)} clips automáticos en cola`);
    }
  } else if (t.tipo === 'clip') {
    log('Haciendo clip de', t.id, '(puntos ' + t.score + ') en alta calidad…');
    const code = await correr('hacer-clip.mjs', [t.id, '--solo-hq'], 'clip ' + t.id);
    if (actualT) actualT.ok = code === 0;
    if (code === 0) log('Clip listo:', t.id); else log('No hice', t.id, '(sin 1080p o error; mira _notas/analisis.log)');
  }
  if (actualT) historial.push({ ...actualT, fin: Date.now() }); actualT = null; publicarCola();
  ocupado = false;
  siguiente();
}

// ---- al arrancar: retomar lo que quedó pendiente (trozos sin analizar / buenos momentos sin clip) mientras sigan en la ventana HQ de ~1 h ----
// ¿ya lo está haciendo otro proceso? (progreso.json con su pid vivo)
function enCurso(f) { const p = rj(f, null); if (!p || p.estado !== 'trabajando' || !p.pid) return false; try { process.kill(p.pid, 0); return true; } catch { return false; } }
function retomarPendientes() {
  if (flag('sin-analisis')) return;
  const idx = rj(IDX, []) || [];
  const mom = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
  const limite = Date.now() - 50 * 60e3;
  for (const t of idx) {
    if (!fs.existsSync(path.join(TROZOS, t.archivo))) continue;
    const fin = Date.parse(t.inicio) + (t.segundos || 0) * 1000;
    if (fin < limite) continue;
    if (!t.analizado && enCurso(path.join(DIRS.momentos, '_trabajo', t.archivo.replace(/\.[^.]+$/, ''), 'progreso.json'))) { log('El análisis de', t.archivo, 'ya está corriendo: sus clips se retoman al terminar'); setTimeout(retomarTarde, 60000); continue; }
    if (!t.analizado) { log('Retomo el análisis pendiente de', t.archivo); cola.push({ tipo: 'analizar', archivo: t.archivo, encolado: Date.now() }); continue; }
    if (flag('sin-clips')) continue;
    mom.filter((m) => m.trozo === t.archivo && (!m.estado || m.estado === 'nuevo') && (m.score || 0) >= AUTO_MIN && Date.parse(m.ts) > limite)
      .sort((a, b) => b.score - a.score).slice(0, AUTO_MAX)
      .filter((m) => !enCurso(path.join(DIRS.clips, m.id, 'progreso.json')))
      .forEach((m) => { log('Retomo el clip pendiente de', m.id); cola.push({ tipo: 'clip', id: m.id, score: m.score, hora: m.hora, encolado: Date.now() }); });
  }
  publicarCola(); siguiente();
}
retomarPendientes();
// si al arrancar había un análisis corriendo en otro proceso, cuando termine se encolan sus clips
function retomarTarde() {
  const idx = rj(IDX, []) || [];
  const corriendo = idx.some((t) => !t.analizado && enCurso(path.join(DIRS.momentos, '_trabajo', t.archivo.replace(/\.[^.]+$/, ''), 'progreso.json')));
  if (corriendo) { setTimeout(retomarTarde, 60000); return; }
  const ya = new Set([...cola.map((t) => t.id), actualT && actualT.id].filter(Boolean));
  const mom = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
  const limite = Date.now() - 50 * 60e3;
  mom.filter((m) => (!m.estado || m.estado === 'nuevo') && (m.score || 0) >= AUTO_MIN && Date.parse(m.ts) > limite && !ya.has(m.id) && !enCurso(path.join(DIRS.clips, m.id, 'progreso.json')))
    .sort((a, b) => b.score - a.score).slice(0, AUTO_MAX)
    .forEach((m) => { log('Clip pendiente del análisis anterior:', m.id); cola.push({ tipo: 'clip', id: m.id, score: m.score, hora: m.hora, encolado: Date.now() }); });
  publicarCola(); siguiente();
}

// ---- borrar lo viejo (nunca un trozo con momentos aprobados o clips) ----
function limpiarViejos() {
  const { ventanaHoras } = cfgG();
  const limite = Date.now() - ventanaHoras * 3600e3;
  const mom = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
  const protegidos = new Set(mom.filter((m) => m.estado === 'aprobado' || m.clip).map((m) => m.trozo));
  const idx = rj(IDX, []) || [];
  const quedan = [];
  for (const t of idx) {
    const f = path.join(TROZOS, t.archivo);
    if (Date.parse(t.inicio) < limite && !protegidos.has(t.archivo)) { fs.rmSync(f, { force: true }); log('Borrado por viejo:', t.archivo); continue; }
    quedan.push(t);
  }
  if (quedan.length !== idx.length) wj(IDX, quedan);
}

// ---- limpieza CADA HORA: borra las grabaciones y archivos de trabajo de donde salieron los clips; los clips (4_LISTOS) se quedan ----
// Solo borra lo que tiene más de LIMPIEZA_MIN minutos y ya no se necesita (analizado, sin clips pendientes, nada corriendo).
const LIMPIEZA_MIN = +arg('limpieza-min', 60);
const LIMPIEZA_LISTO_MIN = +arg('limpieza-listo-min', 15); // una grabación YA ANALIZADA (y sin clips en curso) o una carpeta de trabajo terminada se borra a los 15 min: los clips salen del directo en 1080p, no de esta grabación
const tamDir = (d) => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); n += e.isDirectory() ? tamDir(f) : fs.statSync(f).size; } } catch { } return n; };
function limpiezaHoraria() {
  if (flag('sin-limpieza')) return;
  const limite = Date.now() - LIMPIEZA_MIN * 60e3, limiteListo = Date.now() - LIMPIEZA_LISTO_MIN * 60e3;
  const mom = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
  const ocupadoTrozo = new Set([...cola, actualT].filter(Boolean).flatMap((t) => (t.archivo ? [t.archivo] : (mom.find((m) => m.id === t.id) || {}).trozo ? [(mom.find((m) => m.id === t.id) || {}).trozo] : [])));
  let libre = 0, nT = 0, nC = 0, nA = 0;
  // 1) trozos del directo: cualquier grabación cerrada hace más de LIMPIEZA_MIN min, analizada o no (pasada la hora YouTube ya no da ese tramo en 1080p: no sirve para clips).
  //    Se revisa el ARCHIVO (su fecha), no solo la lista: así tampoco quedan trozos huérfanos o de cuando el Mac estuvo dormido.
  const idx = rj(IDX, []) || [];
  const enUsoArch = (arch) => ocupadoTrozo.has(arch) || (trozo && trozo.nombre + '.mp4' === arch) || mom.some((m) => m.trozo === arch && enCurso(path.join(DIRS.clips, m.id, 'progreso.json')));
  for (const n of (fs.existsSync(TROZOS) ? fs.readdirSync(TROZOS) : [])) {
    if (!/\.(mp4|mkv|ts|m4a|aac)$/i.test(n)) continue;
    const f = path.join(TROZOS, n), st = fs.statSync(f);
    const analizada = (idx.find((x) => x.archivo === n) || {}).analizado;
    if (st.mtimeMs > (analizada ? limiteListo : limite) || enUsoArch(n)) continue;
    libre += st.size; fs.rmSync(f, { force: true }); nT++;
    const t = idx.find((x) => x.archivo === n); if (t) t.borrado = new Date().toISOString();
  }
  if (nT) wj(IDX, idx);
  // restos de trozos a medio armar (de una caída del grabador): los de más de 3 h
  try { const dp = path.join(DIRS.grab, '_partes'); for (const n of (fs.existsSync(dp) ? fs.readdirSync(dp) : [])) { const f = path.join(dp, n), st = fs.statSync(f); if (st.mtimeMs < Date.now() - 3 * 3600e3 && !(trozo && n.startsWith(trozo.nombre))) { libre += st.size; fs.rmSync(f, { force: true }); } } } catch { /* nada */ }
  // 2) carpetas de trabajo de los clips (tramo HQ, capas, transcripción) y 3) del análisis
  for (const [base, prog, cuenta] of [[DIRS.clips, 'progreso.json', 'c'], [path.join(DIRS.momentos, '_trabajo'), 'progreso.json', 'a']]) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base)) {
      const dir = path.join(base, d);
      if (!fs.statSync(dir).isDirectory()) continue;
      if (enCurso(path.join(dir, prog))) continue;
      if (fs.statSync(dir).mtimeMs > limiteListo) continue;
      if (cuenta === 'c' && [...cola, actualT].some((t) => t && t.id === d)) continue;
      libre += tamDir(dir); fs.rmSync(dir, { recursive: true, force: true });
      if (cuenta === 'c') nC++; else nA++;
    }
  }
  if (nT + nC + nA) log(`Limpieza: borré ${nT} grabaciones, ${nC} carpetas de clips y ${nA} de análisis · liberé ${(libre / 1073741824).toFixed(2)} GB`);
}
setTimeout(limpiezaHoraria, 2 * 60e3);
setInterval(limpiezaHoraria, 10 * 60e3); // cada 10 min (antes cada hora: una grabación podía vivir casi 2 h)

// ---- parar limpio ----
let parando = false;
async function parar(sig) {
  if (parando) return; parando = true;
  log('Parando (' + sig + ')…');
  await cerrarTrozo('grabador parado');
  guardarEstado({ estado: 'parado' });
  try { fs.rmSync(PIDF, { force: true }); } catch { }
  process.exit(0);
}
process.on('SIGINT', () => parar('SIGINT'));
process.on('SIGTERM', () => parar('SIGTERM'));

// ---- bucle principal ----
let fu = null, fuT = 0, ultimo = null, fallos = 0;
log(`Grabador listo · trozos de ${MIN} min${ATRAS ? ' · empiezo ' + ATRAS + ' min atrás' : ''}`);
while (!parando) {
  const PZ = leerPausa(), modoPausa = PZ.todo ? 'todo' : PZ.clips ? 'clips' : null;
  if (st.pausa !== modoPausa) { guardarEstado({ pausa: modoPausa }); log(modoPausa === 'todo' ? 'PAUSA: dejo de grabar y de hacer clips' : modoPausa === 'clips' ? 'PAUSA de clips: sigo grabando, no hago clips' : 'Reanudo'); }
  if (PZ.todo) {
    if (trozo) await cerrarTrozo('en pausa');
    ultimo = null; // al reanudar empieza desde el directo en vivo: no recupera lo que pasó durante la pausa
    guardarEstado({ estado: 'pausado', alerta: null });
    await espera(2000); continue;
  }
  if (!PZ.clips && cola.length && !ocupado) siguiente(); // se reanudaron los clips: retomar la cola
  const c = cfgG();
  const libre = libreGB(DIRS.grab);
  if (libre != null && libre < c.discoMinimoGB) {
    await cerrarTrozo('poco disco');
    guardarEstado({ estado: 'pausado', alerta: `Pausado: quedan ${libre} GB (mínimo ${c.discoMinimoGB} GB). Libera espacio o baja la ventana de borrado.` });
    await espera(60000); continue;
  }
  if (!fu || Date.now() - fuT > 3 * 3600e3) {
    fu = await fuentesDirecto(c.link, c.calidad); fuT = Date.now();
    if (!fu.vivo) {
      log('Esperando el directo:', fu.motivo);
      await cerrarTrozo('el directo no está en vivo');
      guardarEstado({ estado: 'esperando_directo', alerta: fu.motivo }); fu = null;
      await espera(60000); continue;
    }
    calidadDesc = fu.calidadDesc;
    guardarEstado({ estado: 'grabando', calidad: fu.calidadDesc, hq: fu.hqDesc, alerta: null });
    log('Directo:', fu.titulo, '· grabo', fu.calidadDesc, '· disponible en', fu.hqDesc);
  }
  let pv, pa;
  try { [pv, pa] = await Promise.all([c.calidad === 'audio' ? Promise.resolve(null) : leerPlaylist(fu.video), leerPlaylist(fu.audio)]); fallos = 0; }
  catch (e) {
    fallos++; log('AVISO no pude leer el playlist:', e.message, '(intento ' + fallos + ')');
    if (e.status === 403 || e.status === 404 || fallos >= 3) fu = null; // link caducado o directo reiniciado: pedir URLs nuevas
    guardarEstado({ alerta: fallos >= 3 ? 'Problemas para leer el directo; reintentando…' : null });
    await espera(5000); continue;
  }
  const ma = new Map(pa.map((s) => [s.seq, s]));
  const base = pv || pa;
  let nuevos = base.filter((s) => ma.has(s.seq) && (ultimo == null || s.seq > ultimo));
  if (ultimo == null && nuevos.length) nuevos = nuevos.slice(-Math.max(1, Math.round((ATRAS * 60) / (nuevos[0].dur || 5))));
  for (const s of nuevos) {
    if (parando) break;
    if (trozo && s.seq !== ultimo + 1) await cerrarTrozo(`se saltaron ${s.seq - ultimo - 1} segmentos`);
    if (!trozo) abrirTrozo(s);
    try {
      const [v, a] = await Promise.all([pv ? bajarSegmento(s.url) : null, bajarSegmento(ma.get(s.seq).url)]);
      if (v) fs.appendFileSync(trozo.vF, v);
      fs.appendFileSync(trozo.aF, a);
    } catch (e) {
      log('AVISO no pude bajar el segmento', s.seq, e.message);
      if (e.status === 403) { fu = null; break; }
      continue; // el próximo segmento cerrará el trozo por el salto
    }
    trozo.durs.push(s.dur); ultimo = s.seq;
    const fin = base[base.length - 1];
    guardarEstado({ estado: 'grabando', segsEnTrozo: trozo.durs.length, ultimoSeq: s.seq, retrasoSeg: Math.round((fin.seq - s.seq) * (s.dur || 5)) });
    if (trozo.durs.reduce((x, y) => x + y, 0) >= MIN * 60) await cerrarTrozo();
  }
  guardarEstado();
  await espera(nuevos.length > 3 ? 200 : 2500);
}
