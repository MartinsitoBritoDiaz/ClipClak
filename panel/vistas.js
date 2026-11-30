'use strict';
/* vistas.js — pantallas del panel «Casa Clips»: Inicio · En vivo/Grabación · Momentos · Clips listos · Participantes · Ajustes */
var D = { res: null, graba: null, momentos: null, clips: null, gente: null, filtro: 'nuevos', tabRed: {}, abierto: {} };

function pintar() {
  var v = $('#view'), f = { inicio: vInicio, grabacion: vGrabacion, momentos: vMomentos, clips: vClips, gente: vGente, ajustes: vAjustes }[S.vista];
  (f || vInicio)(v);
}
function pill(txt, cls) { return '<span class="pill ' + (cls || '') + '">' + esc(txt) + '</span>'; }
function cuentaAtras(iso) {
  var ms = Date.parse(iso) - Date.now();
  if (isNaN(ms)) return '';
  if (ms <= 0) return 'ya debería estar empezando';
  var m = Math.round(ms / 60000), h = Math.floor(m / 60);
  return 'faltan ' + (h ? h + ' h ' : '') + (m % 60) + ' min';
}
function horaRD(iso) {
  var d = new Date(iso); if (isNaN(d)) return '';
  return d.toLocaleString('es-DO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true });
}
function haceCuanto(ms) {
  if (!ms) return 'nunca';
  var s = Math.round((Date.now() - ms) / 1000);
  return s < 90 ? 'hace ' + s + ' s' : s < 5400 ? 'hace ' + Math.round(s / 60) + ' min' : 'hace ' + Math.round(s / 3600) + ' h';
}
var ETQ_ESTADO = { sin_grabar: ['Sin grabar', ''], grabando: ['Grabando', 'on'], pausado: ['Pausado', 'warn'], esperando_directo: ['Esperando que empiece el directo', 'warn'], 'sin_señal': ['Sin señal del grabador', 'warn'], error: ['Error al grabar', 'warn'], parado: ['Grabador parado', ''], arrancando: ['Arrancando el grabador…', 'warn'] };

/* ============ INICIO ============ */
function vInicio(v) {
  v.innerHTML = '<div class="card vidrio"><h3>Cargando…</h3></div>';
  api('/api/resumen').then(function (r) {
    D.res = r; if (S.vista !== 'inicio') return;
    var g = r.grabacion, e = ETQ_ESTADO[g.estado] || ETQ_ESTADO.sin_grabar, dir = S.cfg.directo || g.directo || {};
    var antes = Date.parse(dir.inicio) > Date.now();
    var sig, accion = ['Ver la grabación', 'grabacion'];
    if (g.estado === 'grabando') { sig = 'La laptop está grabando el directo. Cuando haya trozos nuevos, busco los momentos fuertes y te aviso.'; }
    else if (antes) { sig = 'El directo empieza ' + horaRD(dir.inicio) + ' (' + cuentaAtras(dir.inicio) + '). En cuanto esté en vivo reviso cómo se ve y te pido permiso para grabar 30 minutos de prueba.'; }
    else if (r.momentos.nuevos) { sig = 'Hay ' + r.momentos.nuevos + ' momentos nuevos esperando que los revises.'; accion = ['Ver los momentos', 'momentos']; }
    else { sig = 'Todavía no hay grabación. Cuando me des permiso, empiezo con 30 minutos de prueba para ver qué se puede hacer.'; }
    var foto = g.ultimoTrozo ? 'background-image:url(/api/cuadro?trozo=' + encodeURIComponent(g.ultimoTrozo) + '&t=60&w=1280)' : '';
    var hero = '<section class="hero" style="' + foto + '"><div class="row"><span class="pill blanca"><span class="semaforo ' + (g.estado === 'grabando' ? 'on' : e[1]) + '"></span>' + esc(e[0]) + '</span>' + (g.horas ? pill(g.horas + ' h grabadas') : '') + (antes ? pill(cuentaAtras(dir.inicio), 'neon') : '') + '</div>' +
      '<h1>' + esc(dir.titulo || 'La Casa de Alofoke 3') + '</h1><p>' + esc(sig) + '</p><div class="row"><button class="btn p" data-ir="' + accion[1] + '">' + esc(accion[0]) + '</button>' + (dir.link ? '<a class="btn" href="' + esc(dir.link) + '" target="_blank" rel="noopener">Abrir el directo en YouTube ↗</a>' : '') + '</div></section>';
    var kpis = '<div class="kpis">' +
      '<div class="kpi vidrio"><b>' + (g.libreGB != null ? g.libreGB + ' GB' : '—') + '</b><span>espacio libre en el disco</span></div>' +
      '<div class="kpi vidrio"><b>' + g.trozos + '</b><span>trozos grabados (' + (Math.round(g.mbTotal / 102.4) / 10) + ' GB)</span></div>' +
      '<div class="kpi vidrio"><b>' + r.momentos.nuevos + '</b><span>momentos por revisar</span></div>' +
      '<div class="kpi vidrio"><b>' + r.clips + '</b><span>clips listos</span></div></div>';
    var alertas = g.alertas.length ? '<div class="nota" style="margin-bottom:14px">' + g.alertas.map(esc).join('<br>') + '</div>' : '';
    var permiso = S.cfg.permiso === 'si' ? '' : '<div class="card vidrio" style="margin-top:14px"><h3>⚖️ Antes de publicar</h3><p class="muted" style="margin:0">El directo es de <b>Alofoke Media Group</b>. No encontré una política oficial de clips. Subir sin permiso puede traer reclamos o strikes. Lo mejor es pedir permiso o alianza, dar crédito siempre y dejar claro que es página de fans. <a href="#" data-ir="ajustes">Anotar si ya tienes permiso</a></p></div>';
    v.innerHTML = '<div class="inicio"><div>' + alertas + hero + kpis + '<h2>Últimos clips listos</h2><div class="carrusel" id="carr"><div class="muted">Cargando…</div></div></div><div>' +
      '<aside class="card vidrio"><h3>Qué sigue</h3><ol class="muted" style="margin:6px 0 0;padding-left:18px"><li>' + (g.trozos ? '✓ ' : '') + 'Grabar el directo (barato: baja calidad)</li><li>' + (r.momentos.total ? '✓ ' : '') + 'Buscar momentos fuertes</li><li>' + (r.gente ? '✓ ' : '') + 'Cargar los participantes y sus fotos</li><li>' + (r.clips ? '✓ ' : '') + 'Armar clips con título y miniatura</li></ol></aside>' + permiso +
      '<div class="card vidrio" style="margin-top:14px"><h3>Claude como asistente</h3><p class="muted" style="margin:0">Pídele en el chat: «mira los momentos nuevos y dime cuáles valen» o «mejora el título y la miniatura de este clip».</p></div></div></div>';
    api('/api/clips').then(function (cl) {
      if (S.vista !== 'inicio' || !$('#carr')) return;
      $('#carr').innerHTML = cl.length ? cl.slice(0, 8).map(function (c) {
        return '<div class="cclip" data-ir="clips">' + (c.archivo ? '<video muted preload="metadata" src="' + file(c.archivo) + '#t=0.8"></video>' : '') + '<div class="play"><svg viewBox="0 0 24 24"><path d="M7 4v16l13-8z"/></svg></div><div class="pie"><b>' + esc(c.titulo) + '</b><span class="muted" style="font-size:.78rem">' + Math.round(c.duracion || 0) + ' s</span></div></div>';
      }).join('') : '<div class="card vidrio muted" style="flex:1">Todavía no hay clips. Cuando apruebes un momento, aquí aparece el clip armado.</div>';
    });
  }).catch(falloCarga);
}

/* ============ EN VIVO / GRABACIÓN ============ */
function vGrabacion(v) {
  api('/api/grabacion').then(function (g) {
    D.graba = g; if (S.vista !== 'grabacion') return;
    var e = ETQ_ESTADO[g.estado] || ETQ_ESTADO.sin_grabar, dir = S.cfg.directo || g.directo || {}, antes = Date.parse(dir.inicio) > Date.now();
    var gb = Math.round(g.mbTotal / 102.4) / 10;
    var ultimos = g.ultimos && g.ultimos.length ? g.ultimos.map(function (t) {
      return '<div class="barra vidrio"><div class="t"><b>' + esc(t.archivo) + '</b><span class="muted" style="font-size:.78rem">' + t.mb + ' MB' + (t.segundos ? ' · ' + dur(t.segundos) : '') + '</span></div>' + (t.analizado ? pill('revisado', 'ok') : pill('por revisar')) + '<button class="btn s' + (t.analizado ? '' : ' p') + '" data-analizar="' + esc(t.archivo) + '">' + (t.analizado ? 'Buscar de nuevo' : 'Buscar momentos') + '</button><button class="btn s" data-copia="' + esc(t.ruta) + '">Copiar ruta</button></div>';
    }).join('') : '<div class="card vidrio muted">Todavía no hay trozos grabados.</div>';
    v.innerHTML = '<h1>En vivo / Grabación</h1><p class="sub">Aquí ves si la laptop está grabando el directo, cuánto espacio queda y los últimos trozos. El grabador baja el directo en calidad baja (barato) y, al cerrar cada trozo, busca los momentos solo. Los clips se bajan después en 1080p.</p>' +
      (g.alertas.length ? '<div class="nota" style="margin-bottom:14px">' + g.alertas.map(esc).join('<br>') + '</div>' : '') +
      '<div class="card vidrio"><div class="row" style="justify-content:space-between"><h3 style="margin:0"><span class="semaforo ' + (g.estado === 'grabando' ? 'on' : e[1]) + '"></span>' + esc(e[0]) + '</h3><span class="muted">Última señal: ' + esc(haceCuanto(g.actualizado)) + '</span></div>' +
      '<div class="kpis"><div class="kpi vidrio"><b>' + (g.libreGB != null ? g.libreGB + ' GB' : '—') + '</b><span>espacio libre</span></div><div class="kpi vidrio"><b>' + g.trozos + '</b><span>trozos</span></div><div class="kpi vidrio"><b>' + (g.horas || 0) + ' h</b><span>grabadas</span></div><div class="kpi vidrio"><b>' + gb + ' GB</b><span>ocupa lo grabado</span></div></div>' +
      '<p class="muted" style="margin:0">' + (g.trozoActual ? 'Trozo actual: <b>' + esc(g.trozoActual) + '</b> · ' : '') + (g.calidad ? 'calidad: ' + esc(g.calidad) + ' · ' : '') + (g.hq ? 'clips en: <b>' + esc(g.hq) + '</b> · ' : '') + 'guardo en <code>1_GRABACIONES/trozos</code></p>' +
      '<div class="row" style="margin-top:12px"><button class="btn p" data-grabador="iniciar"' + (g.estado === 'grabando' ? ' disabled' : '') + '>Empezar a grabar</button><button class="btn" data-grabador="parar"' + (g.estado === 'grabando' || g.estado === 'esperando_directo' ? '' : ' disabled') + '>Parar</button><button class="btn s" data-abrir-ruta="' + esc(S.cfg.carpeta ? S.cfg.carpeta + '/1_GRABACIONES' : '') + '">Abrir la carpeta de grabaciones</button></div></div>' +
      '<div class="card vidrio" style="margin-top:14px"><h3>El directo</h3><p class="muted" style="margin:0 0 8px">' + esc(dir.titulo || '') + '<br>' + (dir.inicio ? 'Empieza: <b>' + esc(horaRD(dir.inicio)) + '</b>' + (antes ? ' · ' + esc(cuentaAtras(dir.inicio)) : '') : '') + '</p>' + (dir.link ? '<a class="btn s" href="' + esc(dir.link) + '" target="_blank" rel="noopener">Abrir en YouTube ↗</a>' : '') + '</div>' +
      '<h2>Últimos trozos</h2>' + ultimos;
  }).catch(falloCarga);
}

document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-analizar]'); if (!b) return;
  permisoAvisos();
  api('/api/analizar', { trozo: b.dataset.analizar }).then(function (r) {
    if (r.error) return toast(r.error);
    toast('Buscando momentos: sigue el avance abajo a la derecha. Te aviso al terminar.');
    iniciarTarea(r.job).then(function () { seguir(r.job, function () { if (S.vista === 'grabacion') vGrabacion($('#view')); }); });
  });
});

