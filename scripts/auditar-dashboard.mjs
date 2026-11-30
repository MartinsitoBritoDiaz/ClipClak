// auditar-dashboard.mjs — abre el Dashboard emulando iPhone/iPad y reporta errores de JavaScript, desbordamiento horizontal y objetivos táctiles < 44 px.
// Uso: node scripts/auditar-dashboard.mjs [http://localhost:4181]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rutaChrome } from './overlay-render.mjs';

const BASE = process.argv[2] || 'http://localhost:4181';
const DISP = { movil: { w: 390, h: 844, dpr: 3 }, ipad: { w: 820, h: 1180, dpr: 2 }, 'ipad-horizontal': { w: 1180, h: 820, dpr: 2 } };
const TABS = ['resumen', 'clips', 'memes', 'trivias', 'cola', 'fuentes', 'rendimiento'];
const perfil = fs.mkdtempSync(path.join(os.tmpdir(), 'aud-'));
const chrome = spawn(rutaChrome(), ['--headless=new', '--disable-gpu', '--remote-debugging-port=9335', '--user-data-dir=' + perfil, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let fallos = 0;
try {
  let ws; for (let i = 0; i < 40 && !ws; i++) { try { ws = (await (await fetch('http://127.0.0.1:9335/json')).json()).find((x) => x.type === 'page')?.webSocketDebuggerUrl; } catch {} if (!ws) await dormir(250); }
  const sock = new WebSocket(ws); await new Promise((r) => (sock.onopen = r));
  let n = 0; const pend = new Map(); const errores = [];
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } else if (d.method === 'Runtime.exceptionThrown') errores.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text); };
  const cdp = (method, params = {}) => new Promise((res) => { const id = ++n; pend.set(id, (d) => res(d.result || {})); sock.send(JSON.stringify({ id, method, params })); });
  await cdp('Runtime.enable'); await cdp('Page.enable');
  for (const [nombre, d] of Object.entries(DISP)) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: d.w, height: d.h, deviceScaleFactor: d.dpr, mobile: true });
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
    await cdp('Page.navigate', { url: `${BASE}/dashboard?demo=1` }); await dormir(3500);
    for (const tab of TABS) {
      errores.length = 0;
      await cdp('Runtime.evaluate', { expression: `irTab('${tab}')` });
      for (let i = 0; i < 16; i++) { const c = await cdp('Runtime.evaluate', { expression: "(document.querySelector('#rendBox')||{}).innerText||'x'" }); if (tab !== 'rendimiento' || c.result.value !== '') break; await dormir(500); }
      await dormir(1500);
      const r = await cdp('Runtime.evaluate', { expression: `JSON.stringify((()=>{const vis=e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!!e.offsetParent||s.position==='fixed'};
        const chicos={};for(const e of document.querySelectorAll('button,a[href],input:not([type=hidden]),select,textarea,summary,.red')){if(!vis(e))continue;if(e.matches('input[type=checkbox],input[type=radio]')&&e.closest('label')){const L=e.closest('label').getBoundingClientRect();if(L.width>=44&&L.height>=44)continue}const b=e.getBoundingClientRect();if(b.width<44||b.height<44){const k=e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0];chicos[k]=(chicos[k]||0)+1}}
        let txt=99,tq='';for(const e of document.querySelectorAll('body *')){if(e.children.length||!e.textContent.trim()||!vis(e))continue;const z=parseFloat(getComputedStyle(e).fontSize);if(z<txt){txt=z;tq=e.tagName.toLowerCase()+'.'+String(e.className).split(' ')[0]}}
        return{ancho:document.documentElement.scrollWidth-document.documentElement.clientWidth,chicos,textoMin:txt,tq}})())` });
      const m = JSON.parse(r.result.value);
      const chicosN = Object.values(m.chicos).reduce((a, b) => a + b, 0);
      const mal = errores.length || m.ancho > 1 || chicosN > 0 || m.textoMin < 11.5;
      if (mal) fallos++;
      console.log(`${mal ? '✗' : '✓'} ${nombre.padEnd(15)} ${tab.padEnd(11)} desborde:${m.ancho} chicos:${chicosN} ${chicosN ? JSON.stringify(m.chicos) : ''} texto-min:${m.textoMin}px${m.textoMin < 11.5 ? ' (' + m.tq + ')' : ''} ${errores.length ? 'ERRORES: ' + errores.join(' | ').slice(0, 300) : ''}`);
    }
  }
  sock.close();
} finally { chrome.kill(); await dormir(500); try { fs.rmSync(perfil, { recursive: true, force: true, maxRetries: 5 }); } catch { } }
console.log(fallos ? `\n${fallos} pantallas con problemas` : '\nTodo bien');
