// INFRAESTRUCTURA: el sensor de Python (OpenCV + audio) como adaptador del puerto SensorDeClips.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { SensorDeClips } from '../application/puertos.ts';
import type { SenalesClip } from '../domain/clip/tipos.ts';
import { leerJson } from '../shared/json-store.ts';
import { DIRS, PYTHON } from '../shared/paths.ts';

export class SensorPython implements SensorDeClips {
  medir(video: string): SenalesClip {
    const tmp = path.join(os.tmpdir(), `sensor-${process.pid}-${Date.now()}.json`);
    try {
      const r = spawnSync(PYTHON, [path.join(DIRS.sensores, 'clip-sensor.py'), video, tmp], { timeout: 240000, encoding: 'utf8' });
      const datos = leerJson<SenalesClip>(tmp);
      if (r.status !== 0 || !datos) throw new Error('El sensor no pudo medir el clip: ' + String(r.stderr || r.stdout).slice(-200));
      return datos;
    } finally { fs.rmSync(tmp, { force: true }); }
  }
}
