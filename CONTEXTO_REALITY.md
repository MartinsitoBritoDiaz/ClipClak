# CONTEXTO — Panel de clips para «La Casa de Alofoke 3»

> Documento de traspaso para el **chat nuevo**. Escrito el 2026-11-23 desde el chat del proyecto GTA 6.
>
> **CARPETA DEL PROYECTO NUEVO (la eligió el usuario; aquí se instala y se trabaja todo): `D:\CLIPS OBS LAPTOP\CASA ALOFOKE 3 CLIPS`.** Este archivo vive ahí. Donde más abajo se dice `GTA_DIR`, se refiere a esa carpeta.
> Lo viejo (`D:\CLIPS OBS LAPTOP\gta 6` y las skills en `C:\Users\NelMK\.claude\skills`) **solo se lee y se copia; no se modifica** (el panel de GTA sigue en uso).
> **Herramientas pesadas ya instaladas** (venv con Whisper small 464 MB, CLIP 149 MB, yt-dlp, onnxruntime…) están en `D:\CLIPS OBS LAPTOP\gta 6\herramientas`. Para no duplicar ≈1 GB ni gastar el disco (D: ≈ 69 GB libres), lo recomendado es **reutilizarlas** (enlace/junction `herramientas` o una variable que apunte allí; si usas junction, **nunca borres dentro de ella**). Lo NUEVO (modelo de caras, grabaciones, panel, datos) sí se instala/guarda en la carpeta nueva. Pregunta al usuario antes de duplicar nada pesado.
> El chat nuevo no recuerda nada: lee esto primero, después las secciones del SKILL.md que se nombran abajo.
> Empieza por la **Fase 0** (sección 7). No construyas nada grande antes de ver el directo real.

---

## 1. Quién es el usuario y cómo trabaja (reglas que NO se negocian)

- Creador de contenido dominicano (TikTok / YouTube / Instagram / Facebook). **No es técnico.** Habla español dominicano.
- Responde **corto y simple, en español**. Siempre dile cuánto tarda algo, **avisa cuándo termina y dónde queda el resultado**.
- **Avisa y pregunta ANTES de hacer pruebas, de descargar algo y de borrar archivos suyos.** Tus propios archivos de prueba los puedes borrar con la ruta exacta (`-LiteralPath`).
- **Nunca publiques nada.** Tú preparas; él sube.
- Subtítulos **literales** (lo que se dice, tal cual); las groserías se enmascaran; en guiones/títulos nada de groserías.
- **Nunca pidas ni pegues claves o contraseñas en el chat.**
- Su PC: laptop lenta, **sin NVIDIA**. i5-1235U (10 núcleos), 11,7 GB de RAM. Disco libre el 2026-11-23: **D: ≈ 69 GB, C: ≈ 43 GB**. Todo debe correr en CPU.
- Él edita a mano en DaVinci Resolve cuando quiere; aquí pidió lo contrario: **edición mínima** (cortar, encuadrar, título). Nada de mega edición, nada de música ni efectos.
- Tiene OBS instalado en esa laptop («por si acaso»). Dio permiso para **instalar skills/herramientas** que ayuden a ver el video y para **investigar en internet**. Las **descargas** siguen pidiendo su sí explícito cada vez (di archivo, origen y tamaño).

## 2. Lo que pidió (con sus palabras, resumido)

Un panel **con la misma interfaz que el de GTA**, pero «ya no de directos ni de juegos»: para sacar clips de un reality que pasa **24/7 en YouTube** y subirlos a **TikTok, Instagram y Facebook**.

- Quiere los **momentos más fuertes**: caras, desafíos, cuando alguien dice algo importante, **peleas o riñas**.
- **Encuadrar a la persona que habla** (vertical 9:16); si hay pelea, encuadrarla y limpiar lo importante.
- **Enfocarse en las conversaciones** y en lo que pasa en el directo.
- Edición **más sencilla todavía** que la de GTA: coger el momento, **ponerle título**, y que **dé un prompt para crear la miniatura de cada video, para cada red social**.
- Idea suya: grabar **30 minutos**, guardarlos en la laptop, transcribirlos y mirarlos con los programas ya instalados. «Tú me dices qué se puede hacer y qué margen de mejora hay.»
- Pregunta extra: **qué nombre ponerle a las páginas** (ver sección 10).

