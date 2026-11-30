// clip-valor.mjs — puntuación 0-100 de «cuánto creo que va a gustar» + mejores miniaturas de un clip.
// Guarda en el JSON del clip: valor {puntos, razones, partes, miniaturas:[{t,p,img}], mejorT} y, si el usuario no eligió otra, deja la mejor como _cuadro.jpg.
// Uso: node clip-valor.mjs <id> | --todos  (solo los que no tienen valor)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIRS, PY, FFMPEG, rj, wj } from './common.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));

export function valorClip(id, dir = DIRS.listos, { forzar = false } = {}) {
  const fj = path.join(dir, id + '.json'), mp4 = path.join(dir, id + '.mp4');
  const c = rj(fj); if (!c || !fs.existsSync(mp4)) return null;
  if (c.valor && !forzar) return c.valor;
  const tmp = path.join(os.tmpdir(), `valor-${id}-${Date.now()}.json`);
  const r = spawnSync(PY, [path.join(aqui, 'clip-valor.py'), mp4, tmp, '--texto', c.texto || '', '--tipo', c.tipo || '', '--dir', dir, '--id', id], { timeout: 240000, encoding: 'utf8' });
  if (r.status !== 0 || !fs.existsSync(tmp)) throw new Error('No pude puntuar ' + id + ': ' + String(r.stderr || r.stdout).slice(-200));
  const v = rj(tmp); fs.rmSync(tmp, { force: true });
  const c2 = rj(fj) || c; // por si cambió mientras tanto
  const eleg = c2.miniaturaT; // si el usuario eligió una, se respeta
  c2.valor = { puntos: v.puntos, razones: v.razones, partes: v.partes, miniaturas: v.miniaturas, mejorT: v.mejorT, auto: true, calculado: new Date().toISOString() };
  wj(fj, c2);
  if (eleg == null && v.mejorT != null) fijarMiniatura(id, v.mejorT, dir, false);
  return c2.valor;
}

// deja el cuadro del segundo `t` como miniatura (el _cuadro.jpg que ve el panel) y guarda `miniaturaT` para pedirle a Instagram esa portada al publicar
export function fijarMiniatura(id, t, dir = DIRS.listos, elegida = true) {
  const fj = path.join(dir, id + '.json'), mp4 = path.join(dir, id + '.mp4');
  const c = rj(fj); if (!c || !fs.existsSync(mp4)) throw new Error('No encuentro ese clip.');
  t = Math.max(0, Math.min(+t || 0, (c.duracion || 60) - 0.2));
  const cuadro = path.join(dir, id + '_cuadro.jpg');
  const r = spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', mp4, '-frames:v', '1', '-q:v', '2', cuadro]);
  if (r.status !== 0) throw new Error('No pude sacar ese cuadro.');
  c.miniaturaT = +t.toFixed(2); if (elegida) c.miniaturaElegida = true;
  wj(fj, c);
  return c.miniaturaT;
}

export function pendientes(dir = DIRS.listos) {
  return fs.readdirSync(dir).filter((n) => /\.json$/.test(n)).map((n) => n.slice(0, -5)).filter((id) => { const c = rj(path.join(dir, id + '.json')); return c && !c.valor && fs.existsSync(path.join(dir, id + '.mp4')); });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv[2];
  const ids = a === '--todos' ? pendientes() : [a];
  for (const id of ids) { try { const v = valorClip(id, DIRS.listos, { forzar: a !== '--todos' }); console.log(id, v && v.puntos); } catch (e) { console.log(id, 'ERROR', e.message); } }
}
