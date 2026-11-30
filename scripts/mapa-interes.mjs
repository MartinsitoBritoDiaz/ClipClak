// mapa-interes.mjs — "VER Y OÍR" el directo entero, no solo transcribirlo: mezcla 4 señales por ventana de 20 s y saca los tramos que más
// valen la pena MIRAR de cerca (después Claude los ve fotograma a fotograma y decide con una rúbrica).
//   · SONIDO  : volumen por segundo sobre lo normal (gritos, choques, risas, música fuerte)
//   · IMAGEN  : cuánto cambia la pantalla (un fotograma clave cada 2 s): acción/movimiento vs menús y pantallas quietas; y oscuridad
//   · VOZ     : cuántas palabras dice el usuario por segundo (cuenta TAMBIÉN las frases "dudosas" de Whisper: suelen ser voz real con ruido)
//   · PANTALLA: texto del juego leído con OCR (policía, búsqueda, crimen, choque… = pasa algo) y avisos de menú (seleccionar/volver = no sirve)
// Resta: menús, diálogos de personajes (voces.json 'juego'), oscuridad y los rangos que se le pidan excluir (--excluir 4170-4620,4620-5340).
// Uso: node mapa-interes.mjs <carpeta_de_trabajo> [--top 30] [--ventana 20] [--sep 45] [--excluir a-b,c-d]
// Necesita: audio.wav (16 kHz mono), fuente_completa.mp4, transcripcion_completa.json; opcional voces.json y ocr_eventos.json.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const W = path.resolve(process.argv[2] || '');
const a = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : d; };
const TOP = +a('top', 30), WIN = +a('ventana', 20), SEP = +a('sep', 45);
const excl = String(a('excluir', '')).split(',').filter(Boolean).map((r) => r.split('-').map(Number)).filter((r) => r.length === 2 && r.every(Number.isFinite));
const rd = (f) => JSON.parse(fs.readFileSync(path.join(W, f), 'utf8').replace(/^﻿/, ''));
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const hms = (t) => `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const z = (arr) => { const m = arr.reduce((x, y) => x + y, 0) / arr.length; const sd = Math.sqrt(arr.reduce((x, y) => x + (y - m) ** 2, 0) / arr.length) || 1; return arr.map((v) => (v - m) / sd); };

// ---- 1. SONIDO: RMS por segundo desde audio.wav (16 kHz, 16 bits) leído en trozos ----
function rmsPorSegundo(file) {
  const fd = fs.openSync(file, 'r'); const size = fs.statSync(file).size; const out = [];
  const SEC = 16000 * 2, buf = Buffer.alloc(SEC * 60);
  let pos = 44, acc = 0, n = 0;
  while (pos < size) {
    const len = fs.readSync(fd, buf, 0, buf.length, pos); if (!len) break; pos += len;
    for (let i = 0; i + 1 < len; i += 2) { const v = buf.readInt16LE(i) / 32768; acc += v * v; if (++n === 16000) { out.push(Math.sqrt(acc / n)); acc = 0; n = 0; } }
  }
  fs.closeSync(fd); return out;
}
// ---- 2. IMAGEN: un fotograma clave cada 2 s, 64×36 en gris → diferencia con el anterior y brillo ----
function imagen(file) {
  return new Promise((resolve, reject) => {
    const FR = 64 * 36, p = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-skip_frame', 'nokey', '-i', file, '-vf', 'fps=0.5,scale=64:36,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { windowsHide: true });
    const diff = [], bril = []; let prev = null, carry = Buffer.alloc(0);
    p.stdout.on('data', (d) => {
      let b = carry.length ? Buffer.concat([carry, d]) : d, o = 0;
      while (b.length - o >= FR) { const f = b.subarray(o, o + FR); o += FR; let s = 0, m = 0; for (let i = 0; i < FR; i++) { m += f[i]; if (prev) s += Math.abs(f[i] - prev[i]); } bril.push(m / FR); diff.push(prev ? s / FR : 0); prev = Buffer.from(f); }
      carry = b.subarray(o);
    });
    p.on('error', reject); p.on('close', () => resolve({ diff, bril }));
  });
}

console.log('1/4 Midiendo el sonido de todo el directo…');
const rms = rmsPorSegundo(path.join(W, 'audio.wav'));
const T = rms.length;
const db = rms.map((v) => 20 * Math.log10(v + 1e-5));
const R = 120, over = db.map((v, t) => { const s = db.slice(Math.max(0, t - R), Math.min(T, t + R + 1)).sort((x, y) => x - y); return v - s[Math.floor(s.length / 2)]; });
console.log('2/4 Mirando cuánto cambia la imagen (fotogramas clave)…');
const im = await imagen(path.join(W, 'fuente_completa.mp4'));
const vis = new Array(T).fill(0), bri = new Array(T).fill(100);
for (let k = 0; k < im.diff.length; k++) for (const t of [2 * k, 2 * k + 1]) if (t < T) { vis[t] = im.diff[k]; bri[t] = im.bril[k]; }
console.log('3/4 Juntando la voz del usuario y lo que dice el juego en pantalla…');
const segs = rd('transcripcion_completa.json').segments;
const voz = new Array(T).fill(0);
for (const s of segs) for (const w of s.words || []) { const t = Math.floor(w.s); if (t >= 0 && t < T) voz[t] += 1; }
const juego = new Array(T).fill(0);
if (fs.existsSync(path.join(W, 'voces.json'))) for (const v of rd('voces.json')) if (v.quien === 'juego') for (let t = Math.floor(v.start); t <= Math.floor(v.end) && t < T; t++) juego[t] = 1;
const ui = new Array(T).fill(0), accion = new Array(T).fill(0), etiquetas = Array.from({ length: T }, () => new Set());
const UI = /seleccionar|volver|modo foto|ajustar efecto|apuntar|espera tu turno|golpea la bola|comprar|salir|restablecer|aceptar|mapa|vista 2d|marcador|continuar/i;
const ACC = /polic[ií]a|b[uú]squeda|crimen|choque|chocaste|atenci[oó]n indeseada|persegu|huir|escapa|arrest|muerte|muri|herid|dispar|golpe[ao]|pelea|robo|robar|explo|helic|capturad|fallida|completad/i;
if (fs.existsSync(path.join(W, 'ocr_eventos.json'))) for (const e of rd('ocr_eventos.json')) for (let t = Math.floor(e.t0); t <= Math.ceil(e.t1) + 1 && t < T; t++) {
  if (UI.test(e.text)) ui[t] = 1;
  const m = ACC.exec(e.text); if (m) { accion[t] = 1; etiquetas[t].add(m[0].toLowerCase()); }
}
console.log('4/4 Puntuando ventanas de ' + WIN + ' s…');
const zl = z(over.map((v) => Math.max(0, v))), zv = z(vis), zs = z(voz);
const cand = [];
for (let s = 0; s + WIN <= T; s += 5) {
  let l = 0, v = 0, sp = 0, ac = 0, u = 0, g = 0, osc = 0; const tags = new Set();
  for (let t = s; t < s + WIN; t++) { l += zl[t]; v += zv[t]; sp += zs[t]; ac += accion[t]; u += ui[t]; g += juego[t]; if (bri[t] < 28) osc++; etiquetas[t].forEach((x) => tags.add(x)); }
  const f = (x) => x / WIN;
  let score = 1.0 * Math.max(0, f(l)) + 1.0 * Math.max(0, f(v)) + 0.8 * Math.max(0, f(sp)) + 1.2 * f(ac) - 1.8 * f(u) - 1.2 * f(g) - 1.2 * f(osc);
  if (excl.some(([x, y]) => s < y && s + WIN > x)) score = -9;
  cand.push({ start: s, end: s + WIN, score: +score.toFixed(2), sonido: +f(l).toFixed(2), imagen: +f(v).toFixed(2), voz: +f(sp).toFixed(2), accion: +f(ac).toFixed(2), menu: +f(u).toFixed(2), juego: +f(g).toFixed(2), oscuro: +f(osc).toFixed(2), tags: [...tags].slice(0, 5) });
}
cand.sort((x, y) => y.score - x.score);
const sel = [];
for (const c of cand) { if (c.score <= 0) break; if (sel.some((s) => Math.abs(s.start - c.start) < SEP)) continue; sel.push(c); if (sel.length >= TOP) break; }
sel.sort((x, y) => x.start - y.start);
fs.writeFileSync(path.join(W, 'mapa_interes.json'), JSON.stringify({ ventana: WIN, excluidos: excl, ventanas: sel }, null, 1));
// voz del usuario de cada ventana (todas las frases, también dudosas) para leer rápido
const txt = (s, e) => segs.filter((x) => x.end > s && x.start < e).map((x) => x.text).join(' | ').slice(0, 200);
console.log('\n#  inicio      score  sonido imagen voz   accion menu  juego oscuro  etiquetas / texto');
sel.forEach((c, i) => console.log(`${String(i + 1).padStart(2)} ${hms(c.start).padEnd(9)} ${String(c.score).padStart(6)} ${String(c.sonido).padStart(6)} ${String(c.imagen).padStart(6)} ${String(c.voz).padStart(5)} ${String(c.accion).padStart(6)} ${String(c.menu).padStart(5)} ${String(c.juego).padStart(5)} ${String(c.oscuro).padStart(6)}  ${c.tags.join(',')}  ${txt(c.start, c.end)}`));
console.log('MAPA_LISTO ' + path.join(W, 'mapa_interes.json'));
