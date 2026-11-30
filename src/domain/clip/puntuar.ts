// DOMINIO: reglas para puntuar un clip (0-100) y elegir miniaturas. Funciones puras: se prueban sin video.
// Pesos: movimiento 35 · audio 20 · gente 15 · texto 20 · duración 10 (en las estadísticas propias, más movimiento = mejor y solo hablar = peor).
import type { CuadroSenal, Miniatura, SenalesClip, TipoMomento, ValorClip } from './tipos.ts';

const limitar = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

const LEXICON: [RegExp, number][] = [
  [/\b(te amo|te quiero|beso|besar|enamorad\w*|novi[oa]|coraz[oó]n|celos\w*|infiel)\b/, 2.1],
  [/\b(mentiros[oa]|mentira|falso|falsa|traidor|traici[oó]n|d[ée]jame|c[aá]llate|pelea|pelear|rata|bochinche|esc[aá]ndalo)\b/, 2.0],
  [/\b(confieso|secreto|verdad|me duele|llor\w*|perd[oó]n|sufr\w*)/, 1.6],
  [/\b(reto|apuesta|castigo|nominad\w*|eliminad\w*|expulsad\w*|gan[oó]|perdi[oó]|voto|votar)/, 1.4],
  [/\b(jaja|ja ja|qué vaina|que vaina|dios m[ií]o|ay no|no puede ser|loco|loca|tigre|lo que pasa)\b/, 1.0],
];

export function puntuarTexto(texto: string, tipo: TipoMomento): number {
  const t = texto.toLowerCase();
  const pts = LEXICON.reduce((a, [rx, w]) => a + (rx.test(t) ? w : 0), 0);
  let s = limitar(pts / 3.5);
  if (tipo === 'romance' || tipo === 'pelea') s = Math.max(s, 0.55);
  else if (['gracioso', 'confesion', 'reto'].includes(tipo)) s = Math.max(s, 0.4);
  return s;
}

export function puntuarClip(s: SenalesClip, texto: string, tipo: TipoMomento): Omit<ValorClip, 'miniaturas' | 'mejorT' | 'calculado'> {
  const movimiento = limitar(s.movProm / 40) * 0.6 + limitar(s.movPico / 85) * 0.4;
  const audio = s.audioPicos == null || s.audioFuerte == null ? 0.3
    : limitar(s.audioPicos * 2.5) * 0.5 + limitar((s.audioFuerte - 0.10) / 0.12) * 0.5;
  const gente = limitar(s.carasProm / 2) * 0.7 + limitar(s.carasDosOMas) * 0.3;
  const txt = puntuarTexto(texto, tipo);
  const d = s.duracion;
  const dur = d >= 12 && d <= 35 ? 1 : (d >= 8 && d < 12) || (d > 35 && d <= 50) ? 0.7 : 0.4;
  const puntos = Math.round(100 * (0.35 * movimiento + 0.2 * audio + 0.15 * gente + 0.2 * txt + 0.1 * dur));
  const razones: string[] = [];
  if (movimiento >= 0.55) razones.push('mucho movimiento'); else if (movimiento < 0.25) razones.push('casi no hay movimiento');
  if (audio >= 0.55) razones.push('audio con energía'); else if (audio < 0.2) razones.push('audio plano');
  if (gente >= 0.6) razones.push('varias personas'); else if (gente < 0.2) razones.push('casi no se ven caras');
  if (txt >= 0.5) razones.push('palabras con drama');
  if (d > 50) razones.push('muy largo');
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { puntos, razones, partes: { movimiento: r2(movimiento), audio: r2(audio), gente: r2(gente), texto: r2(txt), duracion: dur } };
}

/** Las mejores miniaturas: cara grande, nítida, bien iluminada y con expresión; separadas al menos 1.5 s. */
export function elegirMiniaturas(cuadros: CuadroSenal[], duracion: number, cuantas = 6): Miniatura[] {
  if (!cuadros.length) return [];
  const nits = cuadros.map((c) => c.nit).sort((a, b) => a - b);
  const nitRef = nits[Math.min(nits.length - 1, Math.floor(nits.length * 0.9))] + 1e-6;
  const pun = cuadros.map((m, i) => {
    const vec = cuadros.slice(Math.max(0, i - 1), i + 2).map((c) => c.mov);
    const animado = limitar(vec.reduce((a, b) => a + b, 0) / vec.length / 45);
    let s = 0.34 * limitar(m.cara / 0.32) + 0.22 * limitar(m.nit / nitRef) + 0.14 * (1 - limitar(Math.abs(m.bri - 120) / 120)) + 0.18 * animado + 0.12 * limitar(m.caras / 2);
    if (m.mov > 70) s -= 0.15;               // corte de escena: cuadro mezclado
    if (m.t < 0.8 || m.t > duracion - 0.8) s -= 0.1;
    return { s, t: m.t };
  }).sort((a, b) => b.s - a.s);
  const out: Miniatura[] = [];
  for (const { s, t } of pun) {
    if (out.every((u) => Math.abs(t - u.t) >= 1.5)) out.push({ t, p: Math.round(s * 100) });
    if (out.length === cuantas) break;
  }
  return out;
}
