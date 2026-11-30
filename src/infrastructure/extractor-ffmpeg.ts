import { spawnSync } from 'node:child_process';
import type { ExtractorDeCuadros } from '../application/puertos.ts';
import { FFMPEG } from '../shared/paths.ts';

export class ExtractorFfmpeg implements ExtractorDeCuadros {
  sacar(video: string, t: number, salida: string, ancho?: number): void {
    const filtro = ancho ? ['-vf', `scale=${ancho}:-2`] : [];
    const r = spawnSync(FFMPEG, ['-y', '-v', 'error', '-ss', t.toFixed(2), '-i', video, '-frames:v', '1', ...filtro, '-q:v', ancho ? '4' : '2', salida]);
    if (r.status !== 0) throw new Error('No pude sacar el cuadro en ' + t + ' s.');
  }
}
