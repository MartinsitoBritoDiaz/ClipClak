import fs from 'node:fs';
import path from 'node:path';

export function leerJson<T>(archivo: string): T | null {
  try { return JSON.parse(fs.readFileSync(archivo, 'utf8').replace(/^﻿/, '')) as T; } catch { return null; }
}
// archivo temporal + renombrar: nadie lee un JSON a medias
export function escribirJson(archivo: string, datos: unknown): void {
  fs.mkdirSync(path.dirname(archivo), { recursive: true });
  const tmp = archivo + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(datos, null, 1), 'utf8');
  fs.renameSync(tmp, archivo);
}
