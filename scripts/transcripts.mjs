// transcripts.mjs — subtítulos y transcripción de cada clip para subirlos a Facebook (y a donde haga falta).
//   4_LISTOS/<clip>.es_LA.srt          → Facebook: al subir el video, «Subtítulos» → Subir archivo SRT (el nombre .es_LA lo marca como Español-Latinoamérica)
//   4_LISTOS/<clip>_transcripcion.txt  → el texto completo, para leerlo o usarlo en la descripción
// Sale de la transcripción de Whisper que ya hizo hacer-clip (3_CLIPS/<momento>/transcripcion.json): no vuelve a transcribir.
// Tiempos = tiempos del clip final (el video empieza en el mismo punto que el tramo). Los 2 s de pantalla final no llevan texto.
// Uso: node transcripts.mjs [c0011 …]   (sin argumentos: todos los clips de 4_LISTOS)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRS, CFG_FILE, rj } from './common.mjs';
import { maskWord } from './captions.mjs';

const FIN = 2; // pantalla final del diseño

const tSRT = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000), s = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

// palabras de la transcripción (descarta frases dudosas cortas: suelen ser inventos de Whisper con ruido)
export function palabrasDe(transcripcionJson) {
  const out = [];
  for (const s of ((transcripcionJson || [])[0] || { segmentos: [] }).segmentos) {
    if (s.dudosa && s.text.length < 18) continue;
    for (const w of s.words || []) if (String(w.w).trim()) out.push(w);
  }
  return out;
}

// frases para subtítulos de lectura cómoda: máx. ~42 caracteres por línea, 2 líneas, corta en pausas y puntuación
export function frasesSRT(palabras, { limite = Infinity, enmascarar = true } = {}) {
  const limpia = (w) => String(enmascarar ? maskWord(w) : w).trim();
  const frases = [];
  let cur = [];
  const cerrar = () => { if (cur.length) frases.push(cur); cur = []; };
  for (const p of palabras) {
    if (p.s >= limite) break;
    const w = { ...p, txt: limpia(p.w) };
    const prev = cur[cur.length - 1];
    const largo = cur.reduce((a, x) => a + x.txt.length + 1, 0) + w.txt.length;
    if (prev && (w.s - prev.e > 0.7 || largo > 80 || (/[.?!…]$/.test(prev.txt) && largo > 25))) cerrar();
    cur.push(w);
  }
  cerrar();
  return frases.map((f, i) => {
    const txt = f.map((w) => w.txt);
    let lineas = [txt.join(' ')];
    if (lineas[0].length > 42) { // dos líneas equilibradas
      let best = 1, peor = 1e9;
      for (let k = 1; k < txt.length; k++) { const a = txt.slice(0, k).join(' ').length, b = txt.slice(k).join(' ').length; if (Math.max(a, b) < peor) { peor = Math.max(a, b); best = k; } }
      lineas = [txt.slice(0, best).join(' '), txt.slice(best).join(' ')];
    }
    const sig = frases[i + 1];
    const s = Math.max(0, f[0].s - 0.05);
    let e = Math.min(limite, f[f.length - 1].e + 0.35);
    if (sig) e = Math.min(e, Math.max(0, sig[0].s - 0.05) - 0.02); // nunca se encima con el siguiente
    return { s, e: Math.max(e, s + 0.5), lineas };
  });
}

export function srtDe(frases) {
  return frases.map((f, i) => `${i + 1}\n${tSRT(f.s)} --> ${tSRT(f.e)}\n${f.lineas.join('\n')}\n`).join('\n');
}

// Escribe .es_LA.srt y _transcripcion.txt de un clip. Devuelve las rutas (o null si no hay transcripción).
export function escribirTranscripts(clipId) {
  const cfg = rj(CFG_FILE, {}) || {};
  const datos = rj(path.join(DIRS.listos, clipId + '.json'), null);
  if (!datos) return null;
  const tr = rj(path.join(DIRS.clips, datos.momento, 'transcripcion.json'), null);
  if (!tr) return null;
  const palabras = palabrasDe(tr);
  const limite = Math.max(0.5, (datos.duracion || 0) - (datos.fin ?? FIN));
  const frases = frasesSRT(palabras, { limite, enmascarar: cfg.enmascarar !== false });
  const fSrt = path.join(DIRS.listos, clipId + '.es_LA.srt');
  const fTxt = path.join(DIRS.listos, clipId + '_transcripcion.txt');
  fs.writeFileSync(fSrt, '﻿' + srtDe(frases), 'utf8'); // con BOM: Facebook y Windows leen bien los acentos
  const texto = frases.map((f) => f.lineas.join(' ')).join('\n');
  fs.writeFileSync(fTxt, [`${datos.titulo || clipId}`, `Clip ${clipId} · ${datos.hora || ''} · ${datos.duracion || ''} s`, (datos.fuente ? (datos.fuente.creditoTexto || 'Fuente: ' + datos.fuente.nombre) : 'Fuente: La Casa de Alofoke / Alofoke Radio Show'), '', texto, ''].join('\n'), 'utf8');
  return { srt: fSrt, txt: fTxt, frases: frases.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pedidos = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const ids = pedidos.length ? pedidos : fs.readdirSync(DIRS.listos).filter((n) => /^c\d+\.json$/.test(n)).map((n) => n.replace('.json', '')).sort();
  for (const id of ids) {
    const r = escribirTranscripts(id);
    console.log(r ? `${id}: ${r.frases} subtítulos → ${path.basename(r.srt)} + ${path.basename(r.txt)}` : `${id}: AVISO sin transcripción guardada`);
  }
}
