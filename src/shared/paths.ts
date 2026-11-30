// Rutas del proyecto (única fuente). Las carpetas de datos se llenan solas y no se suben a git.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = process.env.GTA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const tools = process.env.GTA_TOOLS || path.join(ROOT, 'herramientas');

export const DIRS = {
  grabaciones: path.join(ROOT, '1_GRABACIONES'),
  momentos: path.join(ROOT, '2_MOMENTOS'),
  clips: path.join(ROOT, '3_CLIPS'),
  listos: path.join(ROOT, '4_LISTOS'),
  publicar: path.join(ROOT, '5_PUBLICAR'),
  participantes: path.join(ROOT, '6_PARTICIPANTES'),
  memes: path.join(ROOT, '7_MEMES'),
  herramientas: tools,
  sensores: path.join(ROOT, 'sensores'),
} as const;

const win = process.platform === 'win32';
export const PYTHON = process.env.CASA_PY || path.join(tools, 'venv', win ? 'Scripts' : 'bin', win ? 'python.exe' : 'python');
export const FFMPEG = process.env.FFMPEG || 'ffmpeg';
export const existe = (p: string) => fs.existsSync(p);
