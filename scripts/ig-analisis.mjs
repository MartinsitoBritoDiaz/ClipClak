// ig-analisis.mjs — imprime en la terminal lo mismo que muestra la pestaña «📊 Rendimiento» del dashboard.
// Uso: node scripts/ig-analisis.mjs        (antes: node scripts/ig-estadisticas.mjs --quiet)
import { construirRendimiento } from './ig-rendimiento.mjs';
const d = construirRendimiento();
if (d.vacio) { console.error('Primero corre: node scripts/ig-estadisticas.mjs'); process.exit(1); }
const t = d.totales;
console.log(`Reels analizados: ${t.reels} · ${t.vistas} vistas · mediana ${t.mediana} · ${d.emparejados} emparejados con su clip · leído ${d.leido.slice(0, 16).replace('T', ' ')} UTC\n`);
for (const i of d.insights) console.log((i.nivel === 'ok' ? '✅ ' : i.nivel === 'aviso' ? '⚠️  ' : '💡 ') + i.texto + '\n');
for (const [titulo, g] of Object.entries(d.grupos)) {
  console.log(titulo);
  console.log('  ' + 'grupo'.padEnd(32) + 'n'.padStart(3) + '  mediana promedio   máx');
  for (const x of g) console.log('  ' + (x.nombre + (x.chica ? ' ⚠' : '')).padEnd(32) + String(x.n).padStart(3) + String(x.mediana).padStart(9) + String(x.promedio).padStart(9) + String(x.max).padStart(6));
  console.log();
}
console.log('MÁS VISTOS:'); for (const r of d.reels.slice(0, 8)) console.log(`  ${String(r.vistas).padStart(6)} vistas · ${r.segundos ?? '—'} s · ♥${r.megusta} · ${r.titulo.slice(0, 50)}${r.clip ? ' [' + r.clip.id + ' ' + r.clip.layout + ']' : ''}`);
