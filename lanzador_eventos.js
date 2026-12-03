// LANZADOR DE EVENTOS de Lyra: SIN plazos ni sondeo. Se queda dormido hasta que el vigilante (evento de WhatsApp Web) escribe en MENSAJES.log,
// imprime las líneas nuevas y TERMINA: el término despierta a la sesión de Lyra (tarea en segundo plano). Lyra lo relanza al despertar.
// Recuerda hasta dónde entregó (NOTAS\_monitor_offset.txt, bytes): lo que llegue entre dos arranques se entrega al siguiente, sin perder ni duplicar.
//   node lanzador_eventos.js        (lanzarlo con run_in_background)
const fs = require('fs'), path = require('path');
const BASE = __dirname;
const LOG = path.join(BASE, 'MENSAJES.log'), OFF = path.join(BASE, 'NOTAS', '_monitor_offset.txt');
fs.mkdirSync(path.join(BASE, 'NOTAS'), { recursive: true });
if (!fs.existsSync(LOG)) fs.writeFileSync(LOG, '');
let off = (() => { try { const n = parseInt(fs.readFileSync(OFF, 'utf8').trim(), 10); return Number.isFinite(n) ? n : fs.statSync(LOG).size; } catch (e) { return fs.statSync(LOG).size; } })();

function revisar() {
  let size; try { size = fs.statSync(LOG).size; } catch (e) { return false; }
  if (size < off) off = 0;                     // archivo reiniciado
  if (size === off) return false;
  const buf = Buffer.alloc(size - off); const fd = fs.openSync(LOG, 'r');
  try { fs.readSync(fd, buf, 0, buf.length, off); } finally { fs.closeSync(fd); }
  const nl = buf.lastIndexOf(10);
  if (nl < 0) return false;                    // línea a medio escribir: espera al siguiente evento
  const texto = buf.subarray(0, nl + 1);
  off += texto.length; fs.writeFileSync(OFF, String(off));
  process.stdout.write(texto.toString('utf8'), () => process.exit(0));
  return true;
}

if (!revisar()) {
  const w = fs.watch(BASE, (ev, nombre) => { if (nombre === 'MENSAJES.log' && revisar()) w.close(); });
  w.on('error', e => { console.log('[LANZADOR] error del observador: ' + e.message); process.exit(1); });
}

