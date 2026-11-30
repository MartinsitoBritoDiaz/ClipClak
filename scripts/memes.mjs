// memes.mjs — memes de reacción (imágenes SIN texto, con las expresiones de los participantes y el logo pequeño) para el tab «Memes» del dashboard.
// Salen de video en 1080p del directo (memes.py hace la detección de caras, el reconocimiento y la expresión).
//   · automático: hacer-clip.mjs lo llama al terminar cada clip, con el tramo en alta calidad que ya bajó (no cuesta descarga)
//   · a pedido (botón «Generar memes»): node memes.mjs --recientes 6  → baja en 1080p los momentos más recientes que aún no se usaron
//   · un momento: node memes.mjs m0271
// Guarda las imágenes en 7_MEMES/ y el índice en 7_MEMES/memes.json (los memes se quedan hasta que los borres; la limpieza horaria no los toca).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRS, ROOT, CFG_FILE, PY, rj, wj, run, arg, flag, facePy, seguirProgreso } from './common.mjs';
import { bajarTramoHQ } from './hls.mjs';

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const IDX_MEMES = path.join(DIRS.memes, 'memes.json');
export const memesLeer = () => rj(IDX_MEMES, []) || [];

// Saca memes de un video y los agrega al índice. Devuelve cuántos salieron.
export async function memesDeVideo({ video, momento, max = 6, log = () => {} }) {
  fs.mkdirSync(DIRS.memes, { recursive: true });
  const py = facePy() || PY;
  const tmp = path.join(DIRS.memes, '_trabajo', momento); fs.mkdirSync(tmp, { recursive: true });
  const fJson = path.join(tmp, 'memes.json');
  const r = await run(py, [path.join(aqui, 'memes.py'), video, '--salida', DIRS.memes, '--prefijo', momento, '--max', String(max), '--json', fJson],
    { env: { GTA_DIR: ROOT, PYTHONIOENCODING: 'utf-8' }, onLine: (s, l) => { if (/^MEMES_/.test(l)) log(l); } });
  if (r.code === 3) return 0; // video de baja calidad: no se hacen
  if (r.code !== 0) throw new Error('memes.py falló: ' + r.stderr.slice(-300));
  const nuevos = rj(fJson, []) || [];
  const info = rj(path.join(DIRS.momentos, 'momentos.json'), []).find((m) => m.id === momento) || {};
  const idx = memesLeer().filter((m) => m.momento !== momento); // si se rehace el momento, se reemplazan sus memes
  for (const n of nuevos) idx.push({ ...n, momento, ts: info.ts || null, creado: new Date().toISOString(), usado: false });
  wj(IDX_MEMES, idx);
  fs.rmSync(tmp, { recursive: true, force: true });
  return nuevos.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.mkdirSync(path.join(DIRS.memes, '_trabajo'), { recursive: true });
  seguirProgreso(path.join(DIRS.memes, '_trabajo', 'progreso.json'), { tipo: 'memes', titulo: 'Generando memes' });
  const cfg = rj(CFG_FILE, {}) || {};
  const link = (cfg.directo && cfg.directo.link) || 'https://www.youtube.com/watch?v=Dxi1CRQMQZo';
  const ya = new Set(memesLeer().map((m) => m.momento));
  const momentos = rj(path.join(DIRS.momentos, 'momentos.json'), []) || [];
  const trozos = rj(path.join(DIRS.grab, 'trozos.json'), []) || [];
  let ids;
  const pedido = process.argv[2] && !process.argv[2].startsWith('--') ? [process.argv[2]] : null;
  if (pedido) ids = pedido;
  else {
    // los momentos más recientes que YouTube todavía tiene en 1080p (≈ 1 h) y de los que aún no salieron memes; los de más puntos primero
    const limite = Date.now() - 50 * 60e3, n = +arg('recientes', 6);
    ids = momentos.filter((m) => !ya.has(m.id) && m.ts && Date.parse(m.ts) > limite && m.estado !== 'descartado')
      .sort((a, b) => (b.score || 0) - (a.score || 0)).slice(0, n).map((m) => m.id);
  }
  console.log(`PASO 1/${Math.max(1, ids.length)} ${ids.length ? 'Buscando expresiones en ' + ids.length + ' momentos…' : 'No hay momentos recientes sin revisar'}`);
  let total = 0, k = 0;
  for (const id of ids) {
    k++;
    console.log(`PASO ${k}/${ids.length} Momento ${id}: ${fs.existsSync(path.join(DIRS.clips, id, 'seg.mp4')) ? 'usando el video en alta calidad guardado' : 'bajando el tramo en 1080p'}…`);
    let video = path.join(DIRS.clips, id, 'seg.mp4'), temporal = null;
    if (!fs.existsSync(video)) {
      const m = momentos.find((x) => x.id === id), tz = m && trozos.find((t) => t.archivo === m.trozo);
      if (!m || !tz || tz.seq0 == null) { console.log('  sin datos para bajarlo, salto'); continue; }
      temporal = path.join(DIRS.memes, '_trabajo', 'hq_' + id);
      const r = await bajarTramoHQ({ link, trozo: tz, t0: Math.max(0, m.t0 - 0.4), dur: m.t1 - m.t0 + 0.8, carpeta: temporal });
      if (!r.ok) { console.log('  no pude bajarlo en 1080p: ' + r.error); continue; }
      video = r.archivo;
    }
    try { const n = await memesDeVideo({ video, momento: id, max: +arg('max', 6), log: (l) => console.log('  ' + l) }); total += n; } catch (e) { console.log('  ERROR ' + e.message); }
    if (temporal) fs.rmSync(temporal, { recursive: true, force: true });
  }
  console.log(`Listo: ${total} memes nuevos`);
  console.log('MEMES_LISTOS ' + DIRS.memes);
}
