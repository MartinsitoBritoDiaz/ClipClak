# ClipClak · Casa Clips (No Corre a Na')

Un panel que **graba un directo, encuentra solo los mejores momentos, arma los clips verticales 9:16 con logo y subtítulos, y los deja listos para publicar** en Instagram y Facebook. Se maneja desde el teléfono o el iPad.

> Las capturas usan «modo captura» (`?demo=1`), que difumina los videos y las fotos.

## Cómo funciona

```
Directo (YouTube) ──► Grabador ──► Análisis de momentos ──► Clips 9:16 ──► Cola ──► Instagram / Facebook
                      (trozos de    audio + movimiento +      overlay,       1 cada     (con la miniatura
                       10 min)       lo que dicen              subtítulos     50 min      elegida)
                                                              + puntuación 🔥
```
1. **Grabador:** baja el directo en trozos de 10 minutos.
2. **Análisis:** puntúa cada tramo por sonido, movimiento en pantalla y palabras con drama (con Whisper solo en los candidatos).
3. **Clips:** recorta, encuadra, pone logo y subtítulos, y le asigna una **puntuación 🔥 (0–100)** y las 6 mejores miniaturas.
4. **Dashboard:** revisas, editas el texto, eliges la miniatura y programas en la cola.
5. **Publicación:** la cola sube un reel cada cierto tiempo. **Nada se publica sin que tú lo programes.**
6. **Rendimiento:** lee las estadísticas de Instagram y te dice qué tipo de reel funciona.

## Pantallas

### Teléfono
| Resumen | Clips | Cola | Rendimiento |
|---|---|---|---|
| ![Resumen](docs/capturas/movil-resumen.png) | ![Clips](docs/capturas/movil-clips.png) | ![Cola](docs/capturas/movil-cola.png) | ![Rendimiento](docs/capturas/movil-rendimiento.png) |

### iPad
**Clips** con ranking 🔥 y puntuación por clip
![Clips en iPad](docs/capturas/ipad-clips.png)

**Cola** de publicación (línea de tiempo)
![Cola en iPad](docs/capturas/ipad-cola.png)

**Memes** con filtros por participante y emoción
![Memes en iPad](docs/capturas/ipad-memes.png)

**Resumen** y **Rendimiento**
| Resumen | Rendimiento |
|---|---|
| ![Resumen iPad](docs/capturas/ipad-resumen.png) | ![Rendimiento iPad](docs/capturas/ipad-rendimiento.png) |

Más: [análisis heurístico del Dashboard](docs/ANALISIS_HEURISTICO.md) (mobile first · iPad) y [arquitectura](ARQUITECTURA.md).

## Instalar (Mac)
1. `./instalar-mac.sh` (crea el entorno de Python y baja las herramientas)
2. Copia `.env.example` a `.env` y llena los datos (ver `CONECTAR_META.md`)
3. Copia `panel_config.example.json` a `panel_config.json` y cambia `claveRed`
4. `./ABRIR_PANEL.command`

Las carpetas `1_GRABACIONES` … `7_MEMES` se llenan solas. No se suben al repo: grabaciones, clips, memes, fotos de participantes, claves ni certificados.

## Para desarrollar
- Node 22.18+ (corre TypeScript directo). `npm install`, `npm run tipos`, `npm test`.
- Capturas: `node scripts/capturas.mjs` · Auditoría móvil/iPad (errores JS, botones < 44 px, texto < 12 px): `node scripts/auditar-dashboard.mjs` (con el panel encendido).
- Contexto completo del proyecto: `.claude/agents/casa-clips.md`.
