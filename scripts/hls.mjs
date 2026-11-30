// hls.mjs — lectura del directo de YouTube por HLS, sin recodificar nada.
// YouTube entrega el directo en segmentos de ~5 s, con el MISMO número de secuencia en todas las calidades (360p, audio, 1080p).
// Por eso el grabador baja barato (360p) y anota la secuencia de cada segmento; después, para un momento elegido,
// se piden EXACTAMENTE esos segmentos en la mejor calidad (1080p60) mientras sigan en la ventana DVR (~1 hora).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { YTDLP, FFMPEG, run } from './common.mjs';

export const TZ_RD = 'America/Santo_Domingo';

// salida estándar completa de un proceso
export function salida(cmd, args, { timeoutMs = 90000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { windowsHide: true });
    let out = '', err = '';
    const to = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => { clearTimeout(to); resolve({ code: -1, out, err: String(e) }); });
    p.on('close', (code) => { clearTimeout(to); resolve({ code, out, err }); });
  });
}

// Pide a yt-dlp las URLs de los playlists HLS. calidad: '240p' | '360p' | '480p' | '720p' | 'audio'
// Devuelve { vivo, titulo, video, audio, hq, hqDesc, calidadDesc } o { vivo:false, motivo }
export async function fuentesDirecto(link, calidad = '360p') {
  const r = await salida(YTDLP, ['-J', '--no-warnings', '--no-playlist', link]);
  if (r.code !== 0) return { vivo: false, motivo: 'yt-dlp no pudo leer el link: ' + r.err.trim().split('\n').pop() };
  let j; try { j = JSON.parse(r.out); } catch { return { vivo: false, motivo: 'respuesta rara de yt-dlp' }; }
  if (j.live_status !== 'is_live') return { vivo: false, motivo: 'el directo no está en vivo (' + j.live_status + ')', titulo: j.title };
  const fs_ = (j.formats || []).filter((f) => String(f.protocol || '').startsWith('m3u8'));
  const audios = fs_.filter((f) => f.vcodec === 'none' && f.acodec !== 'none' || (f.resolution === 'audio only'));
  const videos = fs_.filter((f) => f.vcodec && f.vcodec !== 'none' && f.height);
  const audio = audios.find((f) => f.format_id === '234') || audios.sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];
  const porAlto = videos.slice().sort((a, b) => a.height - b.height || (a.fps || 0) - (b.fps || 0));
  const hq = porAlto[porAlto.length - 1];
  let video = null;
  if (calidad !== 'audio') {
    const h = parseInt(calidad, 10) || 360;
    video = porAlto.filter((f) => f.height <= h).pop() || porAlto[0];
  }
  if (!audio || (!video && calidad !== 'audio')) return { vivo: false, motivo: 'no encontré los formatos HLS del directo' };
  const desc = (f) => (f ? `${f.width}×${f.height}@${Math.round(f.fps || 30)}` : 'solo audio');
  return { vivo: true, titulo: j.title, video: video && video.url, audio: audio.url, hq: hq && hq.url, hqDesc: desc(hq), calidadDesc: desc(video) };
}

// Lee un playlist HLS: [{seq, dur, url, pdt(ms)}]
export async function leerPlaylist(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) { const e = new Error('playlist HTTP ' + r.status); e.status = r.status; throw e; }
  const txt = await r.text();
  let seq = 0, dur = 0, pdt = null;
  const segs = [];
  for (const l of txt.split(/\r?\n/)) {
    if (l.startsWith('#EXT-X-MEDIA-SEQUENCE:')) seq = parseInt(l.split(':')[1], 10);
    else if (l.startsWith('#EXT-X-PROGRAM-DATE-TIME:')) pdt = Date.parse(l.slice(25));
    else if (l.startsWith('#EXTINF:')) dur = parseFloat(l.slice(8));
    else if (l && !l.startsWith('#')) { segs.push({ seq, dur, url: l, pdt }); if (pdt != null) pdt += dur * 1000; seq++; }
  }
  return segs;
}

// Baja un segmento (con reintentos)
export async function bajarSegmento(url, intentos = 4) {
  let ultimo;
  for (let k = 0; k < intentos; k++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw Object.assign(new Error('segmento HTTP ' + r.status), { status: r.status });
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { ultimo = e; if (e.status === 403 || e.status === 404) break; await new Promise((s) => setTimeout(s, 800 * (k + 1))); }
  }
  throw ultimo;
}

