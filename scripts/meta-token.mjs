// meta-token.mjs — extiende el token de Meta (de ~1 h a ~60 días) y lo renueva antes de que venza. NUNCA imprime el token.
// Necesita en .env: META_APP_ID, META_APP_SECRET (Meta → tu app → Configuración → Básica) y META_IG_TOKEN.
// Uso:  node scripts/meta-token.mjs             → extiende/renueva y guarda el token nuevo en .env
//       node scripts/meta-token.mjs --estado    → solo muestra cuántos días le quedan
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, cargarEnv, flag } from './common.mjs';

const E = () => cargarEnv(); // se relee en cada uso (el token cambia cuando se extiende)
const cred = () => ({ APP: E().META_APP_ID, SEC: E().META_APP_SECRET, TOKEN: E().META_IG_TOKEN });
const mask = (x) => { const { SEC, TOKEN } = cred(); return String(x).split(TOKEN || '\u0000').join('***').split(SEC || '\u0000').join('***').replace(/(EAA|IGAA)[A-Za-z0-9_-]{30,}/g, '***'); };

export async function estadoToken(t = cred().TOKEN) {
  const { APP, SEC } = cred();
  const app = APP && SEC ? `${APP}|${SEC}` : t;
  const r = await fetch('https://graph.facebook.com/v21.0/debug_token?input_token=' + encodeURIComponent(t) + '&access_token=' + encodeURIComponent(app)).then((x) => x.json());
  if (r.error) throw new Error(mask(r.error.message));
  const d = r.data || {};
  return { valido: !!d.is_valid, vence: d.expires_at ? new Date(d.expires_at * 1000) : null, dias: d.expires_at ? Math.round(((d.expires_at * 1000 - Date.now()) / 86400e3) * 10) / 10 : null };
}

// pide un token nuevo de ~60 días y lo guarda en .env (devuelve solo el estado: nunca el token)
export async function extenderToken() {
  const { APP, SEC, TOKEN } = cred();
  if (!TOKEN) throw new Error('Falta META_IG_TOKEN en el .env');
  if (!APP || !SEC) throw new Error('Para extenderlo faltan META_APP_ID y META_APP_SECRET en el .env (Meta → tu app → Configuración → Básica; el secreto no lo pegues en el chat).');
  const u = new URL('https://graph.facebook.com/v21.0/oauth/access_token');
  u.search = new URLSearchParams({ grant_type: 'fb_exchange_token', client_id: APP, client_secret: SEC, fb_exchange_token: TOKEN }).toString();
  const r = await fetch(u, { signal: AbortSignal.timeout(30000) }).then((x) => x.json());
  if (r.error || !r.access_token) throw new Error(mask((r.error && r.error.message) || 'sin respuesta'));
  const f = path.join(ROOT, '.env'), lineas = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  lineas[lineas.findIndex((l) => l.startsWith('META_IG_TOKEN='))] = 'META_IG_TOKEN=' + r.access_token;
  fs.writeFileSync(f, lineas.join('\n'), { mode: 0o600 });
  return estadoToken(r.access_token);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fmt = (v) => `${v.valido ? 'válido' : 'NO válido'} · vence ${v.vence ? v.vence.toLocaleString('es-DO') : 'nunca'}${v.dias != null ? ` (${v.dias} días)` : ''}`;
  try {
    if (!cred().TOKEN) throw new Error('Falta META_IG_TOKEN en el .env');
    console.log('Token actual: ' + fmt(await estadoToken()));
    if (!flag('estado')) console.log('Listo: token extendido y guardado en .env · ahora ' + fmt(await extenderToken()));
  } catch (e) { console.error('ERROR ' + mask(e.message)); process.exit(1); }
}
