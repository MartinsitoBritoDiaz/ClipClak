'use strict';
/* comun.js — marco del panel «Casa Clips» (riel, saludo, tema) y centro de avisos.
   Es la misma lógica del panel MK Clips de GTA (tarjetas de actividad, aviso en la esquina, campana), sin lo de GTA. */
var ICON = {
  inicio: '<path d="M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  grabacion: '<circle cx="12" cy="12" r="2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  momentos: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  clips: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 5v14M16 5v14M3 10h5M16 10h5M3 14h5M16 14h5"/>',
  gente: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.4"/><path d="M16 14.2a5 5 0 0 1 5 5.8"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>'
};
var VISTAS = [['inicio', 'Inicio'], ['grabacion', 'En vivo / Grabación'], ['momentos', 'Momentos'], ['clips', 'Clips listos'], ['gente', 'Participantes'], ['sep'], ['ajustes', 'Ajustes']];
var TEMAS = [['cristal', 'Cristal'], ['granate', 'Granate'], ['neon', 'Neón']];
var FOTOS_TEMA = { cristal: 'linear-gradient(135deg,#6b6f80,#2a2b35)', granate: 'linear-gradient(135deg,#ff7a5e,#7a1e2e)', neon: 'linear-gradient(135deg,#8a4dff,#c44dff 60%,#1a0f2e)' };
var S = { vista: 'inicio', jobs: {}, cfg: { nombre: 'Casa Clips', tema: 'neon', logo: false, cuentas: {}, directo: {}, grabacion: {} } };
var $ = function (s) { return document.querySelector(s); };
var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
function toast(m) { var t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(function () { t.hidden = true; }, 2600); }
function copiar(texto, msg) {
  var ok = function () { toast(msg || 'Copiado'); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(ok, function () { copiarViejo(texto); ok(); });
  else { copiarViejo(texto); ok(); }
}
function copiarViejo(texto) { var t = document.createElement('textarea'); t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch (e) { } t.remove(); }

/* ------------ centro de avisos: todo lo que se hace dice qué pasa, dónde queda el resultado y avisa al terminar ------------ */
var ACT = [], DRAWER = false, JOBACT = {}, FIRMA = '', SESION = String(Date.now());
try { ACT = JSON.parse(localStorage.getItem('rc_act') || '[]'); } catch (e) { ACT = []; }
function guardarAct() { try { localStorage.setItem('rc_act', JSON.stringify(ACT.filter(function (a) { return a.estado !== 'corriendo'; }).slice(0, 25))); } catch (e) { } }
function audio() { var C = window.AudioContext || window.webkitAudioContext; if (!C) return null; if (!audio.c) audio.c = new C(); if (audio.c.state === 'suspended') audio.c.resume(); return audio.c; }
function sonido() {
  try { if (localStorage.getItem('rc_sonido') === '0') return; var c = audio(); if (!c) return;
    [660, 880].forEach(function (f, i) { var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.17; o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24); o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.26); });
  } catch (e) { }
}
function permisoAvisos() { try { audio(); if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch (e) { } }
function avisar(a) {
  sonido();
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification((a.estado === 'listo' ? '✅ Listo: ' : '⚠️ Falló: ') + a.titulo, { body: a.estado === 'listo' ? (a.destino || 'Ya puedes verlo en el panel') : (a.detalle || 'Mira el panel') }); } catch (e) { }
  document.title = (a.estado === 'listo' ? '✅ Listo: ' : '⚠️ Falló: ') + a.titulo; clearTimeout(avisar.t); avisar.t = setTimeout(function () { document.title = S.cfg.nombre; }, 9000);
}
function actAdd(o) { o.id = 'a' + Date.now() + Math.random().toString(36).slice(2, 5); o.inicio = o.inicio || Date.now(); o.visto = false; o.sesion = SESION; ACT.unshift(o); if (ACT.length > 40) ACT.pop(); guardarAct(); renderAct(true); campana(); return o; }
function actFin(a, estado, detalle) { a.estado = estado; a.fin = Date.now(); if (detalle != null) a.detalle = detalle; a.visto = false; guardarAct(); renderAct(true); campana(); avisar(a); }
function aviso(titulo, destino, accion) { return actAdd({ tipo: 'evento', titulo: titulo, destino: destino, estado: 'listo', fin: Date.now(), accion: accion }); }
function segA(a) { return Math.max(1, Math.round(((a.fin || Date.now()) - a.inicio) / 1000)); }
function fmtS(s) { return s >= 90 ? Math.round(s / 60) + ' min' : s + ' s'; }
function l1(a) { return a.estado === 'corriendo' ? 'Trabajando… ' + fmtS(segA(a)) + (a.estimado ? ' (calculo unos ' + fmtS(a.estimado) + ')' : '') : a.estado === 'listo' ? (a.tipo === 'evento' ? 'Listo' : 'Terminó en ' + fmtS(segA(a))) : 'No se pudo completar'; }
function pctA(a) { return a.estado === 'corriendo' && a.estimado ? Math.min(95, Math.round(100 * segA(a) / a.estimado)) : 100; }
function tareaHtml(a) {
  var run = a.estado === 'corriendo', btn = '';
  if (!run && a.accion) btn += '<button class="btn p s" data-act-ir="' + a.id + '">' + esc(a.accion.texto || 'Verlo') + '</button> ';
  if (!run && a.ruta) btn += '<button class="btn s" data-act-abrir="' + a.id + '">Abrir carpeta</button> <button class="btn s" data-copia="' + esc(a.ruta) + '">Copiar ruta</button>';
  return '<div class="tarea vidrio' + (a.estado === 'listo' ? ' ok' : a.estado === 'error' ? ' mal' : '') + '" style="position:relative" data-act="' + a.id + '"><button class="x" data-act-x="' + a.id + '" aria-label="Cerrar">×</button>' +
    '<h4><span>' + (run ? '⏳' : a.estado === 'listo' ? '✅' : '⚠️') + '</span><span>' + esc(a.titulo) + '</span></h4><div class="sub2 l1">' + esc(l1(a)) + '</div><div class="sub2 det">' + esc(a.detalle || '') + '</div>' +
    (run ? '<div class="prog' + (a.estimado ? '' : ' indet') + '"><i style="width:' + pctA(a) + '%"></i></div><div class="sub2">🔔 <b>Te aviso apenas termine.</b> Puedes seguir usando el panel.</div>' : '') +
    (a.destino ? '<div class="donde">📍 ' + esc(a.destino) + '</div>' : '') + (btn ? '<div class="row" style="margin-top:10px">' + btn + '</div>' : '') + '</div>';
}
function visiblesAct() {
  var ahora = Date.now();
  return DRAWER ? ACT.slice(0, 12) : ACT.filter(function (a) {
    if (a.estado === 'corriendo') return true;
    if (!a.fin || a.cerrada || a.sesion !== SESION) return false;
    return ahora - a.fin < (a.tipo === 'evento' ? 25000 : 60000);
  }).slice(0, 4);
}
function renderAct(forzar) {
  var box = $('#tareas'); if (!box) return;
  var v = visiblesAct(), firma = DRAWER + '|' + v.map(function (a) { return a.id + a.estado + (a.cerrada ? 'c' : ''); }).join(',');
  if (!forzar && firma === FIRMA) return;
  FIRMA = firma;
  box.innerHTML = (DRAWER ? '<div class="row" style="justify-content:space-between"><b>Actividad</b><span><button class="btn s" id="act-borrar">Borrar historial</button> <button class="btn s" id="act-cerrar">Cerrar</button></span></div>' + (v.length ? '' : '<div class="card vidrio muted">Todavía no hay actividad. Cuando armes un clip o analices un trozo, aparece aquí.</div>') : '') + v.map(tareaHtml).join('');
}
setInterval(function () {
  renderAct(false);
  var box = $('#tareas'); if (!box) return;
  ACT.filter(function (a) { return a.estado === 'corriendo'; }).forEach(function (a) { var el = box.querySelector('[data-act="' + a.id + '"]'); if (!el) return; el.querySelector('.l1').textContent = l1(a); el.querySelector('.det').textContent = a.detalle || ''; var i = el.querySelector('.prog i'); if (i) i.style.width = pctA(a) + '%'; });
}, 1000);
function accionPara(j) {
  if (j.tipo === 'clip') return { vista: 'clips', texto: 'Ver el clip' };
  if (j.tipo === 'analizar') return { vista: 'momentos', texto: 'Ver los momentos' };
  return null;
}
function iniciarTarea(jobId) {
  return api('/api/job?id=' + jobId).then(function (j) {
    var a = actAdd({ tipo: j.tipo, titulo: j.titulo || 'Trabajo en marcha', estimado: j.estimado, destino: j.destino, estado: 'corriendo', job: j.id, accion: accionPara(j) });
    JOBACT[j.id] = a; return a;
  });
}
function progresoJob(j) {
  var a = JOBACT[j.id]; if (!a) return;
  var l = (j.log || []).filter(function (x) { return x && x.trim(); }), u = l[l.length - 1] || '';
  a.detalle = u.replace(/\x1b\[[0-9;]*m/g, '').replace(/^PASO /, 'Paso ').trim().slice(0, 110);
}
function finJob(j) {
  var a = JOBACT[j.id]; if (!a || a.fin) return;
  if (j.resultado) a.ruta = j.resultado;
  actFin(a, j.estado === 'listo' ? 'listo' : 'error', j.estado === 'listo' ? '' : (j.mensaje || 'El trabajo se detuvo.'));
}
document.addEventListener('click', function (e) {
  var x = e.target.closest('[data-act-x]'); if (x) { var a = ACT.filter(function (z) { return z.id === x.dataset.actX; })[0]; if (a) { a.cerrada = true; if (a.estado !== 'corriendo') ACT.splice(ACT.indexOf(a), 1); guardarAct(); renderAct(true); campana(); } return; }
  var ir2 = e.target.closest('[data-act-ir]'); if (ir2) { var b = ACT.filter(function (z) { return z.id === ir2.dataset.actIr; })[0]; if (b && b.accion) { DRAWER = false; b.cerrada = true; guardarAct(); ir(b.accion.vista); renderAct(true); campana(); } return; }
  var ab = e.target.closest('[data-act-abrir]'); if (ab) { var c = ACT.filter(function (z) { return z.id === ab.dataset.actAbrir; })[0]; if (c && c.ruta) api('/api/abrir', { ruta: c.ruta }).then(function (r) { toast(r.error ? r.error : 'Abriendo la carpeta…'); }); return; }
  var cp = e.target.closest('[data-copia]'); if (cp) { copiar(cp.dataset.copia, 'Copiado'); return; }
  if (e.target.id === 'act-cerrar') { DRAWER = false; renderAct(true); }
  if (e.target.id === 'act-borrar') { ACT = ACT.filter(function (a) { return a.estado === 'corriendo'; }); guardarAct(); renderAct(true); campana(); toast('Historial borrado'); }
  var i = e.target.closest('[data-ir]'); if (i) ir(i.dataset.ir);
  var ar = e.target.closest('[data-abrir-ruta]'); if (ar) api('/api/abrir', { ruta: ar.dataset.abrirRuta }).then(function (r) { toast(r.error ? r.error : 'Abriendo…'); });
});
function api(ruta, body) { return fetch(ruta, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined).then(function (r) { return r.json(); }); }
function hms(t) { t = Math.max(0, Math.round(t)); var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); }
function dur(t) { t = Math.round(t || 0); var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60); return h ? h + ' h ' + m + ' min' : m + ' min ' + (t % 60) + ' s'; }
function parseT(s) { s = String(s).trim().replace(',', '.'); if (!s) return NaN; if (s.indexOf(':') < 0) return parseFloat(s); var p = s.split(':').map(parseFloat); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; }
function file(p) { return '/f?p=' + encodeURIComponent(p); }

