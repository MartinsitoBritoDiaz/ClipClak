// trivia.mjs — imágenes de trivia («¿Quién crees que gana la casa?», «¿Quién es la más mueble?») con las fotos de los participantes y el logo.
// Salen en 2160×2700 (4:5, feed de Instagram) en 7_MEMES/con_texto/ para poder ir a la cola o a un carrusel como cualquier imagen.
// Uso: node trivia.mjs "pregunta" [todos|mujeres|hombres|id,id,id]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DIRS, ROOT, FFMPEG, rj, wj } from './common.mjs';
import { rutaChrome } from './overlay-render.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const FUENTES = path.join(aqui, '..', 'diseno', 'fuentes');
const LOGO = path.join(aqui, '..', 'diseno', 'logo-burbuja.png');
const FOTOS = path.join(ROOT, '6_PARTICIPANTES', 'fotos');
const RETRATOS = path.join(ROOT, '6_PARTICIPANTES', 'retratos'); // fotos mejores puestas a mano: <id>.png / .jpg / .webp (rony.png, monchy.jpg…); si existe, gana sobre la foto de siempre
const pos = (f, duelo) => (f.startsWith(RETRATOS) ? 'center 22%/cover no-repeat' : duelo ? 'center 40%/cover no-repeat' : 'center 60%/128% auto no-repeat'); // retratos nuevos (4:5, cara arriba) vs fotos viejas con rótulos
const retrato = (p) => { for (const e of ['png', 'jpg', 'jpeg', 'webp']) { const f = path.join(RETRATOS, p.id + '.' + e); if (fs.existsSync(f)) return f; } const f = path.join(FOTOS, p.foto); return fs.existsSync(f) ? f : null; };
export const MUJERES = ['nesi', 'mella1', 'mella2', 'vanessa', 'ely', 'alondra'];
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const u = (f) => pathToFileURL(f).href;

export function participantesTrivia(grupo = 'todos') {
  const todos = rj(path.join(ROOT, '6_PARTICIPANTES', 'participantes.json'), []) || [];
  let lista;
  if (grupo === 'mujeres') lista = todos.filter((p) => MUJERES.includes(p.id));
  else if (grupo === 'hombres') lista = todos.filter((p) => !MUJERES.includes(p.id));
  else if (Array.isArray(grupo)) lista = todos.filter((p) => grupo.includes(p.id));
  else lista = todos;
  lista = lista.filter((p) => retrato(p));
  // Las Mellas (gemelas) salen en una sola casilla con las dos fotos
  const m1 = lista.find((p) => p.id === 'mella1'), m2 = lista.find((p) => p.id === 'mella2');
  const fuera = [];
  const res = lista.filter((p) => p.id !== 'mella2').map((p) => ({ id: p.id, nombre: p.corto || p.nombre, fotos: [retrato(p)] }));
  if (m2 && !m1) res.push({ id: 'mella2', nombre: m2.corto || m2.nombre, fotos: [retrato(m2)] });
  void fuera;
  return res;
}

const HASH = '#lacasadealofoke #lacasadealofoke3 #alofoke #republicadominicana';
export const IDEAS = [
  { id: 'ganador', pregunta: '¿Quién crees que gana la casa?', grupo: 'todos', modo: 'grid', cierre: 'Vota en los comentarios 👇 y etiqueta a quien lo piense igual.' },
  { id: 'mueble_m', pregunta: '¿Quién es la más mueble de la casa?', grupo: 'mujeres', modo: 'grid', cierre: 'Vota en los comentarios 👇 y etiqueta a quien lo piense igual.' },
  { id: 'mueble_h', pregunta: '¿Quién es el más mueble de la casa?', grupo: 'hombres', modo: 'grid', cierre: 'Vota en los comentarios 👇 y etiqueta a quien lo piense igual.' },
  { id: 'sale_primero', pregunta: '¿Quién sale primero de la casa?', grupo: 'todos', modo: 'grid', cierre: 'Dinos tu apuesta en los comentarios 👇' },
  { id: 'chismoso', pregunta: '¿Quién es el más chismoso de la casa?', grupo: 'todos', modo: 'grid', cierre: 'Vota en los comentarios 👇' },
  { id: 'drama', pregunta: '¿Quién arma más drama?', grupo: 'todos', modo: 'grid', cierre: 'Vota en los comentarios 👇 y comparte con tu pana.' },
  { id: 'romance', pregunta: '¿Quién se enamora primero?', grupo: 'todos', modo: 'grid', cierre: 'Dinos quién en los comentarios 👇' },
  { id: 'dormilon', pregunta: '¿Quién duerme más en la casa?', grupo: 'todos', modo: 'grid', cierre: 'Vota en los comentarios 👇' },
  { id: 'manda', pregunta: '¿Quién manda en la casa?', grupo: 'todos', modo: 'grid', cierre: 'Vota en los comentarios 👇' },
  { id: 'gracioso', pregunta: '¿Quién es el más gracioso?', grupo: 'todos', modo: 'grid', cierre: 'Vota en los comentarios 👇' },
  { id: 'duelo_m', pregunta: '¿Con cuál te quedas?', grupo: 'mujeres', modo: 'duelo', cierre: 'Escribe 1 o 2 en los comentarios 👇' },
  { id: 'duelo_h', pregunta: '¿Con cuál te quedas?', grupo: 'hombres', modo: 'duelo', cierre: 'Escribe 1 o 2 en los comentarios 👇' },
  { id: 'duelo_t', pregunta: '¿Quién gana este duelo?', grupo: 'todos', modo: 'duelo', cierre: 'Escribe 1 o 2 en los comentarios 👇' },
];
export const captionDe = (pregunta, cierre) => `${pregunta} 👀\n\n${cierre || 'Vota en los comentarios 👇'}\n\n${HASH}`;

