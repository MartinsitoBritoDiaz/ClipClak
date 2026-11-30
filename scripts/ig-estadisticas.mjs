// ig-estadisticas.mjs — lee de Instagram (API oficial de Meta) las publicaciones de la cuenta y sus estadísticas,
// y las guarda en 5_PUBLICAR/instagram_estadisticas.json para saber QUÉ CLIPS FUNCIONAN.
// Necesita en .env: META_IG_TOKEN (con instagram_basic + instagram_manage_insights) y META_IG_USER_ID. Solo LEE: no publica ni cambia nada.
// Uso: node scripts/ig-estadisticas.mjs [--max 100] [--quiet]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRS, cargarEnv, wj, arg, flag } from './common.mjs';

let TOKEN = '', ID = '', BASE = '';
function recargar() {
  const E = { ...cargarEnv(), ...process.env };
  TOKEN = E.META_IG_TOKEN || ''; ID = E.META_IG_USER_ID || '';
  // tokens EAA… (login de Facebook) van al servidor de Facebook; IGAA… (login de Instagram) al de Instagram
  BASE = (TOKEN.startsWith('IGAA') ? 'https://graph.instagram.com' : 'https://graph.facebook.com') + '/' + (E.META_GRAPH_VERSION || 'v21.0');
}
recargar();
// Meta repite el token dentro de sus mensajes de error: SIEMPRE se enmascara antes de mostrar nada
const mask = (x) => String(x).split(TOKEN).join('***').replace(/(EAA|IGAA)[A-Za-z0-9_-]{30,}/g, '***');

async function api(ruta, params = {}) {
  const u = new URL(BASE + '/' + ruta);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set('access_token', TOKEN);
  const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) { const e = new Error(mask((j.error && j.error.message) || 'HTTP ' + r.status)); e.code = j.error && j.error.code; throw e; }
  return j;
}

export async function leerPublicaciones(max = 100) {
  const out = [];
  let j = await api(ID + '/media', { fields: 'id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count', limit: '50' });
  for (;;) {
    out.push(...(j.data || []));
    if (out.length >= max || !(j.paging && j.paging.next)) break;
    const r = await fetch(j.paging.next, { signal: AbortSignal.timeout(30000) }); j = await r.json();
    if (j.error) throw new Error(mask(j.error.message));
  }
  return out.slice(0, max);
}

// cada tipo de publicación admite métricas distintas; se prueba de la lista más completa a la más corta
const CONJUNTOS = [
  ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions', 'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time'],
  ['views', 'reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions'],
  ['reach', 'likes', 'comments', 'shares', 'saved', 'total_interactions'],
  ['reach', 'saved'],
];
export async function insightsDe(id) {
  let ultimo = null;
  for (const metricas of CONJUNTOS) {
    try {
      const j = await api(id + '/insights', { metric: metricas.join(',') });
      const m = {}; for (const x of j.data || []) m[x.name] = (x.values && x.values[0] && x.values[0].value) ?? (x.total_value && x.total_value.value) ?? null;
      return m;
    } catch (e) { ultimo = e; if (e.code !== 100) break; }
  }
  throw ultimo;
}

export async function descargarTodo({ max = 100, log = () => {} } = {}) {
  recargar();
  if (!TOKEN || !ID) throw new Error('Falta META_IG_TOKEN o META_IG_USER_ID en el .env');
  const medios = await leerPublicaciones(max);
  log(`${medios.length} publicaciones leídas; pidiendo estadísticas…`);
  const res = []; let i = 0;
  const trabajador = async () => {
    while (i < medios.length) {
      const m = medios[i++];
      let ins = {}, err = null;
      try { ins = await insightsDe(m.id); } catch (e) { err = e.message; }
      const alc = ins.reach ?? null, inter = ins.total_interactions ?? ((m.like_count || 0) + (m.comments_count || 0) + (ins.shares || 0) + (ins.saved || 0));
      res.push({
        id: m.id, tipo: m.media_product_type, formato: m.media_type, enlace: m.permalink, fecha: m.timestamp,
        primeraLinea: String(m.caption || '').split('\n')[0].slice(0, 120), caption: String(m.caption || '').slice(0, 600),
        vistas: ins.views ?? null, alcance: alc, megusta: ins.likes ?? m.like_count ?? 0, comentarios: ins.comments ?? m.comments_count ?? 0,
        compartidos: ins.shares ?? null, guardados: ins.saved ?? null, interacciones: inter,
        segundosPromedio: ins.ig_reels_avg_watch_time != null ? Math.round(ins.ig_reels_avg_watch_time / 100) / 10 : null,
        tasaInteraccion: alc ? Math.round((inter / alc) * 1000) / 10 : null, errorInsights: err,
      });
    }
  };
  await Promise.all([trabajador(), trabajador(), trabajador(), trabajador()]);
  res.sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
  let perfil = null;
  try { const c = await api(ID, { fields: 'username,name,followers_count,media_count' }); perfil = { usuario: c.username, nombre: c.name, seguidores: c.followers_count, publicaciones: c.media_count }; } catch { /* el perfil es opcional */ }
  const doc = { leido: new Date().toISOString(), cuenta: ID, perfil, total: res.length, publicaciones: res };
  wj(path.join(DIRS.publicar, 'instagram_estadisticas.json'), doc);
  return doc;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const doc = await descargarTodo({ max: +arg('max', 100), log: (l) => console.log(l) }).catch((e) => { console.error('ERROR ' + mask(e.message)); process.exit(1); });
  const p = doc.publicaciones, num = (x) => (x == null ? '—' : x);
  const conVistas = p.filter((x) => x.vistas != null);
  console.log(`\nGuardado en 5_PUBLICAR/instagram_estadisticas.json · ${p.length} publicaciones (${p.filter((x) => x.errorInsights).length} sin estadísticas)`);
  if (!flag('quiet')) {
    console.log('\nMÁS VISTAS (vistas · alcance · ♥ · 💬 · ↗ compart. · 🔖 guard. · seg. prom. | fecha | título)');
    for (const x of [...conVistas].sort((a, b) => b.vistas - a.vistas).slice(0, 12)) console.log(`${String(num(x.vistas)).padStart(6)} · ${String(num(x.alcance)).padStart(6)} · ♥${String(x.megusta).padStart(3)} · 💬${String(x.comentarios).padStart(2)} · ↗${String(num(x.compartidos)).padStart(2)} · 🔖${String(num(x.guardados)).padStart(2)} · ${String(num(x.segundosPromedio)).padStart(4)}s | ${x.fecha.slice(5, 16).replace('T', ' ')} | ${x.tipo} | ${x.primeraLinea.slice(0, 45)}`);
    const suma = (k) => conVistas.reduce((a, x) => a + (x[k] || 0), 0);
    console.log(`\nTOTAL: ${suma('vistas')} vistas · ${suma('alcance')} de alcance · ${suma('megusta')} me gusta · ${suma('comentarios')} comentarios · ${suma('compartidos')} compartidos · ${suma('guardados')} guardados`);
    const porTipo = {}; for (const x of conVistas) { (porTipo[x.tipo] ||= []).push(x.vistas); }
    for (const [t, v] of Object.entries(porTipo)) console.log(`  ${t}: ${v.length} publicaciones · promedio ${Math.round(v.reduce((a, b) => a + b, 0) / v.length)} vistas`);
  }
}