/* ------------ marco: riel, saludo, tema ------------ */
function riel() {
  $('#rail').innerHTML = '<div class="marca" id="marca" title="' + esc(S.cfg.nombre) + '">' + (S.cfg.logo ? '<img src="/logo?v=' + Date.now() + '" alt="Logo">' : esc(S.cfg.nombre.replace(/[^A-Za-zÁÉÍÓÚÑ0-9]/g, '').slice(0, 2).toUpperCase() || 'CC')) + '</div>' +
    VISTAS.map(function (v) { return v[0] === 'sep' ? '<div class="sep"></div>' : '<button data-v="' + v[0] + '" title="' + esc(v[1]) + '" aria-label="' + esc(v[1]) + '" class="' + (S.vista === v[0] ? 'on' : '') + '"><svg viewBox="0 0 24 24">' + ICON[v[0]] + '</svg></button>'; }).join('');
}
$('#rail').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b) ir(b.dataset.v); });
function ir(v) { S.vista = v; riel(); pintar(); }
function saludo() { var h = new Date().getHours(); $('#saludo').innerHTML = (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches') + ', <b>Nel</b>'; }
function aplicarTema() { document.documentElement.dataset.tema = S.cfg.tema; var t = TEMAS.find(function (x) { return x[0] === S.cfg.tema; }); $('#temaN').textContent = t ? t[1] : ''; document.title = S.cfg.nombre; }
$('#tema').onclick = function () { var i = TEMAS.findIndex(function (x) { return x[0] === S.cfg.tema; }); S.cfg.tema = TEMAS[(i + 1) % TEMAS.length][0]; aplicarTema(); api('/api/config', { tema: S.cfg.tema }); if (S.vista === 'ajustes') pintar(); };
function campana() { var n = ACT.filter(function (a) { return a.estado === 'corriendo' || (a.fin && !a.visto); }).length; var p = $('#punto'); p.hidden = !n; p.textContent = n; }
$('#campana').onclick = function () { DRAWER = !DRAWER; if (DRAWER) ACT.forEach(function (a) { if (a.fin) a.visto = true; }); guardarAct(); campana(); renderAct(true); };

/* ------------ trabajos en segundo plano ------------ */
function seguir(id, alTerminar) {
  S.jobs[id] = { id: id, estado: 'corriendo' }; campana();
  (function tick() {
    api('/api/job?id=' + id).then(function (j) {
      S.jobs[id] = j; progresoJob(j);
      if (j.estado === 'corriendo') setTimeout(tick, 1500); else { finJob(j); if (alTerminar) alTerminar(j); }
    }).catch(function () { setTimeout(tick, 3000); });
  })();
}
