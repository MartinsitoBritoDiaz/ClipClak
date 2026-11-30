// capturas.mjs — saca capturas del Dashboard emulando iPhone / iPad / escritorio (Chrome + protocolo DevTools). Los videos y fotos salen difuminados (?demo=1).
// Uso: node scripts/capturas.mjs [http://localhost:4181]   → docs/capturas/<dispositivo>-<pestaña>.png
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rutaChrome } from './overlay-render.mjs';

const BASE = process.argv[2] || 'http://localhost:4181';
const SALIDA = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'docs', 'capturas');
const DISPOSITIVOS = { movil: { w: 390, h: 844, dpr: 3, mobile: true }, ipad: { w: 820, h: 1180, dpr: 2, mobile: true }, escritorio: { w: 1440, h: 900, dpr: 1, mobile: false } };
const TABS = ['resumen', 'clips', 'memes', 'trivias', 'cola', 'fuentes', 'rendimiento'];
fs.mkdirSync(SALIDA, { recursive: true });

const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'capt-'));
const chrome = spawn(rutaChrome(), ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=9333', '--user-data-dir=' + perfil, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let ws;
  for (let i = 0; i < 40 && !ws; i++) { try { const t = await (await fetch('http://127.0.0.1:9333/json')).json(); ws = t.find((x) => x.type === 'page')?.webSocketDebuggerUrl; } catch {} if (!ws) await dormir(250); }
  const sock = new WebSocket(ws); await new Promise((r) => (sock.onopen = r));
  let n = 0; const pend = new Map();
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++n; pend.set(id, (d) => (d.error ? rej(new Error(d.error.message)) : res(d.result))); sock.send(JSON.stringify({ id, method, params })); });
  for (const [nombre, d] of Object.entries(DISPOSITIVOS)) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: d.dpr, mobile: d.mobile });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: d.mobile });
    for (const tab of TABS) {
      await cdp('Page.navigate', { url: `${BASE}/dashboard?demo=1#tab-${tab}` });
      await dormir(3500);
      await cdp('Runtime.evaluate', { expression: `location.hash='#tab-${tab}'; if (typeof irTab==='function') irTab('${tab}')` });
      for (let i = 0; i < 20; i++) { const c = await cdp('Runtime.evaluate', { expression: "(document.querySelector('#rendBox')||{}).innerText||''" }); if (tab !== 'rendimiento' || !/Cargando/.test(c.result.value || 'Cargando')) break; await dormir(500); }
      await dormir(1200);
      // medir desbordamiento horizontal (señal de que algo no cabe en la pantalla)
      const o = await cdp('Runtime.evaluate', { expression: 'JSON.stringify({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,peque:[...document.querySelectorAll("button,a,[role=button],input,select")].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.width<40||r.height<40)}).length})' });
      const m = JSON.parse(o.result.value); console.log(nombre, tab, JSON.stringify(m));
      const s = await cdp('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(SALIDA, `${nombre}-${tab}.png`), Buffer.from(s.data, 'base64'));
    }
  }
  sock.close();
} finally { chrome.kill(); fs.rmSync(perfil, { recursive: true, force: true }); }
