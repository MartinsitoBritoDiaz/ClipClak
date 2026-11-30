# Arquitectura (en migración a TypeScript + arquitectura limpia)

```
src/
  domain/          reglas del negocio, funciones puras, sin archivos ni red (probadas con node --test)
  application/     casos de uso + puertos (interfaces de lo que necesitan del exterior)
  infrastructure/  adaptadores: ffmpeg, sensores Python, JSON en disco, Meta Graph API, Chrome
  presentation/    panel HTTP y Dashboard (pendiente)
  shared/          rutas y utilidades mínimas
  composition.ts   único lugar donde se conectan adaptadores con casos de uso
sensores/          scripts de Python que solo MIDEN (OpenCV, audio, Whisper) y devuelven JSON
scripts/*.mjs      código anterior; se va moviendo a src/ módulo por módulo (las fachadas mantienen los imports)
```
Regla: las dependencias apuntan hacia adentro (infrastructure → application → domain). El dominio no importa nada de afuera.
Node 22.18+ corre `.ts` directo (sin compilar). `npm run tipos` revisa tipos; `npm test` corre las pruebas.

## Estado
- [x] Clips: puntuación y miniatura (`domain/clip`, `application/casos-de-uso-clip`)
- [ ] Análisis de momentos (`analizar-trozo`), grabador, hacer-clip, captions/publicar, publicar-meta, cola, trivias/memes, video-editar, rendimiento IG
- [ ] Panel: separar `server.mjs` en rutas por tema; Dashboard en módulos
- [ ] Datos: mover `1_…7_` a `data/`
