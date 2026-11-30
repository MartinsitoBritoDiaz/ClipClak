// titulos.mjs — títulos CORTOS (3–6 palabras) con estilo DOMINICANO para los clips automáticos.
// Regla: que suene a la calle dominicana pero que NO engañe (lo que dice el título pasa en el clip) y sin malas palabras.
// Primero busca una palabra fuerte de lo que se dijo (celos, beso, casado, basura…) y usa una frase hecha para eso;
// si no hay, usa una frase del tipo de momento. La elección es fija por momento (el mismo momento → el mismo título).

const PALABRAS = [ // [expresión en la transcripción, títulos posibles]
  [/\bcelos|celoso|celosa\b/i, ['Celos en la casa, diablo', '¿Celos? Eso ta\' claro', 'Esos celos tan fuertes']],
  [/\bbes(o|ito|ar|ó)\b/i, ['Ese beso no fue normal', 'Diablo, ¿y ese beso?', 'Hubo beso, mi loco']],
  [/\bcasad[oa]\b/i, ['¡Mira, está casado!', 'Pero él ta\' casado, mano']],
  [/\bnovi[oa]\b/i, ['¿Novios en la casa?', 'Ya hay novios, diablo']],
  [/\bte quiero|te amo|me gustas|me gusta|enamor/i, ['Aquí hay química, diablo', 'Se están gustando, mi loco', 'Eso va pa\' largo']],
  [/\bsoltera|soltero\b/i, ['Ta\' soltera y lo dijo', '¿Soltera? Diablo']],
  [/\bmentir/i, ['¿Mentira o verdad, mano?', 'Ahí hay una mentira']],
  [/\brespet/i, ['Pidió respeto y se armó', 'Aquí se respeta, mano']],
  [/\bnominad|nominaci|votar|vot[oa]\b/i, ['Tremenda nominación', 'Ya están votando, diablo']],
  [/\bbasura\b/i, ['Se armó por la basura', 'El lío de la basura']],
  [/\bzapato/i, ['El lío del zapato, diablo', '¿Quién cogió el zapato?']],
  [/\bcomida|arroz|cocin|olla|paila/i, ['Cocinando a lo dominicano', 'La cocina ta\' encendía']],
  [/\bbail|merengue|bachata|dembow/i, ['Se puso a bailar, diablo', 'Ese baile ta\' jevi']],
  [/\bllor/i, ['Se le salieron las lágrimas', 'No aguantó y lloró']],
  [/\bmiedo\b/i, ['Ella tiene miedo, se nota']],
];

const POR_TIPO = {
  romance: ['Aquí hay química, mi loco', 'Se están gustando', 'Ese coqueteo no es normal', 'Ojo con esos dos', 'Eso va pa\' largo'],
  pelea: ['Se armó el lío', 'Diablo, se prendió', 'Eso ta\' caliente', 'Tremendo bochinche', 'Mano, qué lío', 'No se dejó, diablo'],
  confesion: ['Lo soltó todo', 'Eso nadie lo sabía', 'Habló claro, sin miedo', 'Diablo, ¿y eso?', 'Se le salió la verdad'],
  conversacion: ['Escucha esto, mano', 'El chisme ta\' bueno', 'Tremendo coro en la casa', 'Diablo, ¿y eso?', 'Qué lo qué con eso'],
  reto: ['¿Lo logró o no?', 'Tremenda prueba, diablo', 'Ahí se vio quién es quién'],
  gracioso: ['Me morí de la risa', 'Diablo, qué cómico', 'Esa vaina ta\' buena', 'No puede ser, mano', 'Tremendo show'],
};

// con nombres de quien sale (reconocimiento facial): títulos con nombre, que la gente busca. Sin adjetivos de género.
const CON_NOMBRE = {
  romance: ['{A} y {B}: hay química', '¿{A} y {B}? Diablo', '{A} y {B}, ojo ahí', 'Aquí hay química con {A}'],
  pelea: ['{A} se prendió', '{A} no se dejó', '{A} y {B} se enredaron', 'Se armó con {A}'],
  confesion: ['{A} lo soltó todo', '{A} habló claro', 'Lo que dijo {A}, diablo'],
  conversacion: ['Escucha a {A}, mano', '{A} tiró el chisme', '{A} y {B} en el coro', 'Lo que dijo {A}'],
  reto: ['{A} en la prueba', '¿{A} lo logró?'],
  gracioso: ['{A} ta\' en show', '{A} me tiene en risa', 'Diablo con {A}'],
};
const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

export function tituloDominicano({ id = '', tipo = 'conversacion', texto = '', hits = [], nombres = [] } = {}) {
  if (nombres && nombres.length) {
    const opts = (CON_NOMBRE[tipo] || CON_NOMBRE.conversacion).filter((t) => nombres.length > 1 || !t.includes('{B}'));
    return opts[hash(id) % opts.length].replace('{A}', nombres[0]).replace('{B}', nombres[1] || '');
  }
  const base = `${(hits || []).join(' ')} ${texto || ''}`;
  for (const [re, opciones] of PALABRAS) if (re.test(base)) return opciones[hash(id) % opciones.length];
  const pool = POR_TIPO[tipo] || POR_TIPO.conversacion;
  return pool[hash(id) % pool.length];
}
