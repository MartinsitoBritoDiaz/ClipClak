// analizar-trozo.mjs — de UN trozo grabado del directo a los MOMENTOS candidatos (2_MOMENTOS\momentos.json), sin bajar nada de internet.
// Filtro barato primero, Whisper solo en lo que parece un momento (transcribir todo en esta laptop sería muy lento):
//   1) audio → volumen, agudos (gritos) y voz por segundo     (senales-audio.py)
//   2) imagen → cuánto cambia la pantalla (1 cuadro clave cada 2 s; si el trozo solo tiene audio se salta)
//   3) ventanas de 20 s puntuadas con esas señales → los mejores tramos (separados ≥ 60 s)
//   4) Whisper small SOLO en esos tramos + palabras clave (mentira, nominado, «respeta»…) → puntuación final y tipo de momento
//   5) 4 cuadros por momento + caras visibles (YuNet) → 2_MOMENTOS\cuadros\
// Uso: node analizar-trozo.mjs <nombre_del_trozo | ruta> [--top 8] [--ventana 20] [--sep 60] [--max 75] [--sin-whisper]
// Imprime PASO k/5 … y al final ANALISIS_LISTO <ruta de momentos.json>.   Variable GTA_DIR = carpeta del proyecto.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tituloDominicano } from './titulos.mjs';
import { DIRS, PY, FFMPEG, CARAS_MODELO, FUENTE, facePy, seguirProgreso, probe, rj, wj, arg, flag, run } from './common.mjs';
import { PESOS_JUEGO, LEXICO_JUEGO, tituloJuego } from './perfiles.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
// fuente adicional de tipo «juego» (GTA VI…): otra lógica de búsqueda, sin caras y con títulos de juego. El proyecto principal no entra aquí (FUENTE = null).
const JUEGO = !!(FUENTE && FUENTE.perfil === 'juego');
const PREFIJO = FUENTE ? (FUENTE.prefijo || '') : '';
const EN_VIVO = !FUENTE || FUENTE.tipo === 'live'; // un video grabado (VOD) no tiene «hora del reloj»: se muestra el minuto del video
const hmsC = (t) => { t = Math.max(0, Math.round(t)); const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
const TOP = +arg('top', 8), WIN = +arg('ventana', 20), SEP = +arg('sep', 60), MAXDUR = +arg('max', 75);
const entrada = process.argv[2];
if (!entrada) { console.error('ERROR Falta el nombre del trozo (carpeta 1_GRABACIONES/trozos).'); process.exit(1); }
const archivo = fs.existsSync(entrada) ? path.resolve(entrada) : path.join(DIRS.grab, 'trozos', path.basename(entrada));
if (!fs.existsSync(archivo)) { console.error('ERROR No encuentro el trozo: ' + archivo); process.exit(1); }
const nombre = path.basename(archivo);
const base = nombre.replace(/\.[^.]+$/, '');
const W = path.join(DIRS.momentos, '_trabajo', base);
fs.mkdirSync(W, { recursive: true });
seguirProgreso(path.join(W, 'progreso.json'), { tipo: 'analisis', trozo: nombre });
fs.mkdirSync(path.join(DIRS.momentos, 'cuadros'), { recursive: true });
const FACE_PY = facePy();
const ent = { ...process.env, PYTHONIOENCODING: 'utf-8', FFMPEG_BIN: process.env.FFMPEG_BIN || FFMPEG, CARAS_MODELO };
const z = (arr) => { const m = arr.reduce((x, y) => x + y, 0) / (arr.length || 1); const sd = Math.sqrt(arr.reduce((x, y) => x + (y - m) ** 2, 0) / (arr.length || 1)) || 1; return arr.map((v) => (v - m) / sd); };
const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
const t0Real = Date.now();
const seg = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// hora del trozo: trozos.json (inicio) o el nombre AAAAMMDD_HHMMSS (hora RD)
function inicioDelTrozo() {
  const idx = rj(path.join(DIRS.grab, 'trozos.json'), []) || [];
  const k = idx.find((t) => t.archivo === nombre);
  if (k && k.inicio) return new Date(k.inicio);
  const m = /(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(nombre);
  if (m) return new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}-04:00`);
  return new Date(fs.statSync(archivo).mtimeMs - 1800000);
}
const inicio = inicioDelTrozo();
const DESDE = ((rj(path.join(DIRS.grab, 'trozos.json'), []) || []).find((t) => t.archivo === nombre) || {}).desde || 0; // segundos desde el inicio del video (solo videos cortados en trozos)
const horaDe = (t) => (EN_VIVO ? new Date(inicio.getTime() + t * 1000).toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'America/Santo_Domingo' }) : 'min ' + hmsC(DESDE + t));
const isoDe = (t) => new Date(inicio.getTime() + t * 1000).toISOString();

const info = probe(archivo);
console.log(`TRABAJO ${W}`);
console.log(`Trozo ${nombre}: ${Math.round(info.duration / 60)} min · ${info.tieneVideo ? info.width + '×' + info.height : 'solo audio'} · ${info.sizeMB} MB`);

// ---- 1) señales de audio ----
console.log('PASO 1/5 Midiendo volumen, gritos y voz…');
const fSen = path.join(W, 'senales.json');
if (!fs.existsSync(fSen) || flag('rehacer')) {
  const r = await run(PY, [path.join(aqui, 'senales-audio.py'), archivo, fSen], { env: ent, onLine: (s, l) => { if (/^(PROGRESO|AVISO)/.test(l)) console.log(l); } });
  if (r.code !== 0 || !fs.existsSync(fSen)) { console.error('ERROR No pude medir el audio. ' + r.stderr.slice(-300)); process.exit(1); }
}
const sen = rj(fSen);
const T = sen.segundos;

// ---- 2) imagen ----
console.log('PASO 2/5 Mirando cuánto se mueve la imagen…');
let vis = new Array(T).fill(0);
if (info.tieneVideo) {
  const diff = await new Promise((resolve) => {
    const FR = 64 * 36, p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', archivo, '-vf', 'fps=1,scale=64:36,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true });
    const out = []; let prev = null, carry = Buffer.alloc(0);
    p.stdout.on('data', (d) => { const b = carry.length ? Buffer.concat([carry, d]) : d; let o = 0; while (b.length - o >= FR) { const f = b.subarray(o, o + FR); o += FR; let s = 0; if (prev) for (let i = 0; i < FR; i++) s += Math.abs(f[i] - prev[i]); out.push(prev ? s / FR : 0); prev = Buffer.from(f); } carry = b.subarray(o); });
    p.on('error', () => resolve(out)); p.on('close', () => resolve(out));
  });
  for (let k = 0; k < diff.length; k++) if (k < T) vis[k] = diff[k]; // 1 muestra por segundo (todos los cuadros, no solo los clave): mide el movimiento real de la gente
}

// ---- 3) ventanas ----
console.log(`PASO 3/5 Puntuando ventanas de ${WIN} s…`);
const R = 120, db = sen.rms;
const sobre = db.map((v, t) => { const w = db.slice(Math.max(0, t - R), Math.min(T, t + R + 1)); return Math.max(0, v - mediana(w)); });
const zl = z(sobre), zh = z(sen.hf.map((v) => Math.max(0, v))), zv = z(sen.voz), zi = z(vis);
const cand = [];
for (let s = 0; s + WIN <= T; s += 5) {
  let l = 0, h = 0, v = 0, im = 0, sil = 0;
  for (let t = s; t < s + WIN; t++) { l += Math.max(0, zl[t]); h += Math.max(0, zh[t] * (sen.voz[t] > 0.3 ? 1 : 0.3)); v += Math.max(0, zv[t]); im += Math.max(0, zi[t]); if (db[t] < -50) sil++; }
  const f = (x) => x / WIN;
  const PS = JUEGO ? PESOS_JUEGO : { sonido: 0.9, gritos: 0.9, voz: 0.35, imagen: 1.5, silencio: 1.5 } // 2026-11-29: lo que más se mueve en pantalla rinde más; el puro hablar (voz) rinde menos;
  const score = PS.sonido * f(l) + PS.gritos * f(h) + PS.voz * f(v) + (info.tieneVideo ? PS.imagen * f(im) : 0) - PS.silencio * f(sil);
  cand.push({ start: s, end: s + WIN, raw: score, sonido: f(l), gritos: f(h), voz: f(v), imagen: f(im) });
}
cand.sort((a, b) => b.raw - a.raw);
const pre = [];
for (const c of cand) { if (c.raw <= 0.15) break; if (pre.some((s) => Math.abs(s.start - c.start) < SEP)) continue; pre.push(c); if (pre.length >= TOP * 2) break; }
console.log(`  ${pre.length} tramos candidatos (de ${cand.length} ventanas).`);

// ---- 4) Whisper solo en los candidatos + palabras clave ----
// pesos ajustados con lo que funciona en la página (2026-11-24): coqueteo/química entre dos personas es lo más visto
const LEXICO_REALITY = [
  ['romance', 2.1, /\b(amor|mi amor|beso|besar|besito|novi[oa]|te quiero|te amo|me gustas|me encantas|enamorad[oa]|celos|celos[oa]|celoso|química|quimica|coquet\w*|lind[oa]|bonit[oa]|hermos[oa]|guap[oa]|papi|mami|mamacita|bebé|bebe|cariño|abraz\w*|pareja|cita|soltera|soltero|ex\b|juntos|ligar|ligando)\w*\b/i],
  ['pelea', 2.0, /\b(mentira|mentiroso|mentirosa|respeta|c[aá]llate|no me hables|sinverg[uü]enza|maldit[oa]|idiota|est[uú]pid[oa]|basura|falso|falsa|traici[oó]n|traidor|traidora|hip[oó]crita|vete|l[aá]rgate|pelea|me tienes|ya basta|no me grites|te voy a)\w*\b/i],
  ['confesion', 1.6, /\b(te confieso|confieso|la verdad|te voy a decir|me enamor|me gusta|te quiero|perd[oó]n|lo siento|llor|secreto|nadie sabe)\w*\b/i],
  ['reto', 1.4, /\b(nominad[oa]|nominar|nominaci[oó]n|eliminad[oa]|eliminar|votaci[oó]n|voto|salvad[oa]|expulsad[oa]|prueba|reto|ganador|gan[eé]|perd[ií])\w*\b/i],
  ['gracioso', 1.0, /(ja ?ja|je ?je|\brisa\b|\bchiste\b|vergüenza|verguenza)/i],
];
const LEXICO = JUEGO ? LEXICO_JUEGO : LEXICO_REALITY;
// participantes en tendencia (6_PARTICIPANTES/prioridad.json): suman puntos si se dicen sus nombres en el momento. No quita nada a los demás.
const sinAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let PRIORIDAD = null;
if (!JUEGO && !FUENTE) {
  try {
    const cfg = rj(path.join(DIRS.gente, 'prioridad.json'), null);
    if (cfg && Array.isArray(cfg.personas) && cfg.personas.length) PRIORIDAD = { bono: +cfg.bonoPorNombre || 0.25, tope: +cfg.maximoBono || 0.5, personas: cfg.personas.map((p) => ({ persona: p.persona, re: new RegExp('(^|[^a-z])(' + (p.nombres || []).map((x) => sinAcento(x).replace(/[^a-z0-9]/g, '')).filter(Boolean).join('|') + ')(s)?([^a-z]|$)') })).filter((p) => p.re.source.includes('()') === false) };
  } catch (e) { console.log('AVISO no pude leer prioridad.json: ' + e.message); }
}
const bonoPrioridad = (txt) => { if (!PRIORIDAD) return { bono: 0, quienes: [] }; const t = sinAcento(txt), quienes = PRIORIDAD.personas.filter((p) => p.re.test(t)).map((p) => p.persona); return { bono: Math.min(PRIORIDAD.tope, quienes.length * PRIORIDAD.bono), quienes }; };
const palabrasClave = (txt) => { const hits = []; let bonus = 0, tipoTop = null, tmax = 0; for (const [tipo, peso, re] of LEXICO) { const g = new RegExp(re.source, 'g' + re.flags.replace('g', '')); const m = txt.match(g) || []; if (m.length) { hits.push(...new Set(m.map((x) => x.toLowerCase()))); const b = Math.min(3, m.length) * peso * 0.35; bonus += b; if (b > tmax) { tmax = b; tipoTop = tipo; } } } return { hits: [...new Set(hits)].slice(0, 6), bonus: Math.min(2.5, bonus), tipo: tipoTop }; };
let trans = [];
if (!flag('sin-whisper') && pre.length) {
  console.log(`PASO 4/5 Transcribiendo solo esos ${pre.length} tramos con Whisper (≈ ${Math.max(1, Math.round(pre.length * (WIN + 20) * 0.17 / 60))} min)…`);
  const tramos = pre.map((c, i) => ({ id: 'c' + i, start: Math.max(0, c.start - 8), end: Math.min(T, c.end + 12) }));
  fs.writeFileSync(path.join(W, 'tramos.json'), JSON.stringify(tramos));
  const fTr = path.join(W, 'transcripcion.json');
  const r = await run(PY, [path.join(aqui, 'transcribir-candidatos.py'), archivo, path.join(W, 'tramos.json'), fTr, ...(FUENTE && FUENTE.idioma ? ['--lang', FUENTE.idioma] : [])], { env: ent, onLine: (s, l) => { if (/^(PROGRESO|Cargando)/.test(l)) console.log(l); } });
  if (r.code === 0 && fs.existsSync(fTr)) trans = rj(fTr, []); else console.log('AVISO Whisper no terminó: sigo solo con las señales. ' + r.stderr.slice(-200));
} else console.log('PASO 4/5 (sin transcripción)');
const MA = /(ja ?ja ?ja)|(suscr[ií]b)|(gracias por ver)/i; // alucinaciones típicas de Whisper con ruido
pre.forEach((c, i) => {
  const tr = trans.find((x) => x.id === 'c' + i);
  const segs = (tr ? tr.segmentos : []).filter((s) => !s.dudosa || s.text.length > 25);
  const centro = segs.filter((s) => s.end > c.start && s.start < c.end);
  const texto = segs.map((s) => s.text).join(' ');
  c.texto = texto.slice(0, 600);
  const k = palabrasClave(texto);
  c.hits = k.hits; c.tipo = k.tipo; c.palabras = k.bonus;
  c.ruido = MA.test(texto) && texto.split(' ').length < 12;
  // límites: del inicio de la primera frase al final de la última que toca la ventana (con 1 s de aire)
  if (centro.length) { c.t0 = Math.max(0, centro[0].start - 1); c.t1 = Math.min(T, centro[centro.length - 1].end + 1.5); } else { c.t0 = c.start; c.t1 = c.end; }
  if (c.t1 - c.t0 < 15) c.t1 = Math.min(T, c.t0 + 15);
  if (c.t1 - c.t0 > MAXDUR) c.t1 = c.t0 + MAXDUR;
  const pr = bonoPrioridad(texto); c.prio = pr.bono; c.prioQuienes = pr.quienes;
  c.total = c.raw + c.palabras + c.prio - (c.ruido ? 1.5 : 0);
});
pre.sort((a, b) => b.total - a.total);
const elegidos = [];
for (const c of pre) { if (elegidos.some((e) => c.t0 < e.t1 && c.t1 > e.t0)) continue; elegidos.push(c); if (elegidos.length >= TOP) break; }
elegidos.sort((a, b) => a.t0 - b.t0);

// ---- 5) cuadros + caras ----
console.log(`PASO 5/5 Sacando cuadros y contando caras de ${elegidos.length} momentos…`);
const prev = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
let n = prev.reduce((m, x) => Math.max(m, +((/m(\d+)$/.exec(String(x.id)) || [])[1] || 0)), 0);
const nuevos = [];
for (const c of elegidos) {
  if (prev.some((x) => x.trozo === nombre && c.t0 < x.t1 && c.t1 > x.t0)) { console.log(`  (ya existía un momento en ${seg(c.t0)}; lo salto)`); continue; }
  const id = PREFIJO + 'm' + String(++n).padStart(4, '0');
  const cuadros = [];
  if (info.tieneVideo) for (let k = 0; k < 4; k++) {
    const t = c.t0 + ((k + 0.5) * (c.t1 - c.t0)) / 4, rel = `cuadros/${id}_${k + 1}.jpg`;
    await run(FFMPEG, ['-y', '-v', 'error', '-ss', String(t.toFixed(2)), '-i', archivo, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '5', path.join(DIRS.momentos, rel)]);
    if (fs.existsSync(path.join(DIRS.momentos, rel))) cuadros.push(rel);
  }
  let caras = null;
  if (cuadros.length && FACE_PY && CARAS_MODELO && !JUEGO) {
    const fCaras = path.join(W, `caras_${id}.json`);
    await run(FACE_PY, [path.join(aqui, 'caras.py'), 'imagenes', ...cuadros.map((q) => path.join(DIRS.momentos, q)), '--salida', fCaras], { env: ent });
    const j = rj(fCaras, null);
    caras = j ? Math.max(0, ...j.map((q) => (q.caras || []).length)) : null; // cuántas caras se ven como máximo en los 4 cuadros
    // lo que funciona: 2–3 personas de cerca; los planos abiertos con mucha gente rinden poco
    if (caras === 2 || caras === 3) c.total += 0.35; else if (caras != null && caras >= 7) c.total -= 0.3;
  }
  const por = [];
  if (c.sonido > 0.8) por.push('volumen alto'); if (c.gritos > 0.6) por.push('voces fuertes o gritos'); if (c.voz > 0.8) por.push('conversación seguida'); if (c.imagen > 0.8) por.push('mucho movimiento en pantalla');
  if (c.prioQuienes && c.prioQuienes.length) por.push('nombran a: ' + c.prioQuienes.join(', '));
  if (c.hits.length) por.push('dicen: ' + c.hits.map((h) => '«' + h + '»').join(', '));
  nuevos.push({ id, trozo: nombre, t0: +c.t0.toFixed(1), t1: +c.t1.toFixed(1), ts: isoDe(c.t0), hora: horaDe(c.t0), score: +Math.max(0, Math.min(10, c.total * 3)).toFixed(1),
    senales: { sonido: +c.sonido.toFixed(1), gritos: +c.gritos.toFixed(1), voz: +c.voz.toFixed(1), imagen: +c.imagen.toFixed(1), palabras: +c.palabras.toFixed(1) },
    razon: por.length ? por.join(' · ') : 'tramo con más actividad que lo normal', texto: c.texto, tipo: c.tipo || (JUEGO ? 'general' : 'conversacion'), titulo: JUEGO ? tituloJuego({ id, tipo: c.tipo || 'general', juego: FUENTE.juego || FUENTE.nombre }) : tituloDominicano({ id, tipo: c.tipo || 'conversacion', texto: c.texto, hits: c.hits }), tituloAuto: true, hits: c.hits, quien: [], caras, cuadros, estado: 'nuevo', creado: new Date().toISOString() });
  console.log(`  ${id}  ${horaDe(c.t0)}  ${seg(c.t0)}–${seg(c.t1)}  puntos ${nuevos[nuevos.length - 1].score}  ${nuevos[nuevos.length - 1].razon}`);
}
wj(path.join(DIRS.momentos, 'momentos.json'), [...prev, ...nuevos]);
// marcar el trozo como revisado
const idxF = path.join(DIRS.grab, 'trozos.json'), idx = rj(idxF, []) || [];
const k = idx.find((t) => t.archivo === nombre);
if (k) { k.analizado = true; } else idx.push({ archivo: nombre, inicio: inicio.toISOString(), segundos: Math.round(info.duration), analizado: true });
wj(idxF, idx);
console.log(`Listo en ${Math.round((Date.now() - t0Real) / 1000)} s · ${nuevos.length} momentos nuevos.`);
console.log('ANALISIS_LISTO ' + path.join(DIRS.momentos, 'momentos.json'));
