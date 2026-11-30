// publicar.mjs — de un clip (título, quién sale, tipo de momento) arma lo que el usuario necesita para SUBIRLO él mismo:
//   · título/gancho (opciones) · texto + hashtags por red (TikTok, Instagram, Facebook) · prompt de MINIATURA por red · crédito.
// NUNCA publica nada. Si Claude (en el chat) escribe mejores textos, los guarda en el JSON del clip (campos `publicar` y `miniaturas`)
// y esos mandan sobre lo que arma esta función.
import { maskWord } from './captions.mjs';
import { DIRS, rj } from './common.mjs';
import path from 'node:path';

export const REDES = [
  { id: 'tiktok', nombre: 'TikTok', formato: '9:16', tam: '1080×1920' },
  { id: 'instagram', nombre: 'Instagram Reels', formato: '9:16', tam: '1080×1920' },
  { id: 'facebook', nombre: 'Facebook', formato: '9:16 (Reels) y 16:9 (publicación)', tam: '1080×1920 / 1280×720' },
];

const HASHTAGS_BASE = ['#lacasadealofoke', '#lacasadealofoke3', '#alofoke', '#realityshow', '#republicadominicana'];
const CREDITO = 'Fuente: La Casa de Alofoke / Alofoke Radio Show';
const AVISO_FAN = 'Página de fans, no oficial. Todos los derechos son de Alofoke Media Group.';
const AVISO_GENERICO = 'Página de clips, no oficial. Todos los derechos son de sus dueños.';

// cómo se ve cada tipo de momento (para el prompt de la miniatura)
const TIPOS = {
  pelea: { etq: 'Pelea / discusión', expresion: 'tensión fuerte: caras serias o enojadas, miradas de frente', paleta: 'rojo intenso y negro, brillos naranja', adorno: 'rayos o chispas rojas entre las dos personas y una flecha roja', ganchos: ['SE ARMÓ', 'NO SE AGUANTÓ', 'LO DIJO EN SU CARA'] },
  confesion: { etq: 'Confesión / algo importante', expresion: 'cara seria o sorprendida, mirada directa a la cámara', paleta: 'azul oscuro con dorado', adorno: 'un círculo amarillo resaltando la cara y un signo de exclamación grande', ganchos: ['LO CONFESÓ', 'NADIE LO SABÍA', 'SE SOLTÓ'] },
  conversacion: { etq: 'Conversación / chisme', expresion: 'caras atentas, una persona hablando y otra reaccionando', paleta: 'morado y rosado vivos', adorno: 'burbuja de chisme y una flecha apuntando a quien reacciona', ganchos: ['MIRA LO QUE DIJO', 'EL CHISME', 'ESCUCHA ESTO'] },
  reto: { etq: 'Reto / desafío', expresion: 'emoción y competencia, caras concentradas', paleta: 'verde lima y amarillo', adorno: 'marco de «VS» o contador y una flecha al ganador', ganchos: ['EL RETO', 'QUIÉN GANÓ', 'NO LO LOGRÓ'] },
  romance: { etq: 'Coqueteo / química', expresion: 'dos personas muy cerca, miradas cómplices, sonrisas o abrazo', paleta: 'rosado intenso y rojo con brillos dorados', adorno: 'corazones y una flecha entre las dos personas', ganchos: ['HAY QUÍMICA', 'SE ESTÁN GUSTANDO', 'LO ENAMORÓ'] },
  gracioso: { etq: 'Momento gracioso', expresion: 'risas, caras de sorpresa o vergüenza exageradas', paleta: 'amarillo y naranja brillantes', adorno: 'emoji de risa grande y estrellitas', ganchos: ['NO PARABAN DE REÍR', 'MIRA SU CARA', 'LO MÁS GRACIOSO'] },
};
const TIPO_DEF = TIPOS.conversacion;

const quitarGroserias = (t) => String(t || '').replace(/\p{L}+/gu, (m) => maskWord(m));
const limpiar = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const MAYUS = (t) => limpiar(t).toLocaleUpperCase('es');

