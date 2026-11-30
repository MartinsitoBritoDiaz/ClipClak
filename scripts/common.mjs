// common.mjs — rutas y utilidades compartidas por los scripts del panel «Reality» (La Casa de Alofoke 3).
// Variables (las pone ABRIR_PANEL.bat; si no están, se usan estos valores seguros):
//   GTA_DIR   = carpeta de ESTE proyecto (nombre heredado del panel de GTA: aquí NO es la carpeta de GTA)
//   GTA_TOOLS = herramientas (venv con Whisper, OpenCV, yt-dlp). En Mac: ./herramientas (instalar-mac.sh). En Windows: la carpeta de GTA (solo lectura).
//   PANEL_PORT = puerto del panel (4181)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = path.dirname(fileURLToPath(import.meta.url));
export const GTA_DIR = process.env.GTA_DIR || path.resolve(aqui, '..');
export const ROOT = GTA_DIR;
export const ES_WIN = process.platform === 'win32';
// herramientas: GTA_TOOLS si está definida; si no, ./herramientas del proyecto (la crea instalar-mac.sh); en Windows, la carpeta de GTA de siempre
const toolsDef = () => {
  const local = path.join(ROOT, 'herramientas');
  if (fs.existsSync(path.join(local, 'venv'))) return local;
  return ES_WIN ? 'D:\\CLIPS OBS LAPTOP\\gta 6\\herramientas' : local;
};
export const DIRS = {
  grab: path.join(ROOT, '1_GRABACIONES'),
  momentos: path.join(ROOT, '2_MOMENTOS'),
  clips: path.join(ROOT, '3_CLIPS'),
  listos: path.join(ROOT, '4_LISTOS'),
  publicar: path.join(ROOT, '5_PUBLICAR'),
  gente: path.join(ROOT, '6_PARTICIPANTES'),
  memes: path.join(ROOT, '7_MEMES'),
  nuevas: path.join(ROOT, 'herramientas_nuevas'),
  tools: process.env.GTA_TOOLS || toolsDef(),
};
// ejecutables dentro de un venv: Windows usa Scripts\x.exe, macOS/Linux bin/x
const venvBin = (venv, x) => path.join(venv, ES_WIN ? 'Scripts' : 'bin', ES_WIN ? x + '.exe' : x);
export const PY = process.env.CASA_PY || venvBin(path.join(DIRS.tools, 'venv'), 'python');
export const YTDLP = process.env.CASA_YTDLP || venvBin(path.join(DIRS.tools, 'venv'), 'yt-dlp');
// Python con OpenCV para las caras: el venv del proyecto si trae cv2 (Mac); si no, el de la skill beyondgtaclips (Windows)
const BGT_PY = venvBin(path.join(os.homedir(), '.beyondgtaclips', 'venv'), 'python');
let _facePy;
export function facePy() {
  if (_facePy !== undefined) return _facePy;
  if (process.env.CASA_FACE_PY) return (_facePy = process.env.CASA_FACE_PY);
  const r = fs.existsSync(PY) ? spawnSync(PY, ['-c', 'import cv2'], { windowsHide: true }) : { status: 1 };
  _facePy = r.status === 0 ? PY : fs.existsSync(BGT_PY) ? BGT_PY : null;
  return _facePy;
}
// modelo de caras YuNet: herramientas/modelos/face_yunet.onnx o el de beyondgtaclips
export const CARAS_MODELO = process.env.CARAS_MODELO || [path.join(DIRS.tools, 'modelos', 'face_yunet.onnx'), path.join(os.homedir(), '.beyondgtaclips', 'models', 'face_yunet.onnx')].find((f) => fs.existsSync(f)) || '';
export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE || 'ffprobe';
// fuentes para los subtítulos (Arial Black + Arial) según el sistema
export const FUENTES = (ES_WIN
  ? ['ariblk.ttf', 'arial.ttf'].map((f) => path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', f))
  : ['/System/Library/Fonts/Supplemental/Arial Black.ttf', '/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial Black.ttf', '/Library/Fonts/Arial.ttf']
).filter((f) => fs.existsSync(f));
// abre una carpeta (o muestra un archivo) en el Finder / Explorador
export function abrirEnSistema(p, esArchivo) {
  const [cmd, args] = ES_WIN ? ['explorer.exe', [esArchivo ? '/select,' + p : p]] : process.platform === 'darwin' ? ['open', esArchivo ? ['-R', p] : [p]] : ['xdg-open', [esArchivo ? path.dirname(p) : p]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
}
export const CFG_FILE = path.join(ROOT, 'panel_config.json');

export const rj = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return d; } };
// escribe JSON de forma segura (archivo temporal + renombrar): el panel nunca lee un archivo a medias
export function wj(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = f + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1), 'utf8');
  fs.renameSync(tmp, f);
}

