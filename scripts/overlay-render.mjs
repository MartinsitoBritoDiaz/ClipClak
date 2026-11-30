// overlay-render.mjs — dibuja el overlay «No Corre a Na'» (diseno/overlay.html) como PNG transparentes con Chrome sin ventana,
// uno por cada estado distinto del clip, y escribe la lista para el demuxer concat de ffmpeg (capas.txt).
// Sin dependencias: habla con Chrome por el protocolo DevTools (WebSocket nativo de Node 22).
// Uso: node overlay-render.mjs <spec.json> <carpeta_salida>
// spec = { w:1080, h:1920, escala:1|1.333, dur, tramos:[{ s, e, estado }] }   (estado = lo que recibe pintar() en overlay.html)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
const PLANTILLA = path.join(aqui, '..', 'diseno', 'overlay.html');

export function rutaChrome() {
  const c = [process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'];
  return c.find((f) => f && fs.existsSync(f)) || null;
}

// --- cliente mínimo del protocolo DevTools ---
async function abrirChrome() {
  const exe = rutaChrome();
  if (!exe) throw new Error('No encuentro Google Chrome (o Edge/Chromium). Instálalo o define la variable CHROME.');
  const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-overlay-'));
  const pr = spawn(exe, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--mute-audio',
    '--remote-debugging-port=0', '--user-data-dir=' + perfil, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const to = setTimeout(() => reject(new Error('Chrome no arrancó a tiempo')), 30000);
    pr.stderr.on('data', (d) => { buf += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf); if (m) { clearTimeout(to); resolve(m[1]); } });
    pr.on('exit', (c) => { clearTimeout(to); reject(new Error('Chrome se cerró (' + c + ')')); });
  });
  const port = new URL(wsUrl).port;
  const lista = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pagina = lista.find((t) => t.type === 'page');
  const ws = new WebSocket(pagina.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('no pude conectar con Chrome')); });
  let id = 0; const pend = new Map(), eventos = [];
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const { r, j } = pend.get(d.id); pend.delete(d.id); d.error ? j(new Error(d.error.message)) : r(d.result); } else if (d.method) eventos.push(d); };
  const cmd = (method, params = {}) => new Promise((r, j) => { const n = ++id; pend.set(n, { r, j }); ws.send(JSON.stringify({ id: n, method, params })); });
  const cerrar = () => { try { ws.close(); } catch { } pr.kill(); setTimeout(() => fs.rmSync(perfil, { recursive: true, force: true }), 1500); };
  return { cmd, cerrar, eventos };
}

export async function renderOverlay(spec, out, log = () => {}) {
  fs.mkdirSync(out, { recursive: true });
  const K = spec.escala || 1;
  const ch = await abrirChrome();
  try {
    await ch.cmd('Page.enable');
    await ch.cmd('Emulation.setDeviceMetricsOverride', { width: 1080, height: 1920, deviceScaleFactor: K, mobile: false });
    await ch.cmd('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await ch.cmd('Page.navigate', { url: pathToFileURL(PLANTILLA).href });
    for (let k = 0; k < 100 && !ch.eventos.some((e) => e.method === 'Page.loadEventFired'); k++) await new Promise((r) => setTimeout(r, 100));
    await ch.cmd('Runtime.evaluate', { expression: 'document.fonts.load("900 italic 40px Archivo").then(()=>document.fonts.load("800 40px Archivo")).then(()=>document.fonts.load("700 20px \'JetBrains Mono\'")).then(()=>1)', awaitPromise: true });
    const cache = new Map(); // estado (JSON) → archivo png
    let n = 0;
    for (const t of spec.tramos) {
      const clave = JSON.stringify(t.estado);
      if (cache.has(clave)) { t.png = cache.get(clave); continue; }
      const r = await ch.cmd('Runtime.evaluate', { expression: `pintar(${clave}); Promise.all([document.fonts.ready, ...[...document.images].map((i)=>i.complete?1:new Promise((r)=>{i.onload=i.onerror=r;}))]).then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1)))))`, awaitPromise: true });
      if (r.exceptionDetails) throw new Error('error en la plantilla: ' + JSON.stringify(r.exceptionDetails).slice(0, 300));
      const shot = await ch.cmd('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1080, height: 1920, scale: 1 }, fromSurface: true });
      const f = path.join(out, `capa_${String(n++).padStart(4, '0')}.png`);
      fs.writeFileSync(f, Buffer.from(shot.data, 'base64'));
      cache.set(clave, f); t.png = f;
      if (n % 20 === 0) log(`PROGRESO ${n} capas`);
    }
    log(`  ${n} capas distintas para ${spec.tramos.length} tramos`);
  } finally { ch.cerrar(); }
  // lista concat continua
  const esc = (p) => p.replace(/\\/g, '/').replace(/'/g, "'\\''");
  const tr = spec.tramos.filter((t) => t.e - t.s > 0.0005).sort((a, b) => a.s - b.s);
  const lineas = ['ffconcat version 1.0'];
  for (const t of tr) lineas.push(`file '${esc(t.png)}'`, `duration ${(t.e - t.s).toFixed(4)}`);
  if (tr.length) lineas.push(`file '${esc(tr[tr.length - 1].png)}'`);
  fs.writeFileSync(path.join(out, 'capas.txt'), lineas.join('\n') + '\n');
  // Secuencia de cuadros a FPS fijo (hardlinks a las capas: no ocupa disco). ffmpeg la lee con -framerate FPS -i frames/f_%05d.png:
  // el tiempo de cada capa queda exacto (el demuxer concat con PNG espaciados perdía capas a mitad del clip).
  const FPSO = spec.fps || 30, dirF = path.join(out, 'frames');
  fs.rmSync(dirF, { recursive: true, force: true }); fs.mkdirSync(dirF);
  const total = Math.ceil((spec.dur || (tr.length ? tr[tr.length - 1].e : 0)) * FPSO) + 1;
  let j = 0;
  for (let k = 0; k < total; k++) {
    const t = k / FPSO;
    while (j < tr.length - 1 && t >= tr[j].e) j++;
    const destino = path.join(dirF, `f_${String(k).padStart(5, '0')}.png`);
    try { fs.linkSync(tr[j].png, destino); } catch { fs.copyFileSync(tr[j].png, destino); }
  }
  return { lista: path.join(out, 'capas.txt'), patron: path.join(dirF, 'f_%05d.png'), fps: FPSO };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  renderOverlay(spec, process.argv[3], console.log).then((f) => console.log('OVERLAY_LISTO ' + f.patron)).catch((e) => { console.error('ERROR ' + e.message); process.exit(1); });
}