// 2–4 palabras para la miniatura: lo que escribió Claude/el usuario, o las primeras palabras fuertes del título
export function textoMiniatura(clip) {
  const dado = limpiar(clip.miniaturaTexto);
  if (dado) return MAYUS(dado).split(' ').slice(0, 4).join(' ');
  const tipo = TIPOS[clip.tipo] || TIPO_DEF;
  const t = limpiar(quitarGroserias(clip.titulo)).replace(/[¡!¿?".,:;]/g, '');
  const pal = t.split(' ').filter(Boolean);
  if (pal.length >= 2 && pal.length <= 4) return MAYUS(pal.join(' '));
  return tipo.ganchos[0];
}

const nombresDe = (clip) => (clip.quien || []).filter(Boolean);
const listaNombres = (n) => (n.length === 0 ? '' : n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1]);


// ---------- descripción para redes: gancho + nombres + pregunta para que comenten (tono dominicano, sin groserías) ----------
const FRASES = { // UNA línea de respaldo (cuando no hay una frase buena del propio clip): chistosa, de las que la gente se identifica. {n} = nombres (máx. 2)
  pelea: ['Yo viendo esto con las cotufas en la mano 🍿', '{n} no vinieron a jugar 🔥 ¿Con quién tú vas?', 'Nadie se calló y yo feliz 😂', 'Esto no se quedó ahí, mano 😳', 'Cuando dices "yo no me meto" y te metes de cabeza 😂'],
  confesion: ['Cuando se te sale la verdad delante de todo el mundo 😬', '{n} soltó la que nadie esperaba 😳 ¿Le creen?', 'Pensó que nadie escuchaba 😅', 'La conciencia no perdona, mano 😮'],
  conversacion: ['Yo escuchando el chisme como si no me importara 👀', 'Esto es lo que yo llamo un coro de calidad 😂', '{n} tiró el comentario y se quedó tranquilo 😌', 'Cuando alguien dice "no es chisme" y es chisme 👀'],
  romance: ['Yo cuando mi crush me mira 😏', '{n}: ahí hay química, no me lo nieguen 👀', 'Disimulen, que ya los vimos 😏', 'Eso no es amistad, mano 😂 ¿O sí?'],
  gracioso: ['Yo tratando de no reírme en una reunión 😂', '{n} nos dejó muertos 😂 Etiqueta a quien se ría con esto', 'Imposible no reírse, mano 😂', 'Esto me lo guardo pa\' los días malos 😂'],
  reto: ['Yo cuando dije "eso es fácil" 😤', 'Aquí nadie quería perder 😤 ¿Quién ganó pa\' ti?', 'Se vio quién es quién 😅'],
};
// Frase del propio clip: busca en lo que dijeron una frasecita corta y pegajosa (3–9 palabras) y la pone entre comillas. Sin groserías ni muletillas.
const REMATES = { romance: ['😏'], pelea: ['🔥'], confesion: ['😬'], conversacion: ['👀'], gracioso: ['😂'], reto: ['😤'] };
const FILLER = /^(no|sí|si|ah|eh|oh|ay|oye|mira|bueno|pues|ok|okay|ya|vamos|vámonos|dale|tranquilo|entonces|como|y|pero|que|qué)\b/i;
function fraseDelClip(texto, tipo, semilla) {
  const trozos = String(texto || '').replace(/\s+/g, ' ').split(/(?<=[.!?¿?])\s+|,\s+(?=[A-ZÁÉÍÓÚÑ])/).map((x) => limpiar(x).replace(/^[¿¡"\s]+|[.,;:"\s]+$/g, '')).filter(Boolean);
  let mejor = null;
  for (const t of trozos) {
    const pal = t.split(' ').filter(Boolean), n = pal.length;
    if (n < 4 || n > 9 || t.length > 70) continue;
    const limpio = quitarGroserias(t);
    if (/\*/.test(limpio) || /(\b\w+\b)(\W+\1){1,}/i.test(t)) continue; // con groserías enmascaradas o repetidas («no, no, no»)
    if (FILLER.test(t) && n < 5) continue;
    const fuertes = pal.filter((w) => w.replace(/\W/g, '').length >= 5).length;
    const rel = /[!?]/.test(t) || /\b(yo|me|mi|nunca|siempre|nada|todo|nadie|amor|mentira|loco|loca|mano|quiero|amo|bebé)\b/i.test(t);
    let sc = (rel ? 0 : -4) + fuertes * 1.2 + (n >= 4 && n <= 8 ? 2 : 0) + (/[!?]/.test(t) ? 1.5 : 0) + (/\b(yo|me|mi|nunca|siempre|nada|todo|nadie|amor|verdad|mentira|loco|loca|mano)\b/i.test(t) ? 2 : 0) - (FILLER.test(t) ? 1.5 : 0);
    if (!mejor || sc > mejor.sc) mejor = { t: limpio, sc };
  }
  if (!mejor || mejor.sc < 7) return '';
  const fr = mejor.t.charAt(0).toUpperCase() + mejor.t.slice(1), rem = REMATES[tipo] || REMATES.conversacion;
  return `«${fr}» ${rem[0]}`;
}
const hashDe = (t) => [...String(t || 'x')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const elegir = (lista, semilla, salto = 0) => lista[(semilla + salto) % lista.length];
let _cortos = null;
const nombreCorto = (n) => { if (!_cortos) { _cortos = new Map(); try { for (const p of rj(path.join(DIRS.gente, 'participantes.json'), []) || []) if (p.nombre) _cortos.set(p.nombre, p.corto || p.nombre); } catch { /* sin participantes */ } } return _cortos.get(n) || n; };

function descripcionLarga(clip, { titulo, resumen, nombreFuente, esFuente }) {
  const h = hashDe(clip.id || titulo);
  const nombres = listaNombres(nombresDe(clip).slice(0, 2).map(nombreCorto));
  let linea = resumen;
  if (!linea) {
    if (esFuente) linea = `Momento de ${nombreFuente}.`;
    else if (fraseDelClip(clip.texto, clip.tipo, h)) linea = fraseDelClip(clip.texto, clip.tipo, h); // frase real del clip, entre comillas
    else { const todas = FRASES[clip.tipo] || FRASES.conversacion, ok = todas.filter((x) => nombres || !x.includes('{n}')); linea = elegir(ok.length ? ok : FRASES.conversacion.filter((x) => !x.includes('{n}')), h).replace('{n}', nombres); }
  }
  return titulo + '\n' + linea;
}
function promptMiniatura(red, clip, cfg) {
  const tipo = TIPOS[clip.tipo] || TIPO_DEF;
  const txt = textoMiniatura(clip);
  const quien = listaNombres(nombresDe(clip));
  const escena = clip.escena ? limpiar(clip.escena) : (quien ? `${quien} en un momento de «${clip.fuente ? clip.fuente.nombre : 'La Casa de Alofoke 3'}»` : `un momento de «${clip.fuente ? clip.fuente.nombre : 'La Casa de Alofoke 3'}»`);
  const reglasComunes = `IMPORTANTE: parte de la FOTO REAL adjunta (un cuadro del propio clip). No dibujes, cambies ni inventes los rostros de personas reales: la cara tiene que ser la de la foto. La IA solo agrega fondo, texto, marcos y adornos. Sin logos oficiales de Alofoke ni de YouTube. Texto en español dominicano, escrito sin faltas.`;
  const texto = `Texto grande de 2 a 4 palabras: «${txt}», en mayúsculas, letras gruesas (tipo Impact o Anton), blancas con borde negro grueso y sombra, bien legible desde lejos.`;
  const estilo = `Estilo de miniatura de reality show: colores vivos y contraste alto (${tipo.paleta}), bordes oscurecidos (viñeta), cara bien iluminada y recortada con un contorno blanco fino, ${tipo.adorno}. Expresión que se debe notar: ${tipo.expresion}.`;
  const dato = `Escena: ${escena}. Tipo de momento: ${tipo.etq}.`;
  if (red === 'tiktok') {
    return { red, formato: '9:16 · 1080×1920', zona: 'Deja libres los 150 px de arriba y los 480 px de abajo (ahí TikTok pone botones y descripción). Texto y cara en el centro.', prompt: `Miniatura vertical 9:16 (1080×1920) para un clip de TikTok. ${dato} ${texto} Pon el texto en el tercio de arriba-centro (entre 18% y 40% del alto) y la cara más grande en el centro. ${estilo} ${reglasComunes}` };
  }
  if (red === 'instagram') {
    return { red, formato: '9:16 · 1080×1920 (la cuadrícula del perfil recorta los lados)', zona: 'Todo lo importante (texto y cara) dentro del recuadro central de 4:5 (1080×1350, centrado). Deja libres 250 px arriba y 340 px abajo para la interfaz de Reels.', prompt: `Portada vertical 9:16 (1080×1920) para un Reel de Instagram. ${dato} ${texto} Mantén texto y cara dentro del recuadro central 4:5 para que no se corten en la cuadrícula del perfil. ${estilo} ${reglasComunes}` };
  }
  return [
    { red: 'facebook_reels', formato: '9:16 · 1080×1920', zona: 'Texto y cara en el centro; deja libres 200 px arriba y 400 px abajo.', prompt: `Portada vertical 9:16 (1080×1920) para un Reel de Facebook. ${dato} ${texto} ${estilo} ${reglasComunes}` },
    { red: 'facebook_post', formato: '16:9 · 1280×720 (o 4:5 · 1080×1350 en el feed)', zona: 'Cara a un lado (izquierda o derecha) y el texto en el lado contrario; nada pegado a los bordes.', prompt: `Miniatura horizontal 16:9 (1280×720) para una publicación de Facebook con video. ${dato} ${texto} Pon la cara grande a la derecha y el texto a la izquierda. ${estilo} ${reglasComunes}` },
  ];
}

export function armarPublicacion(clip, cfg = {}) {
  // una fuente adicional (GTA VI, otro directo…) trae su propio crédito, hashtags y aviso; sin fuente (La Casa de Alofoke) todo queda como siempre
  const F = clip.fuente || null;
  const baseTags = F && F.hashtags && F.hashtags.length ? F.hashtags.map((h) => '#' + String(h).replace(/^#/, '').replace(/\s+/g, '')) : HASHTAGS_BASE;
  // sin fuente (La Casa de Alofoke) la descripción ya NO lleva crédito ni aviso de derechos; las fuentes adicionales conservan el suyo
  const credito = F ? (F.creditoTexto || `Fuente: ${F.nombre}`) : '';
  const aviso = F ? (F.aviso || AVISO_GENERICO) : '';
  const nombreFuente = F ? F.nombre : 'La Casa de Alofoke 3';
  const titulo = limpiar(quitarGroserias(clip.titulo)) || 'Momento de ' + nombreFuente;
  const tipo = TIPOS[clip.tipo] || TIPO_DEF;
  const quien = listaNombres(nombresDe(clip));
  const resumen = limpiar(quitarGroserias(clip.resumen || ''));
  const tagNombre = (n) => '#' + String(nombreCorto(n)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
  const extra = [...nombresDe(clip).map(tagNombre), ...(clip.hashtags || [])].map((h) => '#' + String(h).replace(/^#/, '').replace(/\s+/g, '')).filter((h) => h.length > 1);
  const tags = (n) => [...new Set([...extra.slice(0, 3), ...baseTags, ...extra.slice(3)])].slice(0, n).join(' ');
  const cuentas = cfg.cuentas || {};
  const pre = clip.publicar || {};
  const base1 = pre.base || titulo;
  const linea = resumen || (quien ? `${quien} en ${nombreFuente}.` : `Momento de ${nombreFuente}.`);
  const larga = descripcionLarga(clip, { titulo: base1, resumen, quien, nombreFuente, esFuente: !!F });
  const pie = F ? `\n\n${credito}\n${aviso}` : '';
  const redes = {
    tiktok: { texto: (pre.tiktok && pre.tiktok.texto) || `${base1}\n${resumen || linea}`, hashtags: (pre.tiktok && pre.tiktok.hashtags) || tags(4) },
    instagram: { texto: (pre.instagram && pre.instagram.texto) || larga + pie, hashtags: (pre.instagram && pre.instagram.hashtags) || tags(5) },
    facebook: { texto: (pre.facebook && pre.facebook.texto) || larga + pie, hashtags: (pre.facebook && pre.facebook.hashtags) || tags(3) },
  };
  for (const r of Object.values(redes)) r.completo = r.texto + '\n\n' + r.hashtags;
  const titulos = [...new Set([...(clip.titulos || []), titulo, ...tipo.ganchos.map((g) => g[0] + g.slice(1).toLowerCase() + (quien ? ': ' + quien : ''))].map(limpiar).filter(Boolean))].slice(0, 5);
  const m = clip.miniaturas || {};
  const mini = [promptMiniatura('tiktok', clip, cfg), promptMiniatura('instagram', clip, cfg), ...promptMiniatura('facebook', clip, cfg)]
    .map((p) => ({ ...p, prompt: m[p.red] || p.prompt, personalizado: !!m[p.red] }));
  return {
    titulos, redes, miniaturas: mini, textoMiniatura: textoMiniatura(clip), credito, aviso,
    cuentas: { tiktok: cuentas.tiktok || '', instagram: cuentas.instagram || '', facebook: cuentas.facebook || '' },
    verificar: 'Antes de subir: mira el clip completo, confirma que el título dice lo que pasa en el video y que no sale nada íntimo, de salud o de menores.',
  };
}

export function hojaMarkdown(clip, pub) {
  const L = [`# Hoja para publicar — ${clip.titulo}`, '', `Clip: \`${clip.archivo || ''}\``, `Momento del directo: ${clip.hora || ''}${clip.trozo ? ' · trozo ' + clip.trozo : ''}`, `Sale: ${(clip.quien || []).join(', ') || '(sin identificar)'}`, '',
    `> ${pub.verificar}`, '', '## Títulos (elige uno)', ...pub.titulos.map((t, i) => `${i + 1}. ${t}`), ''];
  for (const [id, nombre] of [['tiktok', 'TikTok'], ['instagram', 'Instagram Reels'], ['facebook', 'Facebook']]) L.push(`## ${nombre}`, pub.redes[id].completo, '');
  L.push('## Prompts de miniatura (parte de un cuadro REAL del clip; la IA no dibuja caras)', '');
  for (const p of pub.miniaturas) L.push(`### ${p.red.replace('_', ' ')} · ${p.formato}`, `Zona segura: ${p.zona}`, '', p.prompt, '');
  return L.join('\r\n');
}
