// INFRAESTRUCTURA: los clips viven como <id>.json + <id>.mp4 en una carpeta (4_LISTOS o la de una fuente).
import fs from 'node:fs';
import path from 'node:path';
import type { RepositorioDeClips } from '../application/puertos.ts';
import type { Clip } from '../domain/clip/tipos.ts';
import { escribirJson, leerJson } from '../shared/json-store.ts';

export class RepositorioClipsJson implements RepositorioDeClips {
  private dir: string;
  constructor(dir: string) { this.dir = dir; }
  private f = (id: string, sufijo: string) => path.join(this.dir, id + sufijo);
  leer(id: string) { return leerJson<Clip>(this.f(id, '.json')); }
  guardar(clip: Clip) { escribirJson(this.f(clip.id, '.json'), clip); }
  rutaVideo(id: string) { return this.f(id, '.mp4'); }
  rutaCuadro(id: string) { return this.f(id, '_cuadro.jpg'); }
  rutaMiniatura(id: string, n: number) { return this.f(id, `_min${n}.jpg`); }
  hayVideo(id: string) { return fs.existsSync(this.rutaVideo(id)); }
  idsSinValor(): string[] {
    if (!fs.existsSync(this.dir)) return [];
    return fs.readdirSync(this.dir).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5))
      .filter((id) => { const c = this.leer(id); return !!c && !c.valor && this.hayVideo(id); });
  }
}