function htmlDuelo(pregunta, gente) {
  const fuentes = [600, 700].map((w) => `@font-face{font-family:'Poppins';font-weight:${w};src:url("${u(path.join(FUENTES, `poppins-${w}.woff2`))}")}`).join('')
    + `@font-face{font-family:'Archivo';font-weight:100 900;font-stretch:62% 125%;src:url("${u(path.join(FUENTES, 'archivo.woff2'))}")}`;
  const caja = (p, n) => `<div style="position:relative;flex:1;height:760px;border-radius:30px;overflow:hidden;border:5px solid #fff;background:#222"><div style="position:absolute;inset:0;background:url('${u(p.fotos[0])}') ${pos(p.fotos[0], true)}"></div>
    <div style="position:absolute;left:0;right:0;bottom:0;padding:70px 10px 16px;text-align:center;background:linear-gradient(transparent,rgba(0,0,0,.9));font:700 44px/1.1 'Poppins',sans-serif;color:#fff"><span style="display:inline-block;background:#E0102F;border-radius:999px;padding:2px 20px;margin-right:10px">${n}</span>${esc(p.nombre)}</div></div>`;
  return `<style>${fuentes}*{box-sizing:border-box}html,body{margin:0;width:1080px;height:1350px;overflow:hidden;background:#0B0D12}
  .m{position:relative;width:1080px;height:1350px;background:radial-gradient(120% 80% at 50% 0%,#3a0a14 0%,#0B0D12 70%);padding:40px;display:flex;flex-direction:column;align-items:center}</style><div class="m">
  <div style="width:100%;min-height:290px;display:flex;align-items:center;justify-content:center;text-align:center;font:900 88px/1.05 'Archivo',sans-serif;text-transform:uppercase;color:#fff;text-shadow:0 4px 0 #E0102F">${esc(pregunta)}</div>
  <div style="position:relative;display:flex;gap:22px;width:100%;margin-top:10px">${caja(gente[0], 1)}${caja(gente[1], 2)}
    <div style="position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:120px;height:120px;border-radius:50%;background:#E0102F;border:6px solid #fff;display:flex;align-items:center;justify-content:center;font:900 52px 'Archivo',sans-serif;color:#fff">VS</div></div>
  <div style="flex:1"></div>
  <div style="display:flex;align-items:center;gap:16px;height:100px"><img src="${u(LOGO)}" style="height:84px"><div style="font:600 30px 'Poppins',sans-serif;color:#E8EAF0">@nocorreana · Comenta tu voto 👇</div></div></div>`;
}

