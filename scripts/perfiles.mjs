// perfiles.mjs — cómo se buscan y se titulan los momentos según el TIPO DE CONTENIDO de una fuente adicional.
//   · «juego»    : gameplay / trailers / videos horizontales de juegos (GTA VI…): sin caras, pesa más el movimiento y la acción que la voz.
//   · «personas» : gente hablando (otro reality, podcast, stream): usa la misma lógica del proyecto principal.
// El proyecto principal (La Casa de Alofoke) NO pasa por aquí: conserva su lógica original.

// letras con acento: \b de JavaScript no sirve con «ó», así que se usa una frontera con \p{L}
const pal = (txt) => new RegExp('(?<![\\p{L}])(?:' + txt + ')(?![\\p{L}])', 'iu');

// peso de cada señal de audio/imagen al puntuar una ventana de 20 s
export const PESOS_JUEGO = { sonido: 1.0, gritos: 0.7, voz: 0.35, imagen: 1.15, silencio: 0.6 };

// palabras que delatan un buen momento (español e inglés: el contenido de juegos suele venir en los dos)
export const LEXICO_JUEGO = [
  ['accion', 2.0, pal('explosi[oó]n|explosiones|explot\\w*|persecuci[oó]n|persigue\\w*|persiguen|polic[ií]a\\w*|choque\\w*|chocó|disparo\\w*|balacera|tiroteo|muert[eo]\\w*|robo|atraco|escape|huy\\w*|salt\\w*|volando|nitro|carrera|boom|chase|police|cops?|crash\\w*|shoot\\w*|shot|explosion|heist|wanted|helic[oó]ptero|helicopter|bank')],
  ['epico', 1.5, pal('wow|incre[ií]ble|impresionante|espectacular|brutal|locura|loco|no puede ser|[ée]pic\\w*|legendari\\w*|gr[aá]ficos|trailer|tr[aá]iler|revelaron|confirmad\\w*|filtrad\\w*|mapa|insane|crazy|unbelievable|oh my god|omg|amazing|graphics|new')],
  ['gracioso', 1.1, /(ja ?ja|je ?je|\brisa\b|chiste|qué risa|me muero|\blol\b|funny|hilarious)/i],
];

// títulos CORTOS (máx. 6 palabras) con estilo dominicano; {J} = nombre del juego/fuente. Fijos por momento (el mismo momento → el mismo título).
const TITULOS_JUEGO = {
  accion: ['Locura total en {J}', 'Persecución brutal, mano', 'Esto ta\' de otro nivel', 'Diablo, qué explosión', '{J} se puso intenso', 'Se armó la locura, mano'],
  epico: ['{J} ta\' de otro nivel', 'Nadie esperaba esto, mano', 'Mira esos gráficos, mano', 'Esto cambia todo en {J}', 'Tremendo detalle, diablo'],
  gracioso: ['Me morí con {J}', 'Esa vaina ta\' cómica', 'Diablo, qué risa, mano', 'No puede ser, mano'],
  general: ['Mira esto de {J}', '{J}: no puede ser', 'Qué locura, mano', 'Esto ta\' brutal, mano', 'Ojo con este momento'],
};
const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
// nombre corto del juego para los títulos: sin emojis ni signos y máx. 3 palabras / 20 letras (el nombre de la fuente puede venir largo, p. ej. el título del video)
const nombreCorto = (j) => { const w = String(j || '').replace(/[^\p{L}\p{N}\s'’.-]/gu, ' ').replace(/\s+/g, ' ').trim().split(' ').slice(0, 3).join(' ').slice(0, 20).trim(); return w || 'el juego'; };
export function tituloJuego({ id = '', tipo = 'general', juego = 'el juego' } = {}) {
  const pool = TITULOS_JUEGO[tipo] || TITULOS_JUEGO.general;
  return pool[hash(id) % pool.length].replace('{J}', nombreCorto(juego));
}
