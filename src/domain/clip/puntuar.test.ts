import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elegirMiniaturas, puntuarClip, puntuarTexto } from './puntuar.ts';
import type { SenalesClip } from './tipos.ts';

const base: SenalesClip = { duracion: 20, movProm: 30, movPico: 60, audioPicos: 0.1, audioFuerte: 0.18, carasProm: 2, carasDosOMas: 0.8, cuadros: [] };

test('más movimiento puntúa más', () => {
  const quieto = puntuarClip({ ...base, movProm: 3, movPico: 6 }, '', 'conversacion').puntos!;
  const activo = puntuarClip(base, '', 'conversacion').puntos!;
  assert.ok(activo > quieto + 15);
});
test('las palabras con drama suman', () => {
  assert.ok(puntuarTexto('eres un mentiroso y un traidor', 'conversacion') > puntuarTexto('buenos días a todos', 'conversacion'));
});
test('la puntuación queda entre 0 y 100', () => {
  const p = puntuarClip({ ...base, movProm: 999, movPico: 999 }, 'te amo beso mentira secreto reto', 'romance').puntos!;
  assert.ok(p >= 0 && p <= 100);
});
test('las miniaturas están separadas y la mejor es la que tiene cara grande', () => {
  const cuadros = [0.3, 1, 2, 3, 4, 5, 6].map((t, i) => ({ t, mov: 20, nit: 1000, bri: 120, caras: 1, cara: i === 3 ? 0.4 : 0.05 }));
  const m = elegirMiniaturas(cuadros, 10);
  assert.equal(m[0].t, 3);
  for (let i = 1; i < m.length; i++) assert.ok(m.slice(0, i).every((u) => Math.abs(u.t - m[i].t) >= 1.5));
});