## 3. Hechos del reality (verificados el 2026-11-23)

Del propio link que dio el usuario (leído con yt-dlp, sin descargar nada):

| Dato | Valor |
|---|---|
| Link | https://www.youtube.com/watch?v=Dxi1CRQMQZo |
| Título | «LA CASA DE ALOFOKE 3 (GRAN PREMIER DIA 1)» |
| Canal | Alofokeradioshow — 9,1 millones de suscriptores |
| Estado | `is_upcoming` (programado, aún sin vídeo ni formatos) |
| Inicio programado | **2026-11-23 21:00 (hora RD, −04:00)** — el usuario dijo «6 de la tarde»; el link dice **9 pm**. Confirmar en cuanto empiece. |
| Descripción | «Tercera temporada del primer reality show exclusivo para YouTube producido por Alofoke Media Group. **16 participantes de más de 6 países en streaming 24/7 por más de 40 días**.» Hashtags oficiales: #alofoke #santiagomatias #lacasadealofoke |
| Redes del show | Instagram @alofokeradiofm; también Facebook del canal |

De la prensa (a confirmar cuando empiece, **no** son del link):
- El Nuevo Día: el proyecto digital se extiende hasta principios de enero de 2027.
- Temporada 2 (septiembre 2025): 31 días seguidos, 748 horas, más de 328 millones de vistas, 10 participantes. Votación con Super Chats. (El Nuevo Diario, 12-sep-2025)
- Temporada 2 casi pierde la transmisión por un apagón («a menos de cinco minutos») → **los directos pueden cortarse o reiniciarse**. (El Caribe)
- No se leyó ninguna nota sobre **cortes por reinicio del link**, número de cámaras ni política de clips.

**Lo que NO se sabe todavía (se descubre viendo el directo):** si es una sola cámara con cambios, varias cámaras en cuadrícula, o un canal fijo; si el chat/Super Chats están abiertos; si el directo permite **retroceder (DVR)** y cuánto; si cada reinicio deja un VOD; si hay logos/rótulos fijos.

## 4. Lo que ya existe y se reutiliza (carpeta del proyecto GTA)

