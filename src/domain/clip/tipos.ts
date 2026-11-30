// DOMINIO: lo que es un clip y su valor. Sin archivos, sin procesos, sin red.
export type TipoMomento = 'romance' | 'pelea' | 'confesion' | 'reto' | 'gracioso' | 'conversacion' | string;

export interface CuadroSenal { t: number; mov: number; nit: number; bri: number; caras: number; cara: number }
/** Lo que mide el sensor (Python) del video. Crudo, sin opinar. */
export interface SenalesClip {
  duracion: number; movProm: number; movPico: number;
  audioPicos: number | null; audioFuerte: number | null;
  carasProm: number; carasDosOMas: number; cuadros: CuadroSenal[];
}
export interface Miniatura { t: number; p: number; img?: string }
export interface ValorClip {
  puntos: number | null; razones: string[];
  partes: { movimiento: number; audio: number; gente: number; texto: number; duracion: number };
  miniaturas: Miniatura[]; mejorT: number | null; calculado: string; error?: string;
}
export interface Clip {
  id: string; titulo?: string; texto?: string; tipo?: TipoMomento; duracion?: number;
  valor?: ValorClip | null; miniaturaT?: number; miniaturaElegida?: boolean;
  [otro: string]: unknown;
}
