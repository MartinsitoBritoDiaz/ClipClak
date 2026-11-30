// ig-rendimiento.mjs — ¿qué tipo de clips funciona más en Instagram?
// Junta las estadísticas de Instagram (5_PUBLICAR/instagram_estadisticas.json, las baja ig-estadisticas.mjs) con lo que sabemos de cada clip
// (formato del overlay, duración, tipo de momento, quién sale) y calcula rankings, grupos y frases claras.
// Como los clips se suben a mano, cada reel se empareja con su clip por el TÍTULO (primera línea del texto que sale del dashboard)
// y por la hora (el reel se publica después de que el clip se genera). Los datos de clips vienen de 4_LISTOS y de 5_PUBLICAR/historial_clips.jsonl
// (una ficha que se guarda antes de borrar cada clip). Solo LEE.
import fs from 'node:fs';
import path from 'node:path';
import { DIRS, rj } from './common.mjs';

export const sinAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const norm = (t) => sinAcento(t).replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const prom = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const horaRD = (iso) => (new Date(iso).getUTCHours() + 20) % 24; // UTC−4
const franja = (h) => (h < 6 ? 'madrugada (0–6 h)' : h < 12 ? 'mañana (6–12 h)' : h < 18 ? 'tarde (12–18 h)' : 'noche (18–24 h)');

// tipo de momento según el estilo del título (cuando no hay ficha del clip)
const REGLAS = [
  ['romance', /quimica|gustando|coqueteo|ojo (con|ahi)|beso|celos|novi|va pa. largo/],
  ['pelea', /se armo|prendio|no se dejo|lio|bochinche|enredaron|caliente|respet|se dejo/],
  ['confesion', /solto|hablo claro|verdad|nadie lo sabia|lo que dijo|se le salio/],
  ['conversacion', /escucha|chisme|coro|que lo que|tiro el chisme|mira lo que dijo/],
  ['gracioso', /risa|comico|show|mori|no puede ser/],
  ['reto', /prueba|logro|nominacion|reto/],
];
const ETQ_TIPO = { romance: 'romance / química', pelea: 'pelea / lío', confesion: 'confesión', conversacion: 'conversación / chisme', gracioso: 'gracioso', reto: 'reto', accion: 'acción (juegos)', epico: 'épico (juegos)' };
const ETQ_LAYOUT = { logoSubs: 'logo + subtítulos', soloLogo: 'solo logo (sin subtítulos)', simple: 'logo de perfil + subtítulos', compacta2: 'encabezado compacto v2', compacta: 'encabezado compacto', completa: 'pantalla completa con hook', clasico: 'clásico 16:9', juego: 'marco juego 16:9' };

// fichas de clips: los que siguen en 4_LISTOS + las guardadas antes de borrarse
function cargarClips() {
  const out = new Map();
  const hist = path.join(DIRS.publicar, 'historial_clips.jsonl');
  if (fs.existsSync(hist)) for (const l of fs.readFileSync(hist, 'utf8').split('\n')) { if (!l.trim()) continue; try { const c = JSON.parse(l); out.set(c.id + '|' + c.creado, c); } catch { /* línea rota */ } }
  if (fs.existsSync(DIRS.listos)) for (const n of fs.readdirSync(DIRS.listos)) { if (!/^[a-z0-9]*c\d+\.json$/.test(n)) continue; const c = rj(path.join(DIRS.listos, n), null); if (c && c.id) out.set(c.id + '|' + c.creado, c); }
  return [...out.values()].filter((c) => c.titulo && c.creado);
}