document.addEventListener('click', function (e) {
  var b = e.target.closest('[data-grabador]'); if (!b) return;
  b.disabled = true;
  api('/api/grabador', { accion: b.dataset.grabador }).then(function (r) { toast(r.error || r.msg); setTimeout(function () { if (S.vista === 'grabacion') vGrabacion($('#view')); }, 2500); });
});

/* ============ MOMENTOS ============ */
function vMomentos(v) {
  api('/api/momentos').then(function (l) { D.momentos = l; pintarMomentos(v); }).catch(falloCarga);
}
function pintarMomentos(v) {
  var l = D.momentos || [], f = D.filtro;
  var cuenta = function (k) { return l.filter(function (m) { return (m.estado || 'nuevo') === k; }).length; };
  var vis = l.filter(function (m) { var s = m.estado || 'nuevo'; return f === 'todos' || (f === 'nuevos' && s === 'nuevo') || (f === 'aprobados' && s === 'aprobado') || (f === 'descartados' && s === 'descartado'); });
  var tabs = [['nuevos', 'Por revisar', cuenta('nuevo')], ['aprobados', 'Aprobados', cuenta('aprobado')], ['descartados', 'Descartados', cuenta('descartado')], ['todos', 'Todos', l.length]];
  v.innerHTML = '<h1>Momentos</h1><p class="sub">Los tramos del directo que más valen la pena, ordenados por puntuación. Tú decides: <b>Aprobar</b>, <b>Descartar</b> o ajustar los tiempos. Luego «Hacer clip».</p>' +
    '<div class="tabs">' + tabs.map(function (t) { return '<button class="tab' + (f === t[0] ? ' on' : '') + '" data-mfil="' + t[0] + '">' + t[1] + ' (' + t[2] + ')</button>'; }).join('') + '</div>' +
    (vis.length ? vis.map(momentoHtml).join('') : '<div class="card vidrio muted">' + (l.length ? 'No hay momentos en esta lista.' : 'Todavía no hay momentos. Salen cuando haya grabación y se analice: la prueba de esta noche con 30 minutos dirá cuántos y qué tan buenos.') + '</div>');
}
var TIPOS_M = [['conversacion', 'Conversación / chisme'], ['pelea', 'Pelea / discusión'], ['confesion', 'Confesión / algo importante'], ['reto', 'Reto'], ['gracioso', 'Gracioso']];
function momentoHtml(m) {
  var est = m.estado || 'nuevo', sc = Math.max(0, Math.min(100, Math.round((m.score || 0) * (m.score <= 10 ? 10 : 1))));
  var vis = m.trozoRuta ? '<video controls preload="metadata" src="' + file(m.trozoRuta) + '#t=' + (m.t0 || 0) + ',' + (m.t1 || 0) + '" style="width:100%;border-radius:16px;background:#000"></video>' : '';
  var cuadros = (m.cuadrosRuta || []).slice(0, 4).map(function (c) { return '<img loading="lazy" src="' + file(c) + '" alt="Cuadro del momento">'; }).join('');
  var sen = m.senales || {}, chips = Object.keys(sen).map(function (k) { return pill(k + ' ' + sen[k]); }).join(' ');
  return '<div class="card vidrio mom ' + est + '" data-mid="' + esc(m.id) + '"><div>' + (vis || '') + (cuadros ? '<div class="tira" style="margin-top:8px">' + cuadros + '</div>' : '') + (!vis && !cuadros ? '<div class="muted">Sin vista previa</div>' : '') + '</div><div>' +
    '<div class="row" style="justify-content:space-between"><div class="row">' + pill(m.hora || '', 'blanca') + '<span class="barra-score"><i style="width:' + sc + '%"></i></span><b>' + sc + '</b>' + (est !== 'nuevo' ? pill(est, est === 'aprobado' ? 'ok' : '') : '') + '</div><span class="muted">' + esc(m.id) + '</span></div>' +
    '<div class="row" style="margin:10px 0"><div class="grow"><input type="text" data-mtit value="' + esc(m.titulo || '') + '" placeholder="Título del clip (corto, sin groserías)"></div><select data-mtipo style="width:auto">' + TIPOS_M.map(function (t) { return '<option value="' + t[0] + '"' + ((m.tipo || 'conversacion') === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></div>' +
    '<p style="margin:6px 0"><b>Por qué:</b> ' + esc(m.razon || '—') + '</p>' + (m.quien && m.quien.length ? '<p style="margin:6px 0"><b>Sale:</b> ' + m.quien.map(function (q) { return pill(q, 'neon'); }).join(' ') + '</p>' : '') + (chips ? '<div class="row" style="margin:6px 0">' + chips + '</div>' : '') +
    (m.texto ? '<div class="cita">' + esc(m.texto) + '</div>' : '') +
    '<div class="row" style="margin-top:10px"><label class="muted">Desde</label><input type="text" data-mt0 value="' + hms(m.t0 || 0) + '" style="width:90px"><label class="muted">hasta</label><input type="text" data-mt1 value="' + hms(m.t1 || 0) + '" style="width:90px"><button class="btn s" data-mtiempos>Guardar tiempos</button><span class="muted">(minutos dentro del trozo)</span></div>' +
    '<div class="row" style="margin-top:12px"><button class="btn p" data-mhacer>Hacer clip</button><button class="btn" data-mest="aprobado">Aprobar</button><button class="btn" data-mest="descartado">Descartar</button>' + (est !== 'nuevo' ? '<button class="btn s" data-mest="nuevo">Volver a «por revisar»</button>' : '') + '</div></div></div>';
}
document.addEventListener('click', function (e) {
  var f = e.target.closest('[data-mfil]'); if (f) { D.filtro = f.dataset.mfil; pintarMomentos($('#view')); return; }
  var card = e.target.closest('[data-mid]'); if (!card) return;
  var id = card.dataset.mid, m = (D.momentos || []).filter(function (x) { return x.id === id; })[0]; if (!m) return;
  var guardar = function (extra) { return api('/api/momento', Object.assign({ id: id }, extra)).then(function (r) { if (r.error) { toast(r.error); return r; } Object.assign(m, r); return r; }); };
  var est = e.target.closest('[data-mest]'); if (est) { guardar({ estado: est.dataset.mest, titulo: card.querySelector('[data-mtit]').value, tipo: card.querySelector('[data-mtipo]').value }).then(function (r) { if (!r.error) { toast(est.dataset.mest === 'aprobado' ? 'Aprobado' : est.dataset.mest === 'descartado' ? 'Descartado' : 'Listo'); pintarMomentos($('#view')); } }); return; }
  if (e.target.closest('[data-mtiempos]')) { var a = parseT(card.querySelector('[data-mt0]').value), b = parseT(card.querySelector('[data-mt1]').value); if (!(b > a)) return toast('El final tiene que ser después del inicio.'); guardar({ t0: a, t1: b }).then(function (r) { if (!r.error) { toast('Tiempos guardados'); pintarMomentos($('#view')); } }); return; }
  if (e.target.closest('[data-mhacer]')) {
    permisoAvisos();
    guardar({ estado: 'aprobado', titulo: card.querySelector('[data-mtit]').value, tipo: card.querySelector('[data-mtipo]').value }).then(function () {
      return api('/api/clip/hacer', { id: id });
    }).then(function (r) { if (r.error) return toast(r.error); toast('Armando el clip: sigue el avance abajo a la derecha. Te aviso al terminar.'); iniciarTarea(r.job).then(function () { seguir(r.job); }); });
  }
});
document.addEventListener('change', function (e) {
  var t = e.target.closest('[data-mtit],[data-mtipo]'); var card = t && t.closest('[data-mid]'); if (!card) return;
  api('/api/momento', { id: card.dataset.mid, titulo: card.querySelector('[data-mtit]').value, tipo: card.querySelector('[data-mtipo]').value });
});

/* ============ CLIPS LISTOS ============ */
function vClips(v) {
  api('/api/clips').then(function (l) { D.clips = l; pintarClips(v); }).catch(falloCarga);
}
function pintarClips(v) {
  var l = D.clips || [];
  v.innerHTML = '<h1>Clips listos</h1><p class="sub">Cada clip trae su <b>título</b>, el <b>texto y hashtags por red</b> y el <b>prompt de miniatura</b> de TikTok, Instagram y Facebook. Tú los subes: el panel no publica nada.</p>' +
    '<details class="card vidrio" style="margin-bottom:14px"><summary><b>⚖️ Antes de publicar</b></summary><p class="muted">Permiso con Alofoke: <b>' + ({ pendiente: 'sin confirmar', si: 'sí tengo', no: 'no tengo' }[S.cfg.permiso] || 'sin confirmar') + '</b>. Pon siempre el crédito («Fuente: La Casa de Alofoke / Alofoke Radio Show»), deja claro que es página de fans, clips cortos y con aporte propio, no uses logos oficiales como si fueran tuyos, y nada íntimo, de salud o de menores. El mensaje para pedir permiso te lo preparo en el chat.</p></details>' +
    (l.length ? l.map(clipHtml).join('') : '<div class="card vidrio muted">Todavía no hay clips armados. Aprueba un momento y dale «Hacer clip».</div>');
}
function clipHtml(c) {
  var p = c.publicacion, red = D.tabRed[c.id] || 'tiktok';
  var tabs = [['tiktok', 'TikTok'], ['instagram', 'Instagram Reels'], ['facebook', 'Facebook']];
  var r = p.redes[red], minis = p.miniaturas.filter(function (m) { return m.red.indexOf(red) === 0; });
  var sub = c.subido || {};
  return '<div class="card vidrio listo" data-cid="' + esc(c.id) + '"><div>' + (c.archivo ? '<video controls preload="metadata" src="' + file(c.archivo) + '"></video>' : '<div class="muted">Sin video</div>') +
    '<div class="row" style="margin-top:8px">' + pill(Math.round(c.duracion || 0) + ' s') + pill((c.mb || 0) + ' MB') + (c.hora ? pill(c.hora) : '') + '</div></div><div>' +
    '<div class="row"><div class="grow"><input type="text" data-ctit value="' + esc(c.titulo) + '"></div><button class="btn s" data-csave>Guardar título</button></div>' +
    '<div class="muted" style="margin:6px 0">Otras ideas de título: ' + p.titulos.map(function (t) { return '<a href="#" data-ctitulo="' + esc(t) + '">' + esc(t) + '</a>'; }).join(' · ') + '</div>' +
    '<div class="tabs">' + tabs.map(function (t) { return '<button class="tab' + (red === t[0] ? ' on' : '') + '" data-cred="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
    '<h3>Texto para ' + esc(tabs.filter(function (t) { return t[0] === red; })[0][1]) + (p.cuentas[red] ? ' <span class="muted">(' + esc(p.cuentas[red]) + ')</span>' : '') + '</h3><div class="caja">' + esc(r.completo) + '</div><button class="btn s" data-ccopia="' + esc(r.completo) + '">Copiar texto</button>' +
    '<h3 style="margin-top:14px">Prompt de miniatura <span class="muted" style="font-weight:400">· texto grande: <b>' + esc(p.textoMiniatura) + '</b></span></h3>' +
    minis.map(function (m) { return '<div class="muted" style="font-size:.82rem">' + esc(m.formato) + ' · <i>' + esc(m.zona) + '</i></div><div class="caja">' + esc(m.prompt) + '</div><button class="btn s" data-ccopia="' + esc(m.prompt) + '">Copiar prompt</button> '; }).join('<hr style="border:0;border-top:1px solid var(--linea);margin:10px 0">') +
    '<p class="muted" style="font-size:.82rem;margin:8px 0 0">La miniatura parte de un cuadro real del clip' + (c.portada ? ' — <a href="' + file(c.portada) + '" target="_blank">ver / bajar la portada</a>' : '') + '. La IA no debe dibujar ni cambiar la cara.</p>' +
    '<div class="row" style="margin-top:12px"><span class="muted">Ya lo subí a:</span>' + ['tiktok', 'instagram', 'facebook'].map(function (k) { return '<label class="chk"><input type="checkbox" data-csubido="' + k + '"' + (sub[k] ? ' checked' : '') + '> ' + k.charAt(0).toUpperCase() + k.slice(1) + '</label>'; }).join('') + '</div>' +
    '<div class="row" style="margin-top:10px"><button class="btn s" data-choja>Guardar la hoja (.md)</button><button class="btn s" data-abrir-ruta="' + esc(c.archivo || '') + '">Mostrar el video en la carpeta</button><button class="btn s" data-copia="' + esc(c.archivo || '') + '">Copiar ruta</button></div></div></div>';
}
document.addEventListener('click', function (e) {
  var card = e.target.closest('[data-cid]'); if (!card) return;
  var id = card.dataset.cid;
  var t = e.target.closest('[data-cred]'); if (t) { D.tabRed[id] = t.dataset.cred; pintarClips($('#view')); return; }
  var cc = e.target.closest('[data-ccopia]'); if (cc) { copiar(cc.dataset.ccopia, 'Copiado'); return; }
  var ti = e.target.closest('[data-ctitulo]'); if (ti) { e.preventDefault(); card.querySelector('[data-ctit]').value = ti.dataset.ctitulo; return; }
  if (e.target.closest('[data-csave]')) { api('/api/clip/marcar', { id: id, titulo: card.querySelector('[data-ctit]').value }).then(function (r) { if (r.error) return toast(r.error); toast('Título guardado'); vClips($('#view')); }); return; }
  if (e.target.closest('[data-choja]')) { api('/api/clip/hoja', { id: id }).then(function (r) { if (r.error) return toast(r.error); aviso('Hoja guardada', r.ruta); }); return; }
});
document.addEventListener('change', function (e) {
  var k = e.target.closest('[data-csubido]'); var card = k && k.closest('[data-cid]'); if (!card) return;
  api('/api/clip/marcar', { id: card.dataset.cid, red: k.dataset.csubido, si: k.checked }).then(function () { toast('Anotado'); });
});

/* ============ PARTICIPANTES ============ */
function vGente(v) {
  api('/api/participantes').then(function (l) { D.gente = l; pintarGente(v); }).catch(falloCarga);
}
function pintarGente(v) {
  var l = D.gente || [];
  v.innerHTML = '<h1>Participantes</h1><p class="sub">Los 16 de la casa: nombre y una foto clara de la cara. Con eso, más adelante, el panel sabrá <b>quién sale</b> en cada momento (para eso se necesita un modelo de reconocimiento de caras y te pido permiso antes de bajarlo).</p>' +
    '<div class="card vidrio"><div class="row"><div class="grow"><input type="text" id="p-nom" placeholder="Nombre (como sale en el reality)"></div><div class="grow"><input type="text" id="p-apo" placeholder="Apodo o país (opcional)"></div><button class="btn p" id="p-add">Agregar</button></div><p class="muted" style="margin:8px 0 0">Llevas ' + l.length + ' de 16.</p></div>' +
    '<div class="gente" style="margin-top:14px">' + (l.length ? l.map(function (p) {
      return '<div class="pers card vidrio" data-pid="' + esc(p.id) + '"><div class="foto">' + (p.fotoRuta ? '<img src="' + file(p.fotoRuta) + '" alt="' + esc(p.nombre) + '">' : '👤') + '</div><b>' + esc(p.nombre) + '</b><div class="muted" style="font-size:.8rem">' + esc(p.apodo || '') + '</div><div class="muted" style="font-size:.8rem">' + p.clips + ' clips</div>' +
        '<div class="row" style="justify-content:center;margin-top:8px"><label class="btn s" style="cursor:pointer">Foto<input type="file" accept="image/*" data-pfoto hidden></label><button class="btn s" data-pdel>Quitar</button></div></div>';
    }).join('') : '<div class="card vidrio muted" style="grid-column:1/-1">Todavía no hay participantes. Agrégalos arriba (o pásame la lista en el chat y los cargo yo).</div>') + '</div>';
}
document.addEventListener('click', function (e) {
  if (e.target.id === 'p-add') { var n = $('#p-nom').value.trim(); if (!n) return toast('Escribe el nombre.'); api('/api/participante', { nombre: n, apodo: $('#p-apo').value }).then(function (r) { if (r.error) return toast(r.error); toast('Agregado'); vGente($('#view')); }); return; }
  var del = e.target.closest('[data-pdel]'); if (del) { var id = del.closest('[data-pid]').dataset.pid; if (confirm('¿Quitar a esta persona de la lista? (la foto se queda en la carpeta)')) api('/api/participante', { id: id, borrar: true }).then(function () { vGente($('#view')); }); }
});
document.addEventListener('change', function (e) {
  var f = e.target.closest('[data-pfoto]'); if (!f || !f.files[0]) return;
  var id = f.closest('[data-pid]').dataset.pid, file0 = f.files[0];
  fetch('/api/participante/foto?id=' + encodeURIComponent(id) + '&nombre=' + encodeURIComponent(file0.name), { method: 'POST', body: file0 }).then(function (r) { return r.json(); }).then(function (r) { if (r.error) return toast(r.error); toast('Foto guardada'); vGente($('#view')); });
});

/* ============ AJUSTES ============ */
function vAjustes(v) {
  api('/api/config').then(function (c) { S.cfg = c; pintarAjustes(v); });
}
function pintarAjustes(v) {
  var c = S.cfg, g = c.grabacion || {}, d = c.directo || {};
  var ini = d.inicio ? d.inicio.slice(0, 16) : '';
  var op = function (val, act, txt) { return '<option value="' + val + '"' + (act === val ? ' selected' : '') + '>' + txt + '</option>'; };
  v.innerHTML = '<h1>Ajustes</h1><p class="sub">Apariencia, nombre de la página, tus cuentas, el directo y cómo se graba.</p>' +
    '<div class="card vidrio"><h3>Apariencia</h3><div class="temas">' + TEMAS.map(function (t) { return '<div class="tema' + (c.tema === t[0] ? ' on' : '') + '" data-tema="' + t[0] + '" style="background:' + FOTOS_TEMA[t[0]] + '" tabindex="0" role="button">' + t[1] + '</div>'; }).join('') + '</div></div>' +
    '<div class="card vidrio" style="margin-top:14px"><h3>Nombre del panel y tus cuentas</h3><div class="row"><div class="grow"><label class="muted">Nombre del panel</label><input type="text" id="c-nom" value="' + esc(c.nombre) + '" maxlength="40"></div></div>' +
    '<div class="row" style="margin-top:8px"><div class="grow"><label class="muted">TikTok</label><input type="text" id="c-tt" value="' + esc(c.cuentas.tiktok) + '" placeholder="@tucuenta"></div><div class="grow"><label class="muted">Instagram</label><input type="text" id="c-ig" value="' + esc(c.cuentas.instagram) + '" placeholder="@tucuenta"></div><div class="grow"><label class="muted">Facebook</label><input type="text" id="c-fb" value="' + esc(c.cuentas.facebook) + '" placeholder="nombre de la página"></div></div>' +
    '<div class="row" style="margin-top:12px"><button class="btn p" id="c-g">Guardar</button></div><p class="muted" style="margin:10px 0 0">Logo: ' + (c.logo ? '<b>cargado</b>.' : 'aún no hay. Guarda tu imagen como <b>logo.png</b> en <code>' + esc(c.carpeta || '') + '</code> y recarga.') + ' (Usa uno propio, no el logo oficial del reality.)</p></div>' +
    '<div class="card vidrio" style="margin-top:14px"><h3>Clips</h3><div class="row"><div class="grow"><label class="muted">Clips al día (0 = sin definir)</label><input type="number" id="c-cpd" min="0" max="50" value="' + (c.clipsPorDia || 0) + '"></div><div class="grow"><label class="muted">Duración típica (segundos)</label><input type="number" id="c-dc" min="10" max="180" value="' + (c.duracionClip || 45) + '"></div></div>' +
    '<label class="chk" style="margin-top:10px"><input type="checkbox" id="c-mask"' + (c.enmascarar ? ' checked' : '') + '> Enmascarar groserías en los subtítulos (f***; el audio no cambia)</label>' +
    '<div class="ctrl"><label class="muted">¿Tienes permiso o alianza con Alofoke?</label><select id="c-perm">' + op('pendiente', c.permiso, 'Sin confirmar') + op('si', c.permiso, 'Sí, tengo permiso') + op('no', c.permiso, 'No, todavía no') + '</select></div></div>' +
    '<div class="card vidrio" style="margin-top:14px"><h3>El directo y la grabación</h3><div class="row"><div class="grow"><label class="muted">Link del directo</label><input type="text" id="c-link" value="' + esc(d.link || '') + '"></div><div class="grow"><label class="muted">Hora de inicio (RD)</label><input type="datetime-local" id="c-ini" value="' + esc(ini) + '" style="width:100%;background:rgba(0,0,0,.28);border:1px solid var(--linea);border-radius:14px;padding:9px 12px"></div></div>' +
    '<div class="row" style="margin-top:8px"><div class="grow"><label class="muted">Calidad de la grabación</label><select id="c-cal">' + ['audio', '240p', '360p', '480p', '720p'].map(function (q) { return op(q, g.calidad, q === 'audio' ? 'Solo audio (lo más liviano)' : q); }).join('') + '</select></div><div class="grow"><label class="muted">Guardar las últimas (horas)</label><input type="number" id="c-vh" min="6" max="720" value="' + (g.ventanaHoras || 48) + '"></div><div class="grow"><label class="muted">Pausar si el disco baja de (GB)</label><input type="number" id="c-dm" min="5" max="200" value="' + (g.discoMinimoGB || 15) + '"></div></div>' +
    '<div class="row" style="margin-top:12px"><button class="btn p" id="c-g2">Guardar</button></div></div>' +
    '<div class="card vidrio" style="margin-top:14px"><h3>Carpetas</h3><div class="row">' + ['1_GRABACIONES', '2_MOMENTOS', '3_CLIPS', '4_LISTOS', '5_PUBLICAR', '6_PARTICIPANTES'].map(function (n) { return '<button class="btn s" data-abrir-ruta="' + esc((c.carpeta || '') + '/' + n) + '">' + n + '</button>'; }).join('') + '</div></div>';
}
document.addEventListener('click', function (e) {
  var t = e.target.closest('.tema[data-tema]'); if (t) { S.cfg.tema = t.dataset.tema; aplicarTema(); api('/api/config', { tema: S.cfg.tema }); pintar(); return; }
  if (e.target.id === 'c-g') { api('/api/config', { nombre: $('#c-nom').value, cuentas: { tiktok: $('#c-tt').value, instagram: $('#c-ig').value, facebook: $('#c-fb').value } }).then(function (c) { S.cfg = c; aplicarTema(); riel(); toast('Guardado'); }); return; }
  if (e.target.id === 'c-g2') {
    var ini = $('#c-ini').value;
    api('/api/config', { clipsPorDia: $('#c-cpd').value, duracionClip: $('#c-dc').value, enmascarar: $('#c-mask').checked, permiso: $('#c-perm').value, directo: { link: $('#c-link').value, inicio: ini ? ini + ':00-04:00' : undefined }, grabacion: { calidad: $('#c-cal').value, ventanaHoras: $('#c-vh').value, discoMinimoGB: $('#c-dm').value } }).then(function (c) { S.cfg = c; toast('Guardado'); });
  }
});

/* ============ arranque ============ */
function falloCarga() {
  $('#view').innerHTML = '<div class="card vidrio"><h3 class="err">No pude hablar con el servidor del panel</h3><p class="muted">Revisa que la ventana minimizada <b>«Servidor del panel»</b> siga abierta (está en la barra de tareas). Si la cerraste, abre otra vez <b>ABRIR_PANEL.bat</b>. Si sale un error en esa ventana, mándale una captura a Claude.</p><button class="btn p" onclick="location.reload()">Reintentar</button></div>';
}
saludo(); riel();
$('#view').innerHTML = '<div class="card vidrio"><h3>Cargando…</h3></div>';
api('/api/config').then(function (c) { S.cfg = c; aplicarTema(); riel(); pintar(); }).catch(falloCarga);
// si el panel se recargó con trabajos todavía corriendo en el servidor, se vuelven a mostrar y se siguen
api('/api/jobs').then(function (l) {
  (l || []).filter(function (j) { return j.estado === 'corriendo' && !ACT.some(function (a) { return a.job === j.id; }); }).forEach(function (j) {
    var a = actAdd({ tipo: j.tipo, titulo: j.titulo || 'Trabajo en marcha', estimado: j.estimado, destino: j.destino, estado: 'corriendo', job: j.id, inicio: j.inicio, accion: accionPara(j) });
    JOBACT[j.id] = a; seguir(j.id);
  });
}).catch(function () { });
campana(); renderAct(true);
// se actualiza solo el estado de la grabación (sin repintar si estás escribiendo)
setInterval(function () { if (S.vista === 'grabacion' && !document.hidden && !document.activeElement.closest('input,select,textarea')) vGrabacion($('#view')); }, 15000);
