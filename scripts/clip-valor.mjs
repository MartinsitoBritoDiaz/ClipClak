// Fachada: el panel sigue importando de aquí; la lógica vive en src/ (arquitectura limpia).
import { clips } from '../src/composition.ts';
import { DIRS } from '../src/shared/paths.ts';

export const valorClip = (id, dir = DIRS.listos, { forzar = false } = {}) => clips(dir).puntuar(id, { forzar });
export const fijarMiniatura = (id, t, dir = DIRS.listos, elegida = true) => clips(dir).fijarMiniatura(id, t, elegida);
export const pendientes = (dir = DIRS.listos) => clips(dir).pendientes();

import path from 'node:path';
import { fileURLToPath } from 'node:url';
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv[2];
  for (const id of a === '--todos' ? pendientes() : [a]) { try { const v = valorClip(id, DIRS.listos, { forzar: a !== '--todos' }); console.log(id, v && v.puntos); } catch (e) { console.log(id, 'ERROR', e.message); } }
}
