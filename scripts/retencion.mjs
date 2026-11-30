// retencion.mjs — borra los CLIPS terminados (4_LISTOS) pasada la hora de generados, para que el disco y el dashboard no se llenen.
// Cada clip se mide desde SU fecha de creación (campo «creado» de su .json; si se rehace, el reloj empieza de nuevo).
// NUNCA borra:
//   · un clip FIJADO (📌 en el dashboard: «fijado»: true en su .json)
//   · un clip aprobado en la cola de publicación que todavía no salió (pendiente / publicando)
//   · un clip que se está (re)haciendo en este momento
// El panel lo corre cada 5 min para el proyecto principal y para cada fuente adicional (config: retencionClipsHoras en panel_config.json; 0 = no borrar nunca).
import fs from 'node:fs';
import path from 'node:path';
import { rj } from './common.mjs';

const SUFIJOS = ['.mp4', '.json', '_cuadro.jpg', '_portada.jpg', '_min0.jpg', '_min1.jpg', '_min2.jpg', '_min3.jpg', '_min4.jpg', '_min5.jpg', '.es_LA.srt', '_transcripcion.txt'];
const vivo = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch { return false; } };

// listos = carpeta 4_LISTOS · publicar = 5_PUBLICAR · trabajo = 3_CLIPS (para saber si un clip se está rehaciendo)
export function limpiarClips({ listos, publicar, trabajo, horas, ahora = Date.now(), colaDir }) {
  const res = { borrados: 0, mb: 0, ids: [], protegidos: 0 };
  if (!horas || horas <= 0 || !listos || !fs.existsSync(listos)) return res;
  const limite = ahora - horas * 3600e3;
  const cola = ((colaDir || publicar) && rj(path.join(colaDir || publicar, 'cola_publicacion.json'), [])) || []; // la cola es una sola (la del principal) y también guarda clips de fuentes
  const enCola = new Set(cola.filter((x) => x.estado === 'pendiente' || x.estado === 'publicando').map((x) => x.clip));
  for (const n of fs.readdirSync(listos)) {
    const m = /^([a-z0-9]*c\d+)\.json$/.exec(n);
    if (!m) continue;
    const id = m[1], fj = path.join(listos, n);
    const c = rj(fj, null); if (!c) continue;
    const mp4 = path.join(listos, id + '.mp4');
    const t = Date.parse(c.creado) || (fs.existsSync(mp4) ? fs.statSync(mp4).mtimeMs : fs.statSync(fj).mtimeMs);
    if (t > limite) continue;
    // protegidos
    if (c.fijado || enCola.has(id)) { res.protegidos++; continue; }
    if (trabajo && c.momento) { const p = rj(path.join(trabajo, c.momento, 'progreso.json'), null); if (p && p.estado === 'trabajando' && vivo(p.pid)) continue; }
    // antes de borrar, se guarda una ficha liviana (sin video) para poder cruzar cada clip con sus vistas en Instagram/Facebook más adelante
    if (publicar) { try { fs.appendFileSync(path.join(publicar, 'historial_clips.jsonl'), JSON.stringify({ id, momento: c.momento, titulo: c.titulo, tipo: c.tipo, layout: c.layout, quien: c.quien || [], duracion: c.duracion, cortes: c.cortes, personas: c.personas, hora: c.hora, ts: c.ts, creado: c.creado, texto: String(c.texto || '').slice(0, 300), fuente: c.fuente ? c.fuente.nombre : null, origen: c.origen && c.origen.calidad, subido: c.subido || {}, enlaces: c.enlaces || {}, borrado: new Date(ahora).toISOString() }) + '\n'); } catch { /* sin ficha no se pierde nada importante */ } }
    for (const s of SUFIJOS) { const f = path.join(listos, id + s); if (fs.existsSync(f)) { res.mb += fs.statSync(f).size / 1048576; fs.rmSync(f, { force: true }); } }
    if (publicar) fs.rmSync(path.join(publicar, id + '_hoja.md'), { force: true });
    res.borrados++; res.ids.push(id);
  }
  res.mb = Math.round(res.mb);
  return res;
}

// Tope de clips SIN cola: nunca más de `max` (los que están en la cola de publicación, los 📌 fijados y los que se están haciendo no cuentan).
// Si hay más, se borran los más viejos. raices = [{ listos, trabajo, nombre }]; la cola es una sola (colaDir).
export function limitarClips({ raices, colaDir, max = 15 }) {
  const cola = (colaDir && rj(path.join(colaDir, 'cola_publicacion.json'), [])) || [];
  const enCola = new Set(cola.filter((x) => x.estado === 'pendiente' || x.estado === 'publicando').map((x) => x.clip));
  const lista = [];
  for (const r of raices) {
    if (!r.listos || !fs.existsSync(r.listos)) continue;
    for (const n of fs.readdirSync(r.listos)) {
      const m = /^([a-z0-9]*c\d+)\.json$/.exec(n); if (!m) continue;
      const id = m[1], fj = path.join(r.listos, n), c = rj(fj, null); if (!c) continue;
      if (c.fijado || enCola.has(id)) continue;
      if (r.trabajo && c.momento) { const p = rj(path.join(r.trabajo, c.momento, 'progreso.json'), null); if (p && p.estado === 'trabajando' && vivo(p.pid)) continue; }
      const mp4 = path.join(r.listos, id + '.mp4');
      lista.push({ id, listos: r.listos, t: Date.parse(c.creado) || (fs.existsSync(mp4) ? fs.statSync(mp4).mtimeMs : fs.statSync(fj).mtimeMs) });
    }
  }
  lista.sort((a, b) => b.t - a.t);
  const res = { borrados: 0, mb: 0, ids: [] };
  for (const x of lista.slice(max)) {
    for (const s of SUFIJOS) { const f = path.join(x.listos, x.id + s); if (fs.existsSync(f)) { res.mb += fs.statSync(f).size / 1048576; fs.rmSync(f, { force: true }); } }
    res.borrados++; res.ids.push(x.id);
  }
  res.mb = Math.round(res.mb);
  return res;
}