Todo vive en `C:\Users\NelMK\.claude\skills\editar-gameplay\` (documentación maestra: `SKILL.md`; secciones útiles: «★ Directos de YouTube → clips seguidos (stream.mjs)», «★ Panel visual MK Clips», «★ Estilo Corto», «★ Para publicar», «★ Reconocimiento de imágenes (CLIP)», «Subtítulos y transcripción», «★ Virales (beyondgtaclips)», «★ Kit de Viegas Estudio»).

**Panel** (servidor Node sin dependencias + un solo `index.html`, http://127.0.0.1:4180, se abre con `ABRIR_PANEL.bat`):
- `scripts\panel\server.mjs` (≈79 KB) y `scripts\panel\index.html` (≈184 KB, vistas `VISTAS/ICON/pintar`).
- **Truco para arrancar rápido:** el servidor lee `PANEL_PORT` (o `--port`) y `common.mjs` lee `GTA_DIR`. Copia `scripts\` a una carpeta nueva y arráncalo con `GTA_DIR=<carpeta nueva>` y `PANEL_PORT=4181`. **No toques el panel de GTA**: sigue funcionando para sus videos de GTA.
- Piezas del panel que sirven tal cual: tareas en segundo plano `lanzar()` (acepta `opts.env`), **centro de actividad** (tarjetas `actAdd/actFin`, `iniciarTarea/seguir`) y el **aviso en la esquina** en tareas lentas, servidor de archivos `/f?p=` (solo dentro de la carpeta del proyecto), `guardarSubida`, `panel_config.json` (`nombre`, `tema`, `cuenta`), hoja «Para publicar» (`publicarDe()`).

**Análisis (CPU):**
| Archivo | Para qué sirve (por su cabecera) |
|---|---|
| `analizar-directo.mjs` | De un link de directo de YouTube al **tablero de momentos**, con un comando y estado en vivo. |
| `mapa-interes.mjs` | «Ver y oír» el directo entero: mezcla **4 señales por ventana de 20 s** y saca los tramos que más valen la pena mirar de cerca. |
| `transcribe-ventanas.py` | Transcribe **solo los tramos candidatos** (no todo). |
| `transcribir-segmentos.py` / `transcribir-youtube.mjs` | Whisper small en CPU del audio de un video de YouTube, frases con su tiempo. |
| `clip-capturas.py` | **CLIP** en CPU: reconoce qué muestra cada captura (124 capturas ≈ 15 s). |
| `stream.mjs` | De un directo (VOD) a clips verticales listos para publicar. |
| `clipea.mjs`, `partes.mjs` | Momento pedido por frase clave; clip con varias escenas. |
| `calidad.mjs` | Control de calidad del clip final. |
| `captions.mjs`, `zoom.mjs` | Subtítulos y zooms (los usa el render; ya hay estilo «Corto» de palabra a palabra). |
| `estilo-short.mjs` / `estilo-comun.mjs` | Estilo «Corto»: franja de juego sobre fondo borroso, subtítulos palabra por palabra. Para el reality sirve la idea de **franja nítida sobre fondo borroso** y el subtítulo grande. |
| `render.mjs`, `export-resolve.mjs` | Render a MP4 y paquete para DaVinci (XML + SRT). |
| `radar-youtube.mjs`, tarea programada `radar-ideas-gta6` | Ejemplo de tarea que corre **cada hora** y llena el panel. |

**Herramientas instaladas** (carpeta `D:\CLIPS OBS LAPTOP\gta 6\herramientas\`): `ffmpeg` (en el PATH), Node 24, Python 3.12 en `herramientas\venv` con **faster-whisper small** (modelo en `modelos`), numpy, scipy, Pillow, **onnxruntime**, tokenizers, **yt-dlp 2026.10.26** (está en el venv: `herramientas\venv\Scripts\yt-dlp.exe`, **no** en el PATH), `av`, huggingface_hub; **CLIP** int8 en `modelos\clip`. Además la skill `beyondgtaclips` (venv propio en `~\.beyondgtaclips`, con **OpenCV y el detector de caras YuNet** `face_yunet.onnx`, Whisper tiny/base) y `clips-de-directos` (ideas: 4 señales de momentos, detectar cámara/cara, cortar silencios, rúbrica de viralidad 25/20/20/15/10/10, fórmulas de gancho, derechos).

**Velocidades medidas en ESTE PC:** Whisper small ≈ **0,15–0,18× tiempo real** (8 min de audio → ≈ 90 s); CLIP: 124 capturas ≈ 15 s. Eso significa que **transcribir 24 h de directo con Whisper small ≈ 3,6–4,3 h de CPU**: se puede, pero **no se debe transcribir todo**: filtra barato y transcribe solo lo que parece un momento (o usa Whisper tiny/base como primer filtro).

**NO usar para esto** (no aplican): `gta6-curiosidades` y `videos-explicativos-claude` (usan ElevenLabs y son para otro tipo de video); el flujo de avatar/voz/ideas del panel de GTA.

## 5. Plan técnico (lo que se recomienda — **medir todo en la Fase 0**)

### 5.1 Captura del directo 24/7
- **Opción principal: yt-dlp** (no recodifica, casi no gasta CPU). Con `--live-from-start` se puede bajar desde el inicio del directo (marcado como experimental por yt-dlp); hay alternativas (`ytarchive`, `yt-dvr`) si fallara. **Se necesita un «envoltorio» que reinicie la captura** cuando el directo se corte o el link cambie de sesión, y que guarde en **trozos** (por ejemplo de 30 min) con marca de hora. No existe receta lista para trozos fijos: se hace con ejecuciones acotadas por tiempo o cortando con ffmpeg `-f segment`.
- **Cuentas de espacio (estimaciones, medir de verdad):** 1080p ≈ 5 Mbps ≈ **2,2 GB/hora ≈ 54 GB/día** → **no cabe** en 69 GB. 360p ≈ 0,3 GB/hora ≈ 7 GB/día. Solo audio ≈ 0,06 GB/hora ≈ 1,4 GB/día.
  → **Grabar barato siempre** (audio + 360p, o incluso 240p, ventana móvil de 48–72 h que se borra sola sin tocar lo marcado) y **bajar la calidad alta solo del momento elegido** con `--download-sections "*HH:MM:SS-HH:MM:SS"`. **Por probar:** que `--download-sections` funcione sobre un directo en curso o sobre el VOD que deja YouTube; si no, plan B: grabar 1080p solo en tramos candidatos o usar OBS.
- **OBS** (instalado) queda como plan B: grabar la ventana del navegador consume CPU y no es mejor que yt-dlp, pero sirve si yt-dlp no puede con el directo.
- **Límite honesto:** el chat de Claude **no «mira» en continuo**. Lo que se puede hacer es: la captura corre sola en la laptop; **cada cierto tiempo (por ejemplo cada hora) una tarea programada analiza lo nuevo** y deja candidatos en el panel; Claude revisa solo los candidatos (capturas, no todo el video). Hay **retraso de minutos u horas**, no «en vivo». Además esa tarea solo corre con la app abierta y gasta uso: filtrar barato antes de que Claude mire.
- Guardas de seguridad que debe tener el grabador: **vigilar el disco** (pausar si queda < 15 GB), **no dormir la laptop** (`request_keep_awake` / plan de energía), un archivo `estado.json` que el panel lee (último trozo, errores, espacio), y reinicio automático.

### 5.2 Entender el contenido (filtro barato → vista de Claude)
1. **Señales baratas por ventana de 20 s** (ya existe `mapa-interes.mjs`): subida de volumen/voz, varias voces a la vez, risas/gritos, silencio vs. conversación, movimiento en la imagen; añadir **pico del chat / Super Chats** si el chat se puede bajar (el kit de Viegas usa el chat como señal).
2. **Whisper solo en candidatos** (`transcribe-ventanas.py`) y palabras clave (nombres de los participantes, «te voy a…», «mentira», «traición», «nominado», «eliminado», insultos fuertes, etc.).
3. **Caras:** YuNet (ya instalado) detecta caras. Para saber **quién es quién** hace falta un modelo de reconocimiento facial pequeño (p. ej. SFace/ArcFace en ONNX) y **fotos de referencia de los 16 participantes** → **pedir permiso para descargar el modelo**. CLIP **no** sirve para identificar personas; sí para «qué escena es» (pelea, mesa, piscina, cocina…).
4. **Quién está hablando:** empezar simple — de las caras visibles, la que tiene **movimiento de boca mientras hay voz** (y la más grande/centrada). Mejora posterior: huellas de voz por persona.
5. **Peleas/riñas:** mezcla de voces altas superpuestas + movimiento brusco + palabras fuertes + ventana de chat disparada. Mostrar siempre al usuario el candidato; **él decide**.
6. **Claude mira solo los candidatos**: 4–6 capturas por candidato + transcripción corta → puntúa (rúbrica de viralidad del kit), decide el recorte de inicio/fin, escribe el título y los textos.

### 5.3 Encuadre vertical 9:16 (sencillo)
- Si el directo es una cámara: recorte 9:16 **centrado en la cara que habla**, con movimiento suave (no saltar de golpe). Si hay dos personas discutiendo, recorte más ancho o **dos caras apiladas** (arriba/abajo).
- Si es una cuadrícula de cámaras: detectar el recuadro de la cámara activa y recortarlo; fondo **borroso** del mismo clip para rellenar (como el estilo «Corto»).
- Subtítulos literales y grandes (palabra por palabra), **sin música ni efectos**. Volumen a −14 LUFS (el medidor de dos pasadas ya está hecho en `armar-video.mjs`, paso 5).
- Quitar **silencios largos y relleno**; limitar el clip a 20–60 s salvo que el momento pida más.

### 5.4 Panel (vistas propuestas; mismo look que MK Clips)
1. **En vivo / Grabación:** estado del grabador, último trozo, espacio libre, alertas, botón pausar/reanudar.
2. **Momentos:** lista ordenada por puntuación, con vista previa, quién sale, por qué es bueno; botones **Aprobar / Descartar / Ajustar tiempos**.
3. **Participantes:** foto, nombre, cuántos clips tiene; sirve para el reconocimiento.
4. **Clips listos:** el MP4 9:16 + **hoja «Para publicar» por red** (ver 5.5).
5. **Ajustes:** nombre de la página, carpeta, grabación (calidad, ventana de borrado), cuentas.
- Reutilizar la tarjeta de actividad y el **aviso en la esquina** («buscando momentos…», «grabando… 3 h 20 min»).

### 5.5 Qué entrega cada clip
- **Título/gancho** (corto, dominicano, sin groserías; que no engañe: lo que dice el título tiene que pasar en el clip).
- **Texto de la publicación + hashtags por red** (base: #lacasadealofoke #lacasadealofoke3 #alofoke #realityshow #republicadominicana).
- **Prompt de miniatura por red:** TikTok (portada 9:16), Instagram Reels (9:16; recordar que el cuadro de portada del perfil se recorta), Facebook (Reels 9:16 y publicación 16:9/4:5). Cada prompt debe describir: encuadre, **texto grande de 2–4 palabras**, colores vivos, flecha/círculo, expresión del momento.
  - **Importante:** la miniatura **debe partir de un cuadro REAL del clip** (el panel ya saca la «portada» de un cuadro). No pedir a la IA que dibuje o genere el rostro de un participante real; el prompt es para el **fondo, el texto, los marcos y los adornos**.
- Marca de tiempo exacta del directo y trozo de origen (para poder volver a bajarlo en calidad alta).

## 6. Derechos y ética (decirlo claro al usuario)

- El contenido es de **Alofoke Media Group / Alofoke Radio Show**. En las búsquedas **no se encontró una política oficial de clips** ni cuentas oficiales de clips. Subir clips sin permiso puede traer **reclamos de derechos, bajada de videos o strikes** en YouTube/TikTok/Instagram/Facebook.
- Recomendado: **pedir permiso o alianza** (Instagram @alofokeradiofm / correo del canal), **dar crédito siempre** («Fuente: La Casa de Alofoke / Alofoke Radio Show»), clips **cortos y con aporte propio** (título, contexto, resumen), y **no usar logos oficiales como si fueran de la página**.
- **No imitar** la cuenta oficial (nombre, foto, bio). Dejar claro que es página de **clips/fans**.
- Respetar a los participantes: nada de momentos íntimos, de salud, de menores, desnudez o dañinos; no editar para cambiar el sentido; evitar acusaciones falsas.
- El usuario es quien decide y quien publica. Si dice «con permiso» o «tengo acuerdo», anótalo en el panel.

## 7. Fases sugeridas

**Fase 0 — Esta misma noche, cuando empiece el directo (≈ 20–30 min):** *(pedir sí explícito para descargar)*
1. Abrir el link y confirmar que ya está en vivo: `yt-dlp -J` → `live_status`, lista de **formatos** (qué calidades hay, si hay solo audio), si hay **DVR**, y si el chat existe. **Mirar** el video con las capturas de YouTube (storyboards, ver sección «Reconocimiento de imágenes») para entender cómo se ve el directo.
2. **Grabar 30 minutos** a baja calidad + audio → medir **tamaño real** por hora, uso de CPU y si el directo se corta.
3. Transcribir esos 30 min (≈ 5 min de CPU), sacar candidatos con `mapa-interes.mjs`, detectar caras, y hacer **3–5 clips de prueba** en 9:16 con título y prompt de miniatura para enseñarle al usuario. **Esto responde «qué se puede hacer» con datos reales.**

**Fase 1 — Grabador 24/7 con envoltorio, trozos, borrado automático y `estado.json`.** Prueba de 2–3 h.
**Fase 2 — Copia del panel** en una carpeta nueva (`GTA_DIR`, `PANEL_PORT=4181`), vistas de la sección 5.4, lanzador `.bat` para el usuario.
**Fase 3 — Tarea cada hora** que analiza lo nuevo y llena «Momentos» (modelo: la tarea `radar-ideas-gta6`).
**Fase 4 — Participantes y reconocimiento facial** (con fotos y permiso para descargar el modelo) + encuadre automático de quien habla.
**Fase 5 — Mejoras:** huellas de voz, peleas con mejor puntería, resumen diario («lo más fuerte del día»), cola de publicación por red (solo para que él suba).

## 8. Lecciones aprendidas del proyecto GTA (para no repetirlas)

- **Windows bloquea archivos abiertos**: el servidor dejaba un stream abierto y no se podía borrar un video. Arreglo: al servir archivos, `res.on('close', () => rs.destroy())`. Cuando algo no se pueda borrar/mover, el panel **debe decir que falló**, no fingir que lo hizo.
- **Subtítulos de YouTube (yt-dlp): pedir UN solo idioma.** Pedir varios da **HTTP 429**; las pistas `-orig` pueden ser de otro idioma. Siempre tener el **plan B de Whisper** (con VAD) y que el error de subtítulos **no sea fatal**.
- **PowerShell se come las comillas** al pasar JSON a Python: aceptar `a|b` como alternativa.
- Si usas la herramienta Edit después de empalmar texto con PowerShell, **vuelve a leer el archivo** antes de editar (error «modified since read»).
- **No mezclar nombres de campos** que ya existen (hubo choque `cta`/`cierre`).
- Sitios con lista de hosts permitidos para bajar imágenes: añadir el host real (p. ej. `thumb.wikimedia.org`).
- Mostrar siempre **estado vivo** de tareas largas (tarjetas de actividad + aviso en la esquina); el usuario se desespera si no ve nada.
- Probar con el navegador integrado (panel estrecho): usar clics por referencia o JS; no fiarse de las coordenadas.

## 9. Preguntas abiertas para el usuario (hacerlas en el chat nuevo, juntas y cortas)

1. ¿Cuántos clips al día y de cuánto (20 s, 45 s, 1 min)?
2. ¿Dónde guardamos (D: tiene ≈ 69 GB; ¿prefieres un disco externo?) y ¿puede la laptop quedar **prendida 24/7** (enchufada, sin dormir)?
3. Nombres de los **16 participantes** + **foto de referencia** de cada uno (para reconocer caras).
4. ¿En qué redes y con qué cuentas (nombre de la página, ver sección 10)? ¿Una página sola o una por red?
5. ¿Tiene **permiso o alianza** con Alofoke? ¿Quiere que se prepare un mensaje para pedirlo?
6. ¿Hora real de inicio: **9 pm** (según el link) o 6 pm? ¿Y el directo ya está en vivo?
7. ¿Quiere que el panel marque también momentos «graciosos», o solo peleas/conversaciones importantes?

## 10. Nombres para las páginas (propuesta; **no se pudo verificar si están libres**: buscar cada uno en TikTok, Instagram, Facebook y YouTube)

Reglas: que se **encuentre** («casa» y «clips/momentos»), que se vea que es página de **clips/fans** (no oficial), tono dominicano, y que **sirva también para la próxima temporada** (sin el «3»). Evitar la palabra «oficial» y evitar copiar el nombre exacto del show en el usuario.

- **Recomendado:** **La Casa Sin Filtro** — corto, dominicano, vale para peleas y chismes. Usuario sugerido: `@lacasasinfiltro.rd` (si está tomado: `@casasinfiltro_rd`).
- **Para peleas y tensión:** **Se Armó en la Casa** / **La Casa Se Prendió**.
- **Para que lo encuentren buscando:** **Casa Alofoke Clips** / **Momentos de la Casa** / **La Casa al Minuto**.
- **Para chisme y conversaciones:** **El Chisme de la Casa** / **Qué Pasó en la Casa** / **Lo Que No Viste de la Casa**.
- **Marca que sobrevive a la temporada:** **Reality al Rojo RD** / **Lo Mejor del Reality RD**.
- En la **bio**: «Clips y resúmenes de La Casa de Alofoke 3 · Página de fans, no oficial · Fuente: Alofoke Radio Show».
- Mismo nombre y misma foto en las 4 redes. Para que no se confunda con el show: foto propia (no el logo oficial).
