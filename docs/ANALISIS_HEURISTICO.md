# Análisis heurístico del Dashboard (mobile first · iPad)

**Método:** evaluación con las 10 heurísticas de Nielsen, más criterios táctiles (objetivos de toque ≥ 44 px, legibilidad, alcance del pulgar). Capturas con emulación real de iPhone (390×844 @3x) e iPad (820×1180 @2x) en `docs/capturas/` (se regeneran con `node scripts/capturas.mjs`).
**Severidad:** 4 = bloquea o causa errores · 3 = frena mucho · 2 = molesta · 1 = detalle.
**Qué medí y qué es opinión:** los números (tamaños, conteos) salen de medir la página; el resto es criterio experto, no pruebas con usuarios. No hay desbordamiento horizontal en ninguna pantalla (bien).

## Lo que ya funciona bien
- Oscuro, tipografía grande, tarjetas con buen contraste y esquinas redondeadas: se lee bien en un teléfono.
- No hay scroll horizontal en ningún tamaño; el menú no estorba el contenido.
- La cola es una línea de tiempo clara (hora, «en 5 min», subir/bajar, quitar).
- Los botones principales («Programar en cola») son anchos y fáciles de tocar.
- El visor de clips y el editor ya se adaptan en pantallas angostas.

## Hallazgos (de más a menos grave)

| # | Sev | Heurística | Problema | Evidencia | Mejora |
|---|---|---|---|---|---|
| 1 | 4 | Prevención y recuperación de errores | En **Cola** hay 4+ reels «Con error» sin salida: el mensaje es técnico («Request processing failed»), se repite dos veces y la miniatura sale vacía. Solo se puede quitar con ✕. | `ipad-cola.png` | Botón **Reintentar**, mensaje en español simple («Instagram rechazó el video, prueba de nuevo»), un solo mensaje, miniatura del clip y «Quitar todos los errores». |
| 2 | 3 | Visibilidad del estado del sistema | El estado del **grabador** (grabando, atascado, espacio libre) vive dentro del menú oculto. Hoy el grabador se atascó 2 horas sin que el panel avisara. | menú ☰; incidente de hoy | Barra de estado fija arriba (● Grabando · hace 12 s · 33 GB libres) y **alarma roja** si no avanza más de 15 min. |
| 3 | 3 | Eficiencia / jerarquía | En **Clips**, el primer clip queda a ~2 pantallas del inicio en teléfono: primero la caja de Publicación y luego el ranking ocupan toda la pantalla. La tarea principal (revisar y programar) queda enterrada. | `movil-clips.png` | Ranking en **una fila deslizable** (carrusel) o plegado; estado de la cola en una sola línea; los clips arrancan en la primera pantalla. |
| 4 | 3 | Consistencia / reconocimiento | **Navegación escondida tras ☰ también en iPad** (820 px), donde sobra espacio. Obliga a recordar dónde está cada sección. | `ipad-*.png` | iPad ≥ 768 px: barra lateral fija. Teléfono: **barra inferior** con 4–5 secciones (Resumen, Clips, Cola, Memes, Más); alcanza con el pulgar. |
| 5 | 3 | Objetivos táctiles (Fitts) | Medido en teléfono, pestaña Clips: **63** botones «Copiar» y **57** enlaces de descarga/SRT por debajo de 44 px; los selectos de red (`TikTok · Instagram · Facebook`, 63) parecen etiquetas pero son botones; las casillas de selección en Memes son ~25 px. Los botones `.btn.s` miden 40 px. | medición (`movil`), `ipad-memes.png` | Mínimo 44×44 px en todo lo tocable; las redes como interruptores con estado visible (✓ publicado); casillas de 44 px. |
| 6 | 3 | Ayuda y accesibilidad | La **razón de la puntuación 🔥 está en un `title`** (tooltip). En iPad y teléfono los tooltips no existen: nadie ve por qué un clip saca 52. (Es un fallo mío al implementarla.) | `ipad-clips.png` | Tocar la puntuación abre una hoja con las razones y las miniaturas candidatas; el color no debe ser lo único que informe (agregar «Alto / Medio / Bajo»). |
| 7 | 2 | Diseño minimalista | **Memes:** 13 chips de personas + 9 de emociones + «Ocultar usados» ocupan casi una pantalla antes del primer meme (1,719 imágenes). | `ipad-memes.png` | Un solo botón «Filtros» (hoja inferior) con chips seleccionados visibles; fila deslizable; buscador. |
| 8 | 2 | Consistencia | La misma acción tiene nombres distintos: «Programar en cola», «Publicar ahora», «Subir ya», «A una hora». «Franja con tarjeta» (video) vs «Franja blanca» (imagen). Cada clip repite una etiqueta «ESCUCHA LO QUE DIJO» que no aporta. | `ipad-clips.png`, `ipad-memes.png` | Un vocabulario único: **Programar** (cola) · **Publicar ya** · **Elegir hora**. Quitar la etiqueta de intro repetida o mostrarla solo en el visor. |
| 9 | 2 | Resumen sin acción | **Resumen** muestra números sin decir qué hacer: «4080 momentos sin revisar», «0.3 h grabadas (ventana)», «trozo actual 23:45». Alarma sin causa. | `movil-resumen.png` | Tarjeta principal «Qué hacer ahora» (p. ej. «3 clips con 70+ puntos sin programar») y botón; los números técnicos pasan a un detalle plegado. |
| 10 | 2 | Legibilidad | Texto de 10–11 px (chips, metas, estado) en teléfono. Menos de 12 px cansa y no cumple accesibilidad. | medición (mínimo 10 px) | Mínimo 12 px (14 px para lo que se lee a menudo); revisar contraste del gris `--muted` sobre fondo. |
| 11 | 2 | Prevención de errores | Acciones destructivas sin etiqueta ni deshacer: papelera junto a «Descargar» en Memes, ✕ en la cola. | `ipad-memes.png` | Confirmación ligera o **Deshacer** de 5 s (toast); la papelera separada y con etiqueta. |
| 12 | 2 | Flexibilidad (iPad) | En iPad horizontal el clip se abre a pantalla completa; no se aprovecha el ancho. | visor `⤢ Abrir` | Vista **lista + detalle**: lista de clips a la izquierda, visor y acciones a la derecha. |
| 13 | 4 → arreglado | Visibilidad del estado / error | **La pestaña Rendimiento nunca cargaba**: se quedaba en «Cargando…» porque faltaba la función que la dibuja (`cargarRend`). Lo encontré al hacer las capturas y ya la escribí (resumen, insights, rendimiento por tipo y top 10). Pendiente: el estado «…» de la puntuación tampoco explica nada. | `movil-rendimiento.png` | Esqueletos de carga o «Calculando…» con indicador. |
| 14 | 1 | Cola: texto | El párrafo de ayuda se corta en fragmentos con negritas sueltas («más de **10 min** ; después queda fijo 🔒 .»). | `ipad-cola.png` | Reescribir como frases cortas con un ícono. |
| 15 | 1 | App en pantalla de inicio | No hay `manifest`, ícono de iPad (`apple-touch-icon`) ni `viewport-fit=cover`. En el iPad se ve como una pestaña de Safari con barra. | revisión del `<head>` | Hacerla instalable (PWA ligera): pantalla completa, ícono propio, zonas seguras. |