// Nombre de archivo con la hora RD: AAAAMMDD_HHMMSS
export function nombreRD(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ_RD, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}${p.month}${p.day}_${p.hour}${p.minute}${p.second}`;
}

// Une video .ts + audio .aac (bajados por segmentos) en un MP4 sin recodificar.
export async function unir(vts, aac, mp4) {
  const args = ['-y', '-v', 'error'];
  if (vts) args.push('-i', vts);
  args.push('-i', aac);
  if (vts) args.push('-map', '0:v:0', '-map', '1:a:0'); else args.push('-map', '0:a:0');
  args.push('-c', 'copy', '-movflags', '+faststart', mp4);
  return run(FFMPEG, args);
}

/**
 * Baja en la MEJOR calidad el tramo [t0, t0+dur] de un trozo grabado, usando las secuencias que anotó el grabador.
 * trozo = entrada de trozos.json con { seq0, durs:[...] }.  Devuelve { ok, archivo, desc } o { error }.
 * El archivo resultante empieza EXACTAMENTE en t0 (se recorta con precisión de cuadro).
 */
export async function bajarTramoHQ({ link, trozo, t0, dur, carpeta, log = () => {} }) {
  if (trozo == null || trozo.seq0 == null || !Array.isArray(trozo.durs)) return { error: 'este trozo no tiene las secuencias del directo (no lo grabó grabador.mjs)' };
  const acum = [0];
  for (const d of trozo.durs) acum.push(acum[acum.length - 1] + d);
  let iA = 0; while (iA + 1 < trozo.durs.length && acum[iA + 1] <= t0) iA++;
  let iB = iA; while (iB + 1 < trozo.durs.length && acum[iB + 1] < t0 + dur) iB++;
  const seqs = []; for (let i = iA; i <= iB; i++) seqs.push(trozo.seq0 + i);
  const fu = await fuentesDirecto(link, 'audio');
  if (!fu.vivo || !fu.hq) return { error: 'no pude abrir el directo en alta calidad: ' + (fu.motivo || 'sin formatos') };
  const [pv, pa] = await Promise.all([leerPlaylist(fu.hq), leerPlaylist(fu.audio)]);
  const mv = new Map(pv.map((s) => [s.seq, s])), ma = new Map(pa.map((s) => [s.seq, s]));
  const faltan = seqs.filter((q) => !mv.has(q) || !ma.has(q));
  if (faltan.length) {
    const masViejo = pv.length ? pv[0].seq : null;
    return { error: masViejo != null && seqs[0] < masViejo ? 'ese momento ya salió de la ventana de 1 hora de YouTube' : `faltan ${faltan.length} segmentos en YouTube` };
  }
  fs.mkdirSync(carpeta, { recursive: true });
  const vF = path.join(carpeta, 'hq_video.ts'), aF = path.join(carpeta, 'hq_audio.aac');
  const vB = [], aB = [];
  log(`Bajando ${seqs.length} segmentos en ${fu.hqDesc}…`);
  for (let i = 0; i < seqs.length; i += 4) {
    const lote = seqs.slice(i, i + 4);
    const res = await Promise.all(lote.map((q) => Promise.all([bajarSegmento(mv.get(q).url), bajarSegmento(ma.get(q).url)])));
    for (const [v, a] of res) { vB.push(v); aB.push(a); }
    log(`PROGRESO ${Math.min(i + 4, seqs.length)}/${seqs.length} segmentos HQ`);
  }
  fs.writeFileSync(vF, Buffer.concat(vB)); fs.writeFileSync(aF, Buffer.concat(aB));
  const off = Math.max(0, t0 - acum[iA]);
  const out = path.join(carpeta, 'hq.mp4'), unido = path.join(carpeta, 'hq_unido.mp4');
  // 1) unir video+audio SIN recodificar (los dos quedan empezando en 0, como los trozos del grabador)
  //    (hacer -ss directo sobre el .ts de YouTube perdía los primeros segundos de video y desfasaba el audio)
  const u = await unir(vF, aF, unido);
  fs.rmSync(vF, { force: true }); fs.rmSync(aF, { force: true });
  if (u.code !== 0 || !fs.existsSync(unido)) return { error: 'no pude unir el tramo HQ: ' + u.stderr.slice(-200) };
  // 2) recorte exacto sobre el MP4 + recodificación casi sin pérdida (archivo intermedio)
  const r = await run(FFMPEG, ['-y', '-v', 'error', '-ss', off.toFixed(3), '-i', unido, '-t', dur.toFixed(3),
    '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'libx264', '-crf', '12', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-avoid_negative_ts', 'make_zero', out]);
  fs.rmSync(unido, { force: true });
  if (r.code !== 0 || !fs.existsSync(out)) return { error: 'ffmpeg no pudo recortar el tramo HQ: ' + r.stderr.slice(-200) };
  return { ok: true, archivo: out, desc: fu.hqDesc };
}
