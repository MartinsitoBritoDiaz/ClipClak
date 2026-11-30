// APLICACIÓN: lo que los casos de uso NECESITAN del mundo exterior (interfaces). La infraestructura los cumple.
import type { Clip, SenalesClip } from '../domain/clip/tipos.ts';

export interface SensorDeClips { medir(video: string): SenalesClip }
export interface ExtractorDeCuadros {
  /** guarda el cuadro del segundo `t` como imagen; `ancho` opcional para miniaturas chicas */
  sacar(video: string, t: number, salida: string, ancho?: number): void;
}
export interface RepositorioDeClips {
  leer(id: string): Clip | null;
  guardar(clip: Clip): void;
  rutaVideo(id: string): string;
  rutaCuadro(id: string): string;
  rutaMiniatura(id: string, n: number): string;
  hayVideo(id: string): boolean;
  idsSinValor(): string[];
}