## Plan propuesto

**Rápido (un día, bajo riesgo)**
1. Objetivos táctiles ≥ 44 px y texto ≥ 12 px (#5, #10).
2. Razón de la puntuación al tocar, con texto y no solo color (#6).
3. Errores de la cola en español, con **Reintentar** (#1).
4. Barra de estado del grabador + alarma de atasco (#2).
5. Vocabulario único de botones (#8) y párrafo de la cola (#14).

**Medio (2–3 días)**
6. Navegación: barra lateral en iPad y barra inferior en teléfono (#4).
7. Clips: ranking en carrusel y primer clip visible sin scroll (#3). Filtros de Memes en una hoja (#7).
8. Resumen con «Qué hacer ahora» (#9). Deshacer en acciones destructivas (#11).

**Después**
9. Vista lista + detalle en iPad horizontal (#12). PWA instalable (#15). Esqueletos de carga (#13).

## Cómo comprobar que mejoró
- Repetir `node scripts/capturas.mjs` y volver a medir objetivos táctiles (meta: 0 por debajo de 44 px).
- Tareas de prueba con el teléfono real: «programar el mejor clip de la noche» (hoy: ~6 toques y 2 pantallas de scroll; meta: ≤ 3 toques sin scroll) y «reintentar un reel con error».
- Probar con el iPad en vertical y horizontal, y con el teléfono con una mano.