// ¿Esta carpeta es una FUENTE adicional (otro directo o video, p. ej. GTA VI)? Lo dice el archivo fuente.json.
// Sin ese archivo (el proyecto principal, La Casa de Alofoke) FUENTE es null y todo se comporta exactamente como siempre.
export const FUENTE = rj(path.join(ROOT, 'fuente.json'), null);
// carpeta del proyecto principal (una fuente vive en <principal>/fuentes/<id>)
export const RAIZ_PRINCIPAL = FUENTE ? path.resolve(ROOT, '..', '..') : ROOT;

export function slugify(s) {
  return (
    String(s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'video'
  );
}

export function fmt(t) {
  t = Math.max(0, t || 0);
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
export const hms = (t) => `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

export function probe(file) {
  const r = spawnSync(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) throw new Error('ffprobe falló: ' + (r.stderr || r.error));
  const j = JSON.parse(r.stdout);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  const [n, d] = String((v && v.avg_frame_rate) || '0/1').split('/').map(Number);
  return {
    duration: parseFloat((j.format && j.format.duration) || (v && v.duration) || (a && a.duration) || 0),
    width: v ? v.width : 0,
    height: v ? v.height : 0,
    fps: d ? Math.round((n / d) * 100) / 100 : 0,
    tieneVideo: !!v,
    tieneAudio: !!a,
    sizeMB: Math.round(((j.format && +j.format.size) || 0) / 1048576),
  };
}

// Ejecuta un proceso; onLine(stream, line) recibe cada línea de salida.
export function run(cmd, args, { cwd, onLine, env } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, windowsHide: true, env: env ? { ...process.env, ...env } : process.env });
    let err = '';
    const feed = (stream) => {
      let buf = '';
      return (d) => {
        buf += d.toString();
        let i;
        while ((i = buf.search(/\r?\n/)) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(buf.indexOf('\n', i) + 1);
          if (stream === 'err') err += line + '\n';
          if (onLine) onLine(stream, line);
        }
      };
    };
    p.stdout.on('data', feed('out'));
    p.stderr.on('data', feed('err'));
    p.on('error', (e) => resolve({ code: -1, stderr: String(e) }));
    p.on('close', (code) => resolve({ code, stderr: err }));
  });
}

export function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}
export function flag(name) {
  return process.argv.includes('--' + name);
}
export function libreGB(dir) {
  try { const s = fs.statfsSync(dir); return Math.round((s.bavail * s.bsize) / 1073741824 * 10) / 10; } catch { return null; }
}

// Avance visible para el dashboard: intercepta las líneas «PASO k/n …» y «PROGRESO …» que imprimen los scripts
// y las guarda en <archivo> (progreso.json). Al salir deja estado listo/error.
export function seguirProgreso(archivo, datos = {}) {
  const p = { ...datos, estado: 'trabajando', paso: 0, pasos: 0, texto: 'Empezando…', detalle: '', inicio: Date.now(), actualizado: Date.now(), pid: process.pid };
  const guardar = () => { p.actualizado = Date.now(); try { wj(archivo, p); } catch { } };
  const log0 = console.log.bind(console), err0 = console.error.bind(console);
  console.log = (...a) => {
    const l = a.join(' ');
    const m = /^PASO (\d+)\/(\d+) (.*)$/.exec(l);
    if (m) { p.paso = +m[1]; p.pasos = +m[2]; p.texto = m[3]; p.detalle = ''; guardar(); }
    else if (/^\s*PROGRESO /.test(l)) { p.detalle = l.trim().replace(/^PROGRESO /, ''); if (Date.now() - p.actualizado > 1500) guardar(); }
    else if (/^(CLIP_LISTO|ANALISIS_LISTO) /.test(l)) { p.resultado = l.split(' ').slice(1).join(' '); }
    log0(...a);
  };
  console.error = (...a) => { const l = a.join(' '); if (/^ERROR/.test(l)) { p.error = l.replace(/^ERROR\s*/, '').slice(0, 400); guardar(); } err0(...a); };
  process.on('exit', (code) => { p.estado = code === 0 ? 'listo' : 'error'; p.fin = Date.now(); guardar(); });
  guardar();
  return p;
}

// Lee <proyecto>/.env (CLAVE=valor por línea; # comentarios). No pisa variables que ya existan en el entorno.
// Ahí van los tokens de Meta: nunca en el código, nunca en el chat.
export function cargarEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return {};
  const out = {};
  for (const l of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(l);
    if (!m || l.trim().startsWith('#')) continue;
    out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}
