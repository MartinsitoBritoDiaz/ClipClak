// captions.mjs — lógica de subtítulos COMPARTIDA entre el render (Node) y el editor (navegador).
// Si cambias algo aquí, cambia a la vez la vista previa y el MP4 final.
// Sin dependencias, sin APIs de Node: debe correr igual en el navegador.

export const DEFAULT_STYLE = {
  captions: true,        // poner subtítulos
  layout: 'fit',         // fit = juego completo + fondo borroso | fill = llenar recortando | split = juego arriba + cámara abajo
  cropX: 0.5,            // 0..1 posición horizontal del recorte (fill/split)
  splitRatio: 0.6,       // fracción de alto que ocupa el juego en split
  facecam: { corner: 'br', size: 0.25, aspect: 1.7778 }, // dónde está mi cara en la grabación (solo split)
  wordsPerLine: 3,
  uppercase: true,
  font: 'Arial Black',
  fontSize: 84,          // px en un lienzo vertical de 1080x1920 (en horizontal se escala x0.85)
  color: '#FFFFFF',
  highlight: '#FFE600',  // color de la palabra que se está diciendo
  outline: 7,
  posY: 0.7,             // 0..1 centro vertical de los subtítulos
  fps: 30,
};

export const FONT_FILES = {
  'Arial Black': 'ariblk.ttf',
  'Impact': 'impact.ttf',
  'Segoe UI Black': 'seguibl.ttf',
};

export function styleOf(project) {
  const s = { ...DEFAULT_STYLE, ...(project.style || {}) };
  s.facecam = { ...DEFAULT_STYLE.facecam, ...((project.style || {}).facecam || {}) };
  return s;
}

const r3 = (x) => Math.round(x * 1000) / 1000;

export function splitWords(text) {
  return String(text || '').trim().split(/\s+/).filter(Boolean);
}

// Cuando editas el texto de una línea, repartimos los tiempos entre las palabras nuevas
// según su largo. Es suficiente para subtítulos y no requiere volver a transcribir.
export function retimeWords(text, start, end) {
  const ws = splitWords(text);
  if (!ws.length) return [];
  const dur = Math.max(end - start, 0.12 * ws.length);
  const total = ws.reduce((a, w) => a + Math.max(w.length, 2), 0);
  let t = start;
  return ws.map((w) => {
    const d = (dur * Math.max(w.length, 2)) / total;
    const o = { w, s: r3(t), e: r3(t + d) };
    t += d;
    return o;
  });
}

