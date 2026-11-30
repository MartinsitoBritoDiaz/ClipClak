// RAÍZ DE COMPOSICIÓN: único lugar donde se conectan los adaptadores con los casos de uso.
import { CasosDeUsoClip } from './application/casos-de-uso-clip.ts';
import { ExtractorFfmpeg } from './infrastructure/extractor-ffmpeg.ts';
import { RepositorioClipsJson } from './infrastructure/repositorio-clips-json.ts';
import { SensorPython } from './infrastructure/sensor-python.ts';
import { DIRS } from './shared/paths.ts';

/** casos de uso de clips para una carpeta (por defecto 4_LISTOS) */
export const clips = (dir: string = DIRS.listos) => new CasosDeUsoClip(new RepositorioClipsJson(dir), new SensorPython(), new ExtractorFfmpeg());
