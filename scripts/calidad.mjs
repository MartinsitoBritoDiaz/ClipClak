// calidad.mjs — control de calidad de los clips finales ANTES de entregarlos (idea tomada del "rule-check" del plugin gtavi-claudecode, hecha a medida).
// Uso: node calidad.mjs <carpeta_de_clips | clip.mp4> [--oscuro 28] [--lufs -14]
// Revisa por clip: tamaño 1080×1920, duración, audio presente, volumen (LUFS integrado), % de imagen oscura/negra, cuadros congelados,
// y avisa de lo que no cumple. Sale con código 1 si algún clip tiene un problema GRAVE.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FFMPEG, arg } from './common.mjs';

const target = process.argv[2];
if (!target || !fs.existsSync(target)) { console.error('Uso: node calidad.mjs <carpeta_de_clips | clip.mp4>'); process.exit(1); }
const files = fs.statSync(target).isDirectory() ? fs.readdirSync(target).filter((f) => /\.mp4$/i.test(f)).sort().map((f) => path.join(target, f)) : [target];
const OSCURO = +arg('oscuro', 28), LUFS = +arg('lufs', -14);
const ff = (args) => spawnSync(FFMPEG, ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const ffprobe = FFMPEG.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1') || 'ffprobe';

function info(f) {
  const r = spawnSync(ffprobe, ['-v', 'error', '-show_entries', 'stream=codec_type,width,height,r_frame_rate:format=duration,size', '-of', 'json', f], { encoding: 'utf8' });
  try { const j = JSON.parse(r.stdout); const v = (j.streams || []).find((s) => s.codec_type === 'video'); const a = (j.streams || []).some((s) => s.codec_type === 'audio'); return { w: v && v.width, h: v && v.height, dur: +j.format.duration, mb: +j.format.size / 1048576, audio: a }; } catch { return null; }
}
function luma(f) { // brillo medio por cada 0.5 s (0 = negro, 255 = blanco)
  const r = ff(['-i', f, '-vf', 'fps=2,signalstats,metadata=print:key=lavfi.signalstats.YAVG', '-an', '-f', 'null', '-']);
  const out = (r.stderr || '') + (r.stdout || '');
  return [...out.matchAll(/lavfi\.signalstats\.YAVG=([\d.]+)/g)].map((m) => +m[1]);
}
function loudness(f) {
  const r = ff(['-i', f, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const t = (r.stderr || '');
  const m = [...t.matchAll(/I:\s+(-?[\d.]+)\s+LUFS/g)].pop(); const p = [...t.matchAll(/Peak:\s+(-?[\d.]+)\s+dBFS/g)].pop();
  return { lufs: m ? +m[1] : null, peak: p ? +p[1] : null };
}
function frozen(f) { // tramos congelados (≥1.5 s sin cambio) — p. ej. pantallas de carga o menús
  const r = ff(['-i', f, '-vf', 'freezedetect=n=-60dB:d=1.5', '-an', '-f', 'null', '-']);
  return [...(r.stderr || '').matchAll(/freeze_duration:\s*([\d.]+)/g)].map((m) => +m[1]).reduce((a, b) => a + b, 0);
}

let graves = 0;
for (const f of files) {
  const i = info(f); const name = path.basename(f);
  if (!i) { console.log(`✗ ${name}: no se pudo leer`); graves++; continue; }
  const L = luma(f); const oscuros = L.length ? L.filter((v) => v < OSCURO).length / L.length : 0, medio = L.length ? L.reduce((a, b) => a + b, 0) / L.length : 0;
  const ld = loudness(f), fr = frozen(f);
  const avisos = [], malos = [];
  if (i.w !== 1080 || i.h !== 1920) malos.push(`tamaño ${i.w}×${i.h} (debe ser 1080×1920)`);
  if (!i.audio) malos.push('sin audio');
  if (i.dur < 8) avisos.push(`muy corto (${i.dur.toFixed(0)} s)`);
  if (i.dur > 60) avisos.push(`largo para TikTok (${i.dur.toFixed(0)} s)`);
  if (oscuros > 0.5) malos.push(`oscuro: ${(oscuros * 100).toFixed(0)} % de la imagen es casi negra (brillo medio ${medio.toFixed(0)})`);
  else if (oscuros > 0.25) avisos.push(`algo oscuro: ${(oscuros * 100).toFixed(0)} % de la imagen es muy oscura`);
  if (ld.lufs !== null && (ld.lufs < LUFS - 4 || ld.lufs > LUFS + 3)) avisos.push(`volumen ${ld.lufs} LUFS (objetivo ${LUFS})`);
  if (ld.peak !== null && ld.peak > -0.5) avisos.push(`pico de audio ${ld.peak} dBFS (puede distorsionar)`);
  if (fr > 3) avisos.push(`${fr.toFixed(1)} s de imagen congelada (menú/pantalla de carga)`);
  if (i.mb > 250) avisos.push(`pesa ${i.mb.toFixed(0)} MB`);
  const estado = malos.length ? '✗' : avisos.length ? '!' : '✓';
  if (malos.length) graves++;
  console.log(`${estado} ${name} · ${i.dur.toFixed(1)} s · ${i.mb.toFixed(1)} MB · brillo ${medio.toFixed(0)} · ${ld.lufs ?? '?'} LUFS${[...malos, ...avisos].length ? '\n    ' + [...malos.map((m) => 'GRAVE: ' + m), ...avisos].join('\n    ') : ''}`);
}
console.log(graves ? `\nCALIDAD: ${graves} clip(s) con problemas graves` : '\nCALIDAD_OK');
process.exit(graves ? 1 : 0);