// Al editar el TEXTO de una frase conserva el tiempo de las palabras que no cambiaron:
//  · mismo número de palabras → cada una conserva su tiempo (típico: corregir una palabra mal oída);
//  · distinto número → se respetan el inicio y el final que no cambiaron y solo las palabras nuevas se reparten
//    el hueco que ocupaban las cambiadas.
const normW = (w) => String(w).toLowerCase().replace(/[.,;:¡!¿?…"“”«»()\[\]]/g, '');
export function retimeKeep(oldWords, newText, start, end) {
  const nw = splitWords(newText);
  const ow = oldWords || [];
  if (!nw.length) return [];
  if (!ow.length) return retimeWords(newText, start, end);
  if (nw.length === ow.length) return nw.map((w, i) => ({ w, s: ow[i].s, e: ow[i].e }));
  let p = 0;
  while (p < ow.length && p < nw.length && normW(ow[p].w) === normW(nw[p])) p++;
  let q = 0;
  while (q < ow.length - p && q < nw.length - p && normW(ow[ow.length - 1 - q].w) === normW(nw[nw.length - 1 - q])) q++;
  const mid = nw.slice(p, nw.length - q);
  const out = [];
  for (let i = 0; i < p; i++) out.push({ w: nw[i], s: ow[i].s, e: ow[i].e });
  if (mid.length) {
    let s0 = p > 0 ? ow[p - 1].e : start;
    let s1 = q > 0 ? ow[ow.length - q].s : end;
    const need = 0.2 * mid.length;
    if (s1 - s0 < need) {
      // no hay hueco: las palabras nuevas "piden prestado" un poquito de tiempo a la palabra de antes
      s0 = Math.max(p > 0 ? ow[p - 1].s + 0.05 : start, s1 - need);
      if (s1 - s0 < need) s1 = s0 + need;
    }
    out.push(...retimeWords(mid.join(' '), s0, s1));
  }
  for (let i = 0; i < q; i++) { const o = ow[ow.length - q + i]; out.push({ w: nw[nw.length - q + i], s: o.s, e: o.e }); }
  return out;
}

// Lo que se muestra en pantalla: sin comas/puntos (estilo TikTok), conserva ? y !
export function displayWord(w, style) {
  let t = String(w).replace(/[,.;:…"“”«»()\[\]]/g, '').replace(/^[¿¡]+/, (m) => m);
  if (!t) t = String(w);
  return style && style.uppercase ? t.toLocaleUpperCase('es') : t;
}

// Enmascarar groserías en los SUBTÍTULOS (idea del plugin gtavi-claudecode; opción style.maskGroserias): deja la 1ª letra y el resto
// en asteriscos ("f***", "p***"). El audio no cambia. Se compara la palabra completa (no por trozos) para no tocar "computo", "disculpa"…
const GROSERIAS = /^(f+u+c+k+\w*|shit\w*|bitch\w*|puta\w*|puto\w*|mierda\w*|co[ñn]o|carajo\w*|cabr[oó]n\w*|pendej\w*|hostia\w*|ostia\w*|joder|jodid\w*|jod[eé]|verga\w*|culo\w*|comemierda\w*|mamag[uü]ev\w*|chingad\w*|chingar|cojones|cojon\w*)$/i;
export function maskWord(w) {
  return String(w).replace(/\p{L}+/gu, (m) => {
    const base = m.normalize('NFD').replace(/[̀-ͯ]/g, '');
    return GROSERIAS.test(m) || GROSERIAS.test(base) ? m[0] + '*'.repeat(Math.max(2, m.length - 1)) : m;
  });
}

// Agrupa las palabras de un momento en "tarjetas" de N palabras.
// Devuelve [{words:[{w,s,e}], start, end, showStart, showEnd}] en tiempos ABSOLUTOS del video.
export function buildChunks(project, clip) {
  const st = styleOf(project);
  const mask = !!(project.style && project.style.maskGroserias);
  const per = Math.max(1, Math.min(6, Math.round(st.wordsPerLine) || 3));
  const chunks = [];
  for (const seg of project.segments || []) {
    if (seg.hidden) continue;
    if (seg.end <= clip.start || seg.start >= clip.end) continue;
    const words = (seg.words || [])
      .filter((w) => w.e > clip.start && w.s < clip.end)
      .map((w) => ({ w: mask ? maskWord(w.w) : w.w, s: Math.max(w.s, clip.start), e: Math.min(w.e, clip.end) }));
    let cur = [];
    const flush = () => {
      if (cur.length) chunks.push({ words: cur, start: cur[0].s, end: cur[cur.length - 1].e });
      cur = [];
    };
    for (const w of words) {
      if (cur.length && w.s - cur[cur.length - 1].e > 0.7) flush();
      cur.push(w);
      const endsSentence = /[.!?…]$/.test(w.w);
      const endsClause = /[,;:]$/.test(w.w);
      if (cur.length >= per || endsSentence || (endsClause && cur.length >= 2)) flush();
    }
    flush();
  }
  chunks.sort((a, b) => a.start - b.start);
  // cuánto tiempo se queda visible cada tarjeta
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const next = chunks[i + 1];
    const room = next ? Math.max(0, next.start - c.end) : 0.35;
    c.showStart = c.start;
    c.showEnd = Math.max(c.end + Math.min(0.35, room), c.start + 0.3);
    if (next) c.showEnd = Math.min(c.showEnd, Math.max(next.start, c.start + 0.1));
  }
  return chunks;
}

// ---------- ASS (para ffmpeg/libass) ----------
const assTime = (t) => {
  t = Math.max(0, t);
  const cs = Math.round(t * 100);
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
const assColor = (hex) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') || ['', 'FFFFFF'];
  const v = m[1];
  return `&H${v.slice(4, 6)}${v.slice(2, 4)}${v.slice(0, 2)}&`.toUpperCase();
};
const assEscape = (t) => String(t).replace(/\\/g, '\\\\').replace(/\{/g, '(').replace(/\}/g, ')');

export function buildASS(project, clip, W, H) {
  const st = styleOf(project);
  const vertical = H > W;
  const fontSize = Math.round(st.fontSize * (vertical ? 1 : 0.85));
  const outline = Math.max(0, st.outline * (vertical ? 1 : 0.85));
  const chunks = buildChunks(project, clip);
  const main = assColor(st.color);
  const hl = assColor(st.highlight);
  const x = Math.round(W / 2);
  const y = Math.round(H * st.posY);
  const lines = [];
  lines.push('[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 0', 'ScaledBorderAndShadow: yes', '');
  lines.push('[V4+ Styles]');
  lines.push('Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding');
  lines.push(`Style: Cap,${st.font},${fontSize},${main.replace('&H', '&H00').replace(/&$/, '')},&H00FFFFFF,&H00000000,&H96000000,0,0,0,0,100,100,0,0,1,${outline},3,5,${Math.round(W * 0.06)},${Math.round(W * 0.06)},0,1`);
  lines.push('', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text');
  for (const c of chunks) {
    const n = c.words.length;
    const shown = c.words.map((w) => assEscape(displayWord(w.w, st)));
    for (let i = 0; i < n; i++) {
      const a = (i === 0 ? c.showStart : c.words[i].s) - clip.start;
      let b = (i === n - 1 ? c.showEnd : c.words[i + 1].s) - clip.start;
      if (b <= a) b = a + 0.04;
      const parts = shown.map((t, j) => (j === i ? `{\\c${hl}}${t}{\\c${main}}` : t));
      const pop = i === 0 ? '\\fscx88\\fscy88\\t(0,90,\\fscx100\\fscy100)' : '';
      lines.push(`Dialogue: 0,${assTime(a)},${assTime(b)},Cap,,0,0,0,,{\\an5\\pos(${x},${y})${pop}}${parts.join(' ')}`);
    }
  }
  return { text: lines.join('\r\n') + '\r\n', count: chunks.length };
}