export function construirRendimiento() {
  const doc = rj(path.join(DIRS.publicar, 'instagram_estadisticas.json'), null);
  if (!doc) return { vacio: true };
  const gente = rj(path.join(DIRS.gente, 'participantes.json'), []) || [];
  const nombres = [...new Set(gente.map((p) => p.corto || p.nombre))];
  const clips = cargarClips();
  const porTitulo = new Map();
  for (const c of clips) { const k = norm(c.titulo); if (k) (porTitulo.get(k) || porTitulo.set(k, []).get(k)).push(c); }

  const reels = doc.publicaciones.filter((p) => p.tipo === 'REELS' && p.vistas != null).map((p) => {
    const t = norm(p.primeraLinea), cand = (porTitulo.get(t) || []).filter((c) => Date.parse(c.creado) <= Date.parse(p.fecha) + 5 * 60e3)
      .sort((a, b) => Date.parse(b.creado) - Date.parse(a.creado));
    const clip = cand[0] || null; // el clip más reciente con ese título que ya existía cuando se publicó
    const tipoTitulo = (REGLAS.find(([, re]) => re.test(t)) || [])[0] || (/^#/.test(p.primeraLinea) || !p.primeraLinea ? 'sin título' : 'otro');
    const mencion = nombres.filter((n) => sinAcento(p.caption).includes(sinAcento(n)));
    const quien = clip && (clip.quien || []).length ? clip.quien : mencion;
    const dur = clip && clip.duracion ? clip.duracion : null;
    return {
      id: p.id, enlace: p.enlace, fecha: p.fecha, horaRD: horaRD(p.fecha), titulo: p.primeraLinea || '(solo hashtags)',
      vistas: p.vistas, alcance: p.alcance, megusta: p.megusta || 0, comentarios: p.comentarios || 0, compartidos: p.compartidos || 0, guardados: p.guardados || 0,
      segundos: p.segundosPromedio, duracionClip: dur, retencion: dur && p.segundosPromedio != null ? Math.min(100, Math.round((p.segundosPromedio / dur) * 100)) : null,
      interaccion: p.tasaInteraccion,
      tipo: (clip && clip.tipo) || tipoTitulo, layout: clip ? clip.layout : null, participantes: quien, conNombre: nombres.some((n) => sinAcento(p.primeraLinea).includes(sinAcento(n))),
      clip: clip ? { id: clip.id, layout: clip.layout, duracion: clip.duracion, cortes: clip.cortes, tipo: clip.tipo } : null,
    };
  });

  const grupo = (clave) => {
    const g = {};
    for (const r of reels) for (const k of [].concat(clave(r)).filter(Boolean)) (g[k] ||= []).push(r);
    return Object.entries(g).map(([nombre, v]) => {
      const vs = v.map((x) => x.vistas), tv = vs.reduce((a, b) => a + b, 0);
      return { nombre, n: v.length, promedio: prom(vs), mediana: mediana(vs), max: Math.max(...vs), megustaPct: tv ? Math.round((v.reduce((a, x) => a + x.megusta, 0) / tv) * 1000) / 10 : 0, guardados: v.reduce((a, x) => a + x.guardados, 0), chica: v.length < 5 };
    }).sort((a, b) => b.mediana - a.mediana || b.promedio - a.promedio);
  };
  const grupos = {
    'Tipo de momento': grupo((r) => ETQ_TIPO[r.tipo] || (r.tipo === 'sin título' ? 'sin título (solo hashtags)' : 'otro / genérico')),
    'Participantes': grupo((r) => (r.participantes.length ? r.participantes : '(sin nombre)')),
    'Hora de publicación (RD)': grupo((r) => franja(r.horaRD)),
    '¿El título lleva un nombre?': grupo((r) => (r.conNombre ? 'título con nombre' : 'título sin nombre')),
    'Cuánto se ve (segundos promedio)': grupo((r) => (r.segundos == null ? null : r.segundos >= 15 ? '15 s o más' : r.segundos >= 11 ? '11 a 15 s' : 'menos de 11 s')),
    'Formato del overlay': grupo((r) => (r.layout ? ETQ_LAYOUT[r.layout] || r.layout : null)),
    'Duración del clip': grupo((r) => (r.duracionClip == null ? null : r.duracionClip < 20 ? 'menos de 20 s' : r.duracionClip < 26 ? '20 a 26 s' : '26 s o más')),
  };
  for (const k of Object.keys(grupos)) if (!grupos[k].length) delete grupos[k];

  // ---- frases claras (se comparan MEDIANAS para que un reel viral no engañe) ----
  const insights = [], vs = reels.map((r) => r.vistas), total = vs.reduce((a, b) => a + b, 0), orden = [...reels].sort((a, b) => b.vistas - a.vistas);
  if (reels.length >= 5 && total) {
    const top2 = orden.slice(0, 2).reduce((a, r) => a + r.vistas, 0), pct = Math.round((top2 / total) * 100);
    if (pct >= 40) insights.push({ nivel: 'info', texto: `Dos reels (${orden[0].vistas.toLocaleString('es-DO')} y ${orden[1].vistas.toLocaleString('es-DO')} vistas) suman el ${pct} % de todas las vistas; un reel típico tiene unas ${mediana(vs)}. Uno viral puede ser suerte: mira qué tienen en común, no solo el número.` });
  }
  const gr = grupos['Cuánto se ve (segundos promedio)'] || [], alto = gr.find((g) => g.nombre === '15 s o más'), bajo = gr.find((g) => g.nombre === 'menos de 11 s');
  if (alto && bajo && alto.n >= 2) insights.push({ nivel: 'ok', texto: `La retención es lo que más separa a los reels buenos: cuando la gente se queda 15 s o más, el reel promedia ${alto.promedio.toLocaleString('es-DO')} vistas (mediana ${alto.mediana}); cuando se va antes de 11 s, ${bajo.promedio} (mediana ${bajo.mediana}). Los primeros 2–3 segundos deciden.` });
  const lay = (grupos['Formato del overlay'] || []).filter((g) => g.n >= 3);
  if (lay.length >= 2) insights.push({ nivel: 'ok', texto: `Por formato (solo clips ya emparejados): «${lay[0].nombre}» va mejor (mediana ${lay[0].mediana} vistas, ${lay[0].n} reels) que «${lay[lay.length - 1].nombre}» (mediana ${lay[lay.length - 1].mediana}, ${lay[lay.length - 1].n} reels).` });
  else if (!lay.length) insights.push({ nivel: 'info', texto: `Todavía no puedo comparar formatos del overlay: solo ${reels.filter((r) => r.layout).length} reels están emparejados con su clip (el historial empezó a guardarse el 24-nov por la noche). Sigue copiando el texto desde el dashboard para que el título coincida.` });
  const pp = (grupos['Participantes'] || []).filter((g) => g.n >= 3 && g.nombre !== '(sin nombre)');
  if (pp.length) insights.push({ nivel: 'info', texto: `Participantes con 3 reels o más: ${pp.slice(0, 3).map((g) => `${g.nombre} (mediana ${g.mediana}, ${g.n} reels)`).join(' · ')}.` });
  const mejor = orden[0];
  if (mejor) insights.push({ nivel: 'info', texto: `El más visto: «${mejor.titulo}» · ${mejor.vistas.toLocaleString('es-DO')} vistas, ${mejor.segundos != null ? mejor.segundos + ' s de visualización promedio, ' : ''}${mejor.megusta} me gusta, ${mejor.guardados} guardados${mejor.participantes.length ? ', con ' + mejor.participantes.join(', ') : ''}.` });
  if (reels.length < 50) insights.push({ nivel: 'aviso', texto: `Muestra chica: ${reels.length} reels${doc.perfil ? ' y ' + doc.perfil.seguidores + ' seguidores' : ''}. Los grupos con menos de 5 reels (marcados con ⚠) son orientativos, no conclusiones.` });

  return {
    leido: doc.leido, perfil: doc.perfil || null, emparejados: reels.filter((r) => r.clip).length, clipsConocidos: clips.length,
    totales: { reels: reels.length, vistas: total, mediana: mediana(vs), promedio: prom(vs), megusta: reels.reduce((a, r) => a + r.megusta, 0), comentarios: reels.reduce((a, r) => a + r.comentarios, 0), compartidos: reels.reduce((a, r) => a + r.compartidos, 0), guardados: reels.reduce((a, r) => a + r.guardados, 0) },
    insights, grupos, reels: orden,
  };
}
