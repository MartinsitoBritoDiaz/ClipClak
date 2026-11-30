// APLICACIÓN: casos de uso. Orquestan el dominio con los puertos; no saben de ffmpeg, Python ni carpetas.
import path from 'node:path';
import { elegirMiniaturas, puntuarClip } from '../domain/clip/puntuar.ts';
import type { ValorClip } from '../domain/clip/tipos.ts';
import type { ExtractorDeCuadros, RepositorioDeClips, SensorDeClips } from './puertos.ts';

export class CasosDeUsoClip {
  private repo: RepositorioDeClips; private sensor: SensorDeClips; private cuadros: ExtractorDeCuadros;
  constructor(repo: RepositorioDeClips, sensor: SensorDeClips, cuadros: ExtractorDeCuadros) { this.repo = repo; this.sensor = sensor; this.cuadros = cuadros; }

  puntuar(id: string, { forzar = false } = {}): ValorClip | null {
    const clip = this.repo.leer(id);
    if (!clip || !this.repo.hayVideo(id)) return null;
    if (clip.valor && !forzar) return clip.valor;
    const video = this.repo.rutaVideo(id);
    const senales = this.sensor.medir(video);
    const base = puntuarClip(senales, clip.texto ?? '', clip.tipo ?? '');
    const minis = elegirMiniaturas(senales.cuadros, senales.duracion).map((m, n) => {
      const salida = this.repo.rutaMiniatura(id, n);
      this.cuadros.sacar(video, m.t, salida, 360);
      return { ...m, img: path.basename(salida) };
    });
    const valor: ValorClip = { ...base, miniaturas: minis, mejorT: minis[0]?.t ?? null, calculado: new Date().toISOString() };
    const fresco = this.repo.leer(id) ?? clip; // por si cambió mientras se medía
    fresco.valor = valor;
    this.repo.guardar(fresco);
    if (fresco.miniaturaT == null && valor.mejorT != null) this.fijarMiniatura(id, valor.mejorT, false);
    return valor;
  }

  /** deja ese cuadro como miniatura (la que ve el panel) y guarda el segundo para pedírselo a Instagram como portada */
  fijarMiniatura(id: string, t: number, elegida = true): number {
    const clip = this.repo.leer(id);
    if (!clip || !this.repo.hayVideo(id)) throw new Error('No encuentro ese clip.');
    const seg = Math.max(0, Math.min(Number(t) || 0, (clip.duracion ?? 60) - 0.2));
    this.cuadros.sacar(this.repo.rutaVideo(id), seg, this.repo.rutaCuadro(id));
    clip.miniaturaT = Math.round(seg * 100) / 100;
    if (elegida) clip.miniaturaElegida = true;
    this.repo.guardar(clip);
    return clip.miniaturaT;
  }

  pendientes(): string[] { return this.repo.idsSinValor(); }
}
