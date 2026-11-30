---
name: casa-clips-reality
description: Panel «Casa Clips» y guía para sacar clips de un reality o directo 24/7 de YouTube (hecho para «La Casa de Alofoke 3») y prepararlos para TikTok, Instagram y Facebook, sin mega edición: graba barato en trozos, busca los momentos fuertes (conversaciones, caras, peleas), encuadra 9:16 a quien habla, pone título y da el prompt de miniatura por red. Úsala cuando pidan «clips del reality», «clips de La Casa de Alofoke», «panel Casa Clips», «sacar momentos de un directo 24/7» o «abre el panel de la casa».
---

# Casa Clips — clips de un reality 24/7 (paquete completo)

Este paquete es el proyecto entero tal como quedó el 2026-11-23: el panel (`panel\`), los scripts de análisis (`scripts\`), el lanzador `ABRIR_PANEL.bat` y las guías. **Antes de hacer nada lee `CONTEXTO_REALITY.md`** (reglas del usuario, hechos del reality, plan por fases, derechos, preguntas abiertas, nombres de páginas) y `LEEME.txt` (cómo se usa el panel).

## Reglas que no se negocian
- El panel **nunca publica**: prepara los clips y el usuario los sube.
- Antes de **descargar, grabar, hacer pruebas o borrar** archivos del usuario: avisar y pedir permiso claro.
- Español corto y simple; decir cuánto tarda cada cosa y dónde queda el resultado.
- Subtítulos literales, groserías enmascaradas; sin música ni efectos.
- Derechos: el contenido es de Alofoke Media Group. Dar crédito («Fuente: La Casa de Alofoke / Alofoke Radio Show»), página de fans (no oficial), clips cortos y con aporte propio, y pedir permiso o alianza.
- Nunca pedir ni pegar claves o contraseñas en el chat.

## Qué contiene
| Carpeta / archivo | Para qué |
|---|---|
| `ABRIR_PANEL.bat` | Arranca el panel en http://localhost:4181 (puerto propio; no choca con el panel de GTA en el 4180). |
| `panel\` | `server.mjs`, `index.html`, `comun.js`, `vistas.js` (vistas Inicio, En vivo, Momentos, Clips listos, Participantes, Ajustes). `_base_gta\` es la copia del panel original de GTA que sirve de base. |
| `scripts\` | `analizar-trozo.mjs`, `mapa-interes.mjs`, `senales-audio.py`, `transcribe*.py`, `caras.py`, `clip-capturas.py`, `hacer-clip.mjs`, `publicar.mjs`, `calidad.mjs`, `captions.mjs`, `common.mjs`. |
| `1_GRABACIONES` … `6_PARTICIPANTES` | Carpetas de trabajo (vacías en este paquete). |
| `CONTEXTO_REALITY.md` | El plan completo y los hechos del reality. |

## Cómo instalarlo en otro PC
1. Descomprime la carpeta donde quieras trabajar (por ejemplo `D:\CASA CLIPS`). Si quieres que Claude conozca esta guía, copia también `SKILL.md` + `CONTEXTO_REALITY.md` a `C:\Users\<usuario>\.claude\skills\casa-clips-reality\`.
2. Requisitos que **no** vienen en el zip (pesan ≈1 GB): Node.js 20 o más nuevo, `ffmpeg` en el PATH, y una carpeta de herramientas con un Python (venv) que tenga `faster-whisper` (modelo small), `onnxruntime`, `numpy`, `scipy`, `Pillow` y `yt-dlp`, más el modelo CLIP en ONNX. En el PC original esa carpeta es `D:\CLIPS OBS LAPTOP\gta 6\herramientas`.
3. Abre `ABRIR_PANEL.bat` con el Bloc de notas y cambia la línea `set "GTA_TOOLS=..."` para que apunte a tu carpeta de herramientas.
4. Doble clic en `ABRIR_PANEL.bat`. Si no abre, la ventana minimizada «Servidor del panel Casa Clips» muestra el error.

## Fases del plan (resumen; detalle en CONTEXTO_REALITY.md)
0. Ver el directo y grabar **30 min de prueba** (con permiso) → transcribir, sacar candidatos, 3–5 clips de prueba.
1. Grabador 24/7 en trozos, con borrado automático y vigilancia del disco.
2. Panel completo y lanzador.
3. Tarea cada hora que analiza lo nuevo y llena «Momentos».
4. Participantes y reconocimiento facial (fotos de los 16 + modelo pequeño de caras).
5. Mejoras: huellas de voz, mejor detección de peleas, resumen diario.

## Lo que este paquete NO trae
Grabaciones, fotos de participantes, el venv/modelos (Whisper, CLIP, caras), ni nada de lo que se construya después del 2026-11-23.
