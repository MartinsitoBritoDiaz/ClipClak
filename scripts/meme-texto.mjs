// meme-texto.mjs — pone TEXTO a un meme de la pestaña Memes (imagen 4:5 de 2160×2700 (se dibuja a 1080×1350 con escala ×2), el formato del feed de Instagram).
// Estilos: «banda» (franja blanca arriba con el texto, como los memes clásicos de Instagram), «clasico» (letras blancas con borde negro sobre la foto;
// con «|» separas lo de arriba y lo de abajo), «tuit» (tarjeta tipo captura de tuit con la foto adentro).
// Se dibuja con Chrome (el mismo que ya usa el overlay) y se guarda en 7_MEMES/con_texto/. Uso: node meme-texto.mjs <meme.jpg> "texto" [estilo]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DIRS, FFMPEG } from './common.mjs';
import { rutaChrome } from './overlay-render.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const FUENTES = path.join(aqui, '..', 'diseno', 'fuentes');
export const ESTILOS = [
  { id: 'banda', nombre: 'Franja blanca', ayuda: 'El texto arriba en una franja blanca (el meme clásico).' },
  { id: 'clasico', nombre: 'Letras con borde', ayuda: 'Letras blancas sobre la foto. Usa « | » para separar arriba y abajo.' },
  { id: 'tuit', nombre: 'Captura de tuit', ayuda: 'Una tarjeta tipo tuit con la foto adentro.' },
];
const esc = (t) => String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const u = (f) => pathToFileURL(f).href;

function html(estilo, texto, imgUrl) {
  const fuentes = [400, 500, 600, 700].map((w) => `@font-face{font-family:'Poppins';font-weight:${w};src:url("${u(path.join(FUENTES, `poppins-${w}.woff2`))}")}`).join('')
    + `@font-face{font-family:'Archivo';font-weight:100 900;font-stretch:62% 125%;src:url("${u(path.join(FUENTES, 'archivo.woff2'))}")}`;
  const base = `${fuentes}*{box-sizing:border-box}html,body{margin:0;width:1080px;height:1350px;overflow:hidden;background:#fff}.m{position:relative;width:1080px;height:1350px;overflow:hidden}.foto{background:#000 url("${imgUrl}") center bottom/cover no-repeat}`;
  // tamaño de letra según el largo (que siempre quepa)
  const n = String(texto).length;
  if (estilo === 'clasico') {
    const [arriba, abajo] = String(texto).includes('|') ? String(texto).split('|').map((x) => x.trim()) : ['', String(texto).trim()];
    const tam = (t) => (t.length > 70 ? 56 : t.length > 40 ? 70 : 86);
    const caja = (t, pos) => (t ? `<div style="position:absolute;left:40px;right:40px;${pos};text-align:center;font:900 ${tam(t)}px/1.05 'Archivo',sans-serif;font-stretch:100%;text-transform:uppercase;color:#fff;-webkit-text-stroke:0;text-shadow:-5px -5px 0 #000,5px -5px 0 #000,-5px 5px 0 #000,5px 5px 0 #000,0 6px 0 #000,0 -6px 0 #000,6px 0 0 #000,-6px 0 0 #000">${esc(t)}</div>` : '');
    return `<style>${base}</style><div class="m foto">${caja(arriba, 'top:40px')}${caja(abajo, 'bottom:250px')}</div>`;
  }
  if (estilo === 'tuit') {
    const tam = n > 160 ? 40 : n > 90 ? 48 : 56;
    return `<style>${base}body{background:#0F1115}</style><div class="m" style="background:#0F1115;color:#E8EAF0;font-family:'Poppins',sans-serif;padding:52px 56px 56px;display:flex;flex-direction:column;gap:26px">
      <div style="display:flex;gap:18px;align-items:center"><div style="width:84px;height:84px;border-radius:50%;background:#E0102F;display:flex;align-items:center;justify-content:center;font:700 19px/1 'Poppins';text-align:center;color:#fff;border:3px solid #4C6FFF">NO CORRE<br>A NA’</div>
      <div><div style="font:600 34px/1.2 'Poppins'">No Corre a Na’</div><div style="font:400 28px/1.2 'Poppins';color:#8B92A5">@nocorreana</div></div></div>
      <div style="font:500 ${tam}px/1.3 'Poppins';white-space:pre-wrap">${esc(String(texto).replace(/\n{2,}/g, '\n'))}</div>
      <div class="foto" style="flex:1;min-height:300px;border-radius:32px;border:2px solid #2A2F3C"></div></div>`;
  }
  // banda (por defecto): franja blanca con el texto + foto; todo en 1080×1350
  const tam = n > 120 ? 44 : n > 70 ? 54 : n > 35 ? 64 : 76;
  return `<style>${base}</style><div class="m" style="background:#fff;display:flex;flex-direction:column"><div style="padding:44px 48px 36px;font:600 ${tam}px/1.22 'Poppins',sans-serif;color:#111;white-space:pre-wrap">${esc(texto)}</div><div class="foto" style="flex:1"></div></div>`;
}

export function memeConTexto({ meme, texto, estilo = 'banda', salida }) {
  const chrome = rutaChrome();
  if (!chrome) throw new Error('No encuentro Google Chrome.');
  if (!fs.existsSync(meme)) throw new Error('No encuentro el meme: ' + meme);
  texto = String(texto || '').trim();
  if (!texto) throw new Error('Escribe el texto del meme.');
  if (texto.length > 400) throw new Error('El texto es muy largo (máximo 400 letras).');
  if (!ESTILOS.some((e) => e.id === estilo)) estilo = 'banda';
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'meme-texto-'));
  try {
    const f = path.join(tmp, 'm.html'), png = path.join(tmp, 'm.png');
    fs.writeFileSync(f, `<!doctype html><meta charset="utf-8">${html(estilo, texto, u(meme))}`);
    const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=2', '--no-first-run', '--user-data-dir=' + path.join(tmp, 'perfil'),
      '--window-size=1080,1350', '--virtual-time-budget=4000', '--allow-file-access-from-files', '--screenshot=' + png, u(f)], { timeout: 60000 });
    if (!fs.existsSync(png)) throw new Error('Chrome no pudo dibujar el meme.');
    fs.mkdirSync(path.dirname(salida), { recursive: true });
    const c = spawnSync(FFMPEG, ['-y', '-v', 'error', '-i', png, '-vf', 'scale=2160:2700:flags=lanczos', '-q:v', '2', salida]);
    if (c.status !== 0 || !fs.existsSync(salida)) throw new Error('No pude guardar la imagen.');
    return salida;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , meme, texto, estilo] = process.argv;
  if (!meme || !texto) { console.error('Uso: node meme-texto.mjs <meme.jpg> "texto" [banda|clasico|tuit]'); process.exit(1); }
  const out = path.join(DIRS.memes, 'con_texto', path.basename(meme, '.jpg') + '_' + (estilo || 'banda') + '_' + Date.now().toString(36) + '.jpg');
  console.log('Listo: ' + memeConTexto({ meme, texto, estilo: estilo || 'banda', salida: out }));
}