function html(pregunta, gente, modo) {
  if (modo === 'duelo') return htmlDuelo(pregunta, gente);
  const fuentes = [600, 700].map((w) => `@font-face{font-family:'Poppins';font-weight:${w};src:url("${u(path.join(FUENTES, `poppins-${w}.woff2`))}")}`).join('')
    + `@font-face{font-family:'Archivo';font-weight:100 900;font-stretch:62% 125%;src:url("${u(path.join(FUENTES, 'archivo.woff2'))}")}`;
  const n = gente.length;
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 12 ? 4 : 4;
  const filas = Math.ceil(n / cols);
  const q = String(pregunta).length;
  const tq = q > 60 ? 62 : q > 36 ? 74 : 88;
  const areaH = 1350 - 330 - 120; // alto para la cuadrícula (título arriba, logo/pie abajo)
  const gap = 18, w = Math.floor((1080 - 80 - gap * (cols - 1)) / cols);
  const h = Math.min(Math.floor((areaH - gap * (filas - 1)) / filas), Math.round(w * 1.15));
  const tam = cols >= 4 ? 24 : 30;
  const tiles = gente.map((p, i) => {
    const fotos = p.fotos.length === 2
      ? `<div style="position:absolute;inset:0;display:flex"><div style="flex:1;background:url('${u(p.fotos[0])}') center/cover"></div><div style="flex:1;background:url('${u(p.fotos[1])}') center/cover"></div></div>`
      : `<div style="position:absolute;inset:0;background:url('${u(p.fotos[0])}') ${pos(p.fotos[0])}"></div>`;
    return `<div style="position:relative;width:${w}px;height:${h}px;border-radius:26px;overflow:hidden;background:#222;border:4px solid #fff">${fotos}
      <div style="position:absolute;left:0;right:0;bottom:0;padding:34px 8px 10px;text-align:center;background:linear-gradient(transparent,rgba(0,0,0,.88));font:700 ${tam}px/1.1 'Poppins',sans-serif;color:#fff">${esc(p.nombre)}</div></div>`;
  }).join('');
  return `<style>${fuentes}*{box-sizing:border-box}html,body{margin:0;width:1080px;height:1350px;overflow:hidden;background:#0B0D12}
  .m{position:relative;width:1080px;height:1350px;background:radial-gradient(120% 80% at 50% 0%,#3a0a14 0%,#0B0D12 70%);padding:40px;display:flex;flex-direction:column;align-items:center}
  </style><div class="m">
  <div style="width:100%;min-height:290px;display:flex;align-items:center;justify-content:center;text-align:center;font:900 ${tq}px/1.05 'Archivo',sans-serif;font-stretch:100%;text-transform:uppercase;color:#fff;text-shadow:0 4px 0 #E0102F">${esc(pregunta)}</div>
  <div style="display:flex;flex-wrap:wrap;gap:${gap}px;justify-content:center;align-content:flex-start;flex:1;width:100%;margin-top:6px">${tiles}</div>
  <div style="display:flex;align-items:center;gap:16px;height:100px"><img src="${u(LOGO)}" style="height:84px"><div style="font:600 30px 'Poppins',sans-serif;color:#E8EAF0">@nocorreana · Comenta tu voto 👇</div></div>
  </div>`;
}

export function crearTrivia({ pregunta, grupo = 'todos', modo = 'grid', caption, salida }) {
  const chrome = rutaChrome();
  if (!chrome) throw new Error('No encuentro Google Chrome.');
  pregunta = String(pregunta || '').trim();
  if (!pregunta) throw new Error('Escribe la pregunta.');
  if (pregunta.length > 120) throw new Error('La pregunta es muy larga (máximo 120 letras).');
  let gente = participantesTrivia(grupo);
  if (modo === 'duelo') gente = gente.sort(() => Math.random() - 0.5).slice(0, 2);
  if (gente.length < 2) throw new Error('Hacen falta al menos 2 participantes con foto.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trivia-'));
  try {
    const f = path.join(tmp, 't.html'), png = path.join(tmp, 't.png');
    fs.writeFileSync(f, `<!doctype html><meta charset="utf-8">${html(pregunta, gente, modo)}`);
    spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', '--no-first-run', '--user-data-dir=' + path.join(tmp, 'perfil'),
      '--window-size=1080,1350', '--virtual-time-budget=4000', '--allow-file-access-from-files', '--screenshot=' + png, u(f)], { timeout: 60000 });
    if (!fs.existsSync(png)) throw new Error('Chrome no pudo dibujar la imagen.');
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    const c = spawnSync(FFMPEG, ['-y', '-v', 'error', '-i', png, '-vf', 'scale=2160:2700:flags=lanczos', '-q:v', '2', salida]);
    if (c.status !== 0 || !fs.existsSync(salida)) throw new Error('No pude guardar la imagen.');
    wj(salida.replace(/\.jpg$/, '.json'), { texto: pregunta, estilo: 'trivia', modo, grupo: Array.isArray(grupo) ? grupo.join(',') : grupo, caption: caption || captionDe(pregunta), nombres: gente.map((g) => g.nombre) });
    return salida;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , pregunta, g] = process.argv;
  if (!pregunta) { console.error('Uso: node trivia.mjs "pregunta" [todos|mujeres|hombres|id,id]'); process.exit(1); }
  const grupo = !g || ['todos', 'mujeres', 'hombres'].includes(g) ? (g || 'todos') : g.split(',');
  console.log('Listo: ' + crearTrivia({ pregunta, grupo, salida: path.join(DIRS.memes, 'con_texto', 'trivia_' + Date.now().toString(36) + '.jpg') }));
}
