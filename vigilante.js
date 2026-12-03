// Vigilante de Lyra — SIN IA, por EVENTO (no sondea). Se engancha por CDP a la pestaña de WhatsApp Web del perfil "lyra" de the browser-profile manager V5 (puerto fijo 9222, slot 3; se lee de puerto.txt),
// archiva cada mensaje nuevo en ARCHIVO\<chat>\<AAAA-MM-DD>.jsonl, baja los medios a ARCHIVO\<chat>\media\, transcribe audios (faster-whisper)
// y extrae el texto de documentos (PDF/Word/Excel/...) en cola, de uno en uno. Solo cuando MENCIONAN a Lyra escribe UNA línea en
// ALERTAS.log (y en stdout) para que la sesión de Lyra la reciba con Monitor. Uso: node vigilante.js   (ver LEEME.md)
const { createRequire } = require('module'); const WebSocket = createRequire('C:/the browser-profile manager V5/package.json')('ws');
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');

const PORT = +process.env.LYRA_PORT || +((() => { try { return fs.readFileSync(path.join(__dirname, "puerto.txt"), "utf8").trim(); } catch (e) { return ""; } })()) || 9222;
const BASE = __dirname, ARCH = path.join(BASE, 'ARCHIVO');
const F = { mensajes: path.join(BASE, 'MENSAJES.log'), alertas: path.join(BASE, 'ALERTAS.log'), log: path.join(BASE, 'vigilante.log'), pid: path.join(BASE, 'vigilante.pid'), estado: path.join(BASE, 'estado.json'), chats: path.join(ARCH, '_chats.json') };
const MAX_MB = +process.env.LYRA_MAX_MB || 150;
const VENTANA_ALERTA_S = 600;      // no despertar por mensajes más viejos que esto (historial / puesta al día)
const PUESTA_AL_DIA_H = 48;
const EXT_DOC = new Set(['.pdf', '.docx', '.dotx', '.docm', '.xlsx', '.xlsm', '.xls', '.pptx', '.csv', '.tsv', '.txt', '.md', '.json', '.xml', '.html', '.htm', '.rtf']);
fs.mkdirSync(ARCH, { recursive: true });

const pad = n => String(n).padStart(2, '0');
const fechaDe = ts => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const horaDe = ts => { const d = new Date(ts * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const log = (...a) => { try { fs.appendFileSync(F.log, `${new Date().toISOString()} ${a.join(' ')}\n`); } catch (e) {} };
const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const RE_LYRA = /(^|[^a-z0-9])@?l[iy]ra([^a-z0-9]|$)/;

// ---------- instancia única ----------
try {
  const viejo = +fs.readFileSync(F.pid, 'utf8');
  if (viejo && viejo !== process.pid) { try { process.kill(viejo, 0); console.error('Ya hay un vigilante corriendo (pid ' + viejo + ').'); process.exit(0); } catch (e) {} }
} catch (e) {}
fs.writeFileSync(F.pid, String(process.pid));
const salir = () => { try { if (+fs.readFileSync(F.pid, 'utf8') === process.pid) fs.unlinkSync(F.pid); } catch (e) {} process.exit(0); };
process.on('SIGINT', salir); process.on('SIGTERM', salir); process.on('exit', () => { try { if (+fs.readFileSync(F.pid, 'utf8') === process.pid) fs.unlinkSync(F.pid); } catch (e) {} });
process.on('uncaughtException', e => log('EXCEPCION', e && e.stack || e));
process.on('unhandledRejection', e => log('RECHAZO', e && e.stack || e));

// ---------- carpetas por chat ----------
let chatsMap = {}; try { chatsMap = JSON.parse(fs.readFileSync(F.chats, 'utf8')); } catch (e) {}
function carpetaDe(id, titulo) {
  if (chatsMap[id]) return chatsMap[id].carpeta;
  let base = norm(titulo || id).replace(/[^a-z0-9 _-]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'chat';
  if (Object.values(chatsMap).some(c => c.carpeta === base)) base += '_' + id.split('@')[0].slice(-6);
  chatsMap[id] = { carpeta: base, titulo }; fs.writeFileSync(F.chats, JSON.stringify(chatsMap, null, 1));
  fs.mkdirSync(path.join(ARCH, base, 'media'), { recursive: true });
  return base;
}
const escribir = (carpeta, fecha, obj) => fs.appendFileSync(path.join(ARCH, carpeta, fecha + '.jsonl'), JSON.stringify(obj) + '\n');

// ---------- ids ya archivados (para no duplicar tras reiniciar / poner al día) ----------
const vistos = new Set();
(function cargarVistos() {
  const desde = fechaDe(Date.now() / 1000 - 5 * 86400);
  for (const c of fs.readdirSync(ARCH, { withFileTypes: true })) {
    if (!c.isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(ARCH, c.name))) {
      if (!/^\d{4}-\d\d-\d\d\.jsonl$/.test(f) || f.slice(0, 10) < desde) continue;
      for (const l of fs.readFileSync(path.join(ARCH, c.name, f), 'utf8').split('\n')) { if (!l) continue; try { const r = JSON.parse(l); if (r.id && !r.ref) vistos.add(r.id); } catch (e) {} }
    }
  }
})();

// ---------- alertas ----------
function alerta(r, via, texto, extra) {
  const q = r.cita ? ` | cita${r.cita.de_lyra ? ' (de Lyra)' : ''}${r.cita.autor && !r.cita.de_lyra ? ' de ' + r.cita.autor : ''}: "${clip(r.cita.texto, 160)}"` : '';
  const l = `[LYRA] MENCION chat="${r.chat}" chat_id=${r.chat_id} msg=${r.id} de="${r.autor}" hora=${r.hora.slice(0, 5)} tipo=${r.tipo} via=${via}${extra || ''} :: ${clip(texto, 320)}${q}`.replace(/[\r\n]+/g, ' ');
  try { fs.appendFileSync(F.alertas, l + '\n'); } catch (e) {}
  console.log(l); log('ALERTA', l);
}

// ruta del medio solo si el archivo existe; si no, lo dice (así Lyra no cita un archivo que no se descargó)
function medioInfo(st) {
  const p = path.join(ARCH, st.carpeta, st.r.media);
  return fs.existsSync(p) ? ` medio=${p}` : ' medio=NO_DESCARGADO';
}

// evento por CADA mensaje recibido (bitácora en tiempo real): lo lee el Monitor de la sesión de Lyra. despierta=SI si además hay que responder.
function mensajeEvento(st) {
  const r = st.r; let texto = st.o.texto || '';
  if (st.transcripcion) texto = (texto ? texto + ' ' : '') + '[audio] ' + st.transcripcion;
  if (st.docTexto) texto += ' [doc] ' + st.docTexto;
  if (!texto && r.aviso) texto = `[aviso grupo: ${r.aviso.subtipo} ${(r.aviso.a || []).join(', ')}]`;
  let extra = '';
  if (r.media) extra += medioInfo(st);
  if (st.sidecar) extra += ` texto_doc=${st.sidecar}`;
  const q = r.cita ? ` | cita${r.cita.autor ? ' de ' + r.cita.autor : ''}: "${clip(r.cita.texto, 120)}"` : '';
  const l = `[MSG] chat="${r.chat}" chat_id=${r.chat_id} msg=${r.id} de="${r.autor}" hora=${r.hora.slice(0, 5)} tipo=${r.tipo} despierta=${st.via ? 'SI(' + st.via + ')' : 'NO'}${extra} :: ${clip(texto, 500)}${q}`.replace(/[\r\n]+/g, ' ');
  try { fs.appendFileSync(F.mensajes, l + '\n'); } catch (e) {}
}

// ---------- conexión CDP ----------
let ws = null, idc = 0; const pend = new Map();
const cdp = (method, params) => new Promise((res, rej) => {
  if (!ws || ws.readyState !== 1) return rej(new Error('sin conexión'));
  const i = ++idc; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params: params || {} }));
});
const evalPage = async expr => { const r = await cdp('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description || 'eval').split('\n')[0]); return r.result.value; };

// ---------- cola de trabajos pesados (audio, documentos): uno a la vez ----------
const cola = []; let ocupado = false;
function encolar(t, urgente) { urgente ? cola.unshift(t) : cola.push(t); correr(); }
async function correr() {
  if (ocupado) return; ocupado = true;
  while (cola.length) { const t = cola.shift(); try { await t(); } catch (e) { log('ERROR cola', e && e.stack || e); } }
  ocupado = false;
}
function py(args, ms) {
  return new Promise(res => {
    const p = spawn('python', ['-I', ...args], { windowsHide: true, cwd: BASE }); let out = '', err = '';
    try { os.setPriority(p.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch (e) {}   // el CPU suele estar al 100% por los Chrome: que la transcripción no quede atrás
    const to = setTimeout(() => { try { p.kill(); } catch (e) {} }, ms || 600000);
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.on('close', code => { clearTimeout(to); res({ code, out: out.trim(), err: err.trim() }); });
    p.on('error', e => { clearTimeout(to); res({ code: -1, out: '', err: String(e) }); });
  });
}

// ---------- mensajes ----------
const estado = { desde: new Date().toISOString(), conectado: false, mensajes: 0, ultimo: null, alertas: 0 };
const guardarEstado = () => { try { fs.writeFileSync(F.estado, JSON.stringify(Object.assign({ pid: process.pid, puerto: PORT }, estado), null, 1)); } catch (e) {} };
const porMensaje = new Map(); // id -> estado de lo pendiente (medio / transcripción / documento)

const EXT_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/webm': 'webm', 'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx', 'application/msword': 'doc', 'application/vnd.ms-excel': 'xls', 'application/vnd.ms-powerpoint': 'ppt', 'text/plain': 'txt', 'text/csv': 'csv' };
function nombreMedio(r, o, carpeta) {
  const mime = (o.media.mime || '').split(';')[0].trim().toLowerCase();
  let ext = path.extname(o.media.nombre || '').slice(1).toLowerCase() || EXT_MIME[mime] || (mime.split('/')[1] || 'bin').replace(/[^a-z0-9]/g, '').slice(0, 5);
  // id = fromMe_chat_CLAVE[_autor]: en grupos el último trozo es el autor (se repetía y las fotos se pisaban); usar la CLAVE del mensaje
  const partes = o.id.split('_'); const corto = (partes[2] || partes.slice(-1)[0]).replace(/[^A-Za-z0-9]/g, '').slice(-8) || String(o.ts);
  const base = o.media.nombre ? '_' + norm(path.basename(o.media.nombre, path.extname(o.media.nombre))).replace(/[^a-z0-9]+/g, '_').slice(0, 40) : '';
  let rel = `media/${r.fecha}_${r.hora.replace(/:/g, '')}_${o.tipo}${base}_${corto}.${ext}`;
  try { for (let i = 2; carpeta && fs.existsSync(path.join(ARCH, carpeta, rel)) && i < 50; i++) rel = rel.replace(/(_\d+)?\.([a-z0-9]+)$/, `_${i}.$2`); } catch (e) {}
  return rel;
}

function onMsg(o) {
  if (vistos.has(o.id)) return; vistos.add(o.id);
  const fecha = fechaDe(o.ts), hora = horaDe(o.ts), carpeta = o.autochat ? '_pruebas' : carpetaDe(o.chat_id, o.chat); // el chat de Lyra consigo misma es solo de pruebas: no entra al índice
  if (o.autochat) fs.mkdirSync(path.join(ARCH, '_pruebas', 'media'), { recursive: true });
  const r = { hora, ts: o.ts, fecha, autor: o.autor, autor_id: o.autor_id, tel: o.tel || undefined, tipo: o.tipo, texto: o.texto, id: o.id, cita: o.cita || null, chat: o.chat, chat_id: o.chat_id };
  for (const k of ['loc', 'vcard', 'encuesta', 'aviso']) if (o[k]) r[k] = o[k];
  if (o.media) { r.mime = o.media.mime; if (o.media.dur) r.dur = o.media.dur; if (o.media.nombre) r.nombre = o.media.nombre; if (o.media.size) r.bytes = o.media.size; r.media = nombreMedio(r, o, carpeta); }
  if (o.mencion) r.mencion = o.via;
  escribir(carpeta, fecha, r);
  estado.mensajes++; estado.ultimo = { chat: o.chat, hora, autor: o.autor, tipo: o.tipo }; guardarEstado();
  log('MSG', o.chat, '|', o.autor, '|', o.tipo, '|', clip(o.texto, 80));

  // ¿despierta a Lyra?
  let via = o.mencion ? o.via : '';
  // 7/11 (the owner: «responde cualquier duda de los candidatos»): usuarios_extra.json se relee aquí en cada mensaje, así una persona nueva
  // despierta a Lyra sin recargar la pestaña (la lista inyectada en pagina.js solo cambia al recargar la página)
  if (!via && !o.fromMe && /@(lid|c\.us)$/.test(String(o.chat_id || ''))) {
    try {
      const ids = new Set(JSON.parse(fs.readFileSync(path.join(BASE, 'usuarios_extra.json'), 'utf8')).usuarios.flatMap(u => u.ids.map(String)));
      if (ids.has(String(o.chat_id).split('@')[0])) via = 'privado';
    } catch (e) { log('EXTRA-ERROR', e.message); }
  }
  if (!via && o.autochat && o.fromMe && /^\s*prueba\b/i.test(o.texto) && RE_LYRA.test(norm(o.texto))) via = 'prueba'; // chat de Lyra consigo misma (pruebas)
  const reciente = Date.now() / 1000 - o.ts <= VENTANA_ALERTA_S;
  const st = { r, o, carpeta, via, reciente, notificado: false, transcripcion: '', docTexto: '' };
  porMensaje.set(o.id, st);
  const esAudio = o.media && (o.tipo === 'ptt' || o.tipo === 'audio' || o.tipo === 'video') && (!o.fromMe || o.autochat);   // video: se transcribe su pista de audio (ffmpeg la extrae)
  if (o.media) { st.espera = new Set(['medio']); if (esAudio) st.espera.add('audio'); }
  if (o.media) {
    evalPage(`window.__lyraBaja(${JSON.stringify(o.id)})`).catch(e => medioError(o.id, e.message));
    setTimeout(() => { const s = porMensaje.get(o.id); if (s && !s.notificado) { log('TIEMPO ESPERA', o.id); cierre(s, true); } }, 180000 + (esAudio ? 420000 : 0));
  }
  if (!o.media) cierre(st);
}

function cierre(st, forzar) {
  if (st.notificado) return;
  if (!forzar && st.espera && st.espera.size) return;
  st.notificado = true; porMensaje.delete(st.o.id);
  if (!st.reciente) return;
  if (st.cez) return;   // acta cifrada para la central: no despierta a Lyra ni va a MENSAJES.log
  if (!st.o.fromMe && !st.o.autochat) mensajeEvento(st);
  if (st.o.fromMe && !(st.o.autochat && (st.via === 'prueba' || st.transcripcion))) return;
  let via = st.via, texto = st.o.texto;
  if (st.transcripcion) { texto = (texto ? texto + ' ' : '') + '[audio] ' + st.transcripcion; if (!via && RE_LYRA.test(norm(st.transcripcion)) && (!st.o.grupo || st.o.chat_id === 'YOUR_CHAT_ID@g.us')) via = 'audio'; }   // 5/11: en grupos de community solo lee
  if (!via) return;
  if (st.docTexto) texto += ' [doc] ' + st.docTexto;
  let extra = '';
  if (st.r.media) extra = medioInfo(st);
  if (st.sidecar) extra += ` texto_doc=${st.sidecar}`;
  estado.alertas++; guardarEstado();
  alerta(st.r, via, texto, extra);
}

function medioError(id, err) {
  const st = porMensaje.get(id); log('MEDIO-ERROR', id, err);
  if (!st) return;
  escribir(st.carpeta, st.r.fecha, { ref: st.o.id, tipo: '_error_medio', error: err, hora: horaDe(Date.now() / 1000) });
  if (st.espera) st.espera.clear(); cierre(st);
}

async function guardarMedio(id) {
  const st = porMensaje.get(id); if (!st) { try { await evalPage(`window.__lyraSoltar(${JSON.stringify(id)})`); } catch (e) {} return; }
  const dest = path.join(ARCH, st.carpeta, st.r.media); const fd = fs.openSync(dest, 'w'); const CH = 3 * 1024 * 1024; let off = 0, total = 0;
  try {
    for (;;) {
      const b64 = await evalPage(`window.__lyraLeer(${JSON.stringify(id)}, ${off}, ${CH})`);
      if (b64 === null) throw new Error('el medio ya no está en la página');
      if (!b64) break;
      const buf = Buffer.from(b64, 'base64'); fs.writeSync(fd, buf); off += CH; total += buf.length; if (buf.length < CH) break;
    }
  } catch (e) { fs.closeSync(fd); return medioError(id, 'jalar: ' + e.message); }
  fs.closeSync(fd); try { await evalPage(`window.__lyraSoltar(${JSON.stringify(id)})`); } catch (e) {}
  log('MEDIO', dest, total);
  st.espera && st.espera.delete('medio');
  const o = st.o, urgente = !!st.via && !o.fromMe;
  // 24/11 Control electoral: actas cifradas (.cez) de los delegados → copia atómica a la entrada de la central. No se contestan, no se marcan
  // leídas ni pasan a la IA: solo la central las abre.
  if (o.tipo === 'document' && /\.cez$/i.test(String(o.media && o.media.nombre || ''))) {
    st.cez = true;
    try {
      // destino en cez_destino.txt (se relee en cada acta: cambiar de prueba a oficial sin reiniciar). Por defecto: entrada_prueba
      let ENT = './inbox';
      try { const d = fs.readFileSync(path.join(BASE, 'cez_destino.txt'), 'utf8').trim(); if (d) ENT = d; } catch (e) {}
      fs.mkdirSync(ENT, { recursive: true });
      const num = String(o.tel || (/@c\.us$/.test(String(o.autor_id || o.chat_id)) ? String(o.autor_id || o.chat_id).split('@')[0] : '')).replace(/\D/g, '');
      const orig = path.basename(String(o.media.nombre)).replace(/[\\/:*?"<>|]/g, '_');
      const fin = path.join(ENT, (num ? num + '__' : '') + orig);
      fs.copyFileSync(dest, fin + '.part'); fs.renameSync(fin + '.part', fin);
      log('CEZ', fin);
    } catch (e) { log('CEZ-ERROR', id, e.message); }
    return cierre(st);
  }
  const ext = path.extname(dest).toLowerCase();
  if (st.espera && st.espera.has('audio')) {
    encolar(async () => {
      const t0 = Date.now(); const x = await py([path.join(BASE, 'transcribir.py'), dest], 900000); let txt = '';
      try { txt = JSON.parse(x.out.split('\n').pop()).texto || ''; } catch (e) { log('TRANSCRIBIR-ERROR', id, x.code, x.err.slice(-300)); }
      log('TRANSCRITO', id, Math.round((Date.now() - t0) / 1000) + 's', clip(txt, 80));
      st.transcripcion = txt;
      escribir(st.carpeta, st.r.fecha, { ref: o.id, tipo: 'transcripcion', texto: txt, hora: horaDe(Date.now() / 1000), chat: st.r.chat, chat_id: st.r.chat_id });
      st.espera.delete('audio'); cierre(st);
    }, urgente);
  } else if (o.tipo === 'document' && EXT_DOC.has(ext)) {
    st.espera.add('doc');
    encolar(async () => {
      const side = dest + '.txt'; const x = await py([path.join(BASE, 'extraer.py'), dest, side], 300000); let meta = {};
      try { meta = JSON.parse(x.out.split('\n').pop()); } catch (e) { log('EXTRAER-ERROR', id, x.code, x.err.slice(-300)); }
      if (meta.chars) { st.sidecar = side; try { st.docTexto = clip(fs.readFileSync(side, 'utf8'), 400); } catch (e) {} }
      escribir(st.carpeta, st.r.fecha, { ref: o.id, tipo: 'doc_texto', archivo: st.r.media, texto_archivo: meta.chars ? st.r.media + '.txt' : '', chars: meta.chars || 0, paginas: meta.paginas || null, nota: meta.nota || '', hora: horaDe(Date.now() / 1000), chat: st.r.chat, chat_id: st.r.chat_id });
      st.espera.delete('doc'); cierre(st);
    }, urgente);
    st.espera.delete('medio'); return;
  }
  cierre(st);
}

// mensaje eliminado para todos: deja constancia (el original ya está archivado) y avisa por MENSAJES.log
function onRevocado(e) {
  if (e.autochat || e.fromMe) return;
  const carpeta = carpetaDe(e.chat_id, e.chat), fecha = fechaDe(e.ts), hora = horaDe(e.ts);
  let orig = null;
  for (const f of [fecha, fechaDe(e.ts - 86400)]) {
    try { for (const l of fs.readFileSync(path.join(ARCH, carpeta, f + '.jsonl'), 'utf8').split('\n')) { if (!l) continue; try { const r = JSON.parse(l); if (r.id === e.id) { orig = r; break; } } catch (x) {} } } catch (x) {}
    if (orig) break;
  }
  escribir(carpeta, fecha, { ref: e.id, tipo: '_revocado', hora, por: e.por || '', chat: e.chat, chat_id: e.chat_id });
  const txt = orig ? clip(orig.texto || '[' + orig.tipo + ']', 300) : '(no estaba archivado)';
  const l = `[MSG] chat="${e.chat}" chat_id=${e.chat_id} msg=${e.id} de="${orig ? orig.autor : e.autor}" hora=${hora.slice(0, 5)} tipo=revocado despierta=NO :: [eliminado ${e.por || ''}] ${txt}`.replace(/[\r\n]+/g, ' ');
  try { fs.appendFileSync(F.mensajes, l + '\n'); } catch (x) {}
  log('REVOCADO', l);
}

// reacción, voto de encuesta o llamada entrante (v10): se archiva en el chat y avisa por MENSAJES.log; nunca despierta para responder
function onExtra(e) {
  if (vistos.has(e.ev + e.id)) return; vistos.add(e.ev + e.id);
  const carpeta = carpetaDe(e.chat_id, e.chat), fecha = fechaDe(e.ts), hora = horaDe(e.ts);
  const r = { hora, ts: e.ts, fecha, autor: e.autor, autor_id: e.autor_id, tipo: e.ev, id: e.id, chat: e.chat, chat_id: e.chat_id };
  let txt = '';
  if (e.ev === 'reaccion') { Object.assign(r, { emoji: e.emoji, ref: e.padre, ref_de_lyra: e.padre_de_lyra }); txt = (e.emoji ? 'reaccionó ' + e.emoji : 'quitó su reacción') + (e.padre_de_lyra ? ' a un mensaje de Lyra' : '') + ' :: «' + clip(e.padre_texto, 120) + '»'; }
  else if (e.ev === 'voto') { Object.assign(r, { opciones: e.opciones, ref: e.padre }); txt = 'votó ' + (e.opciones.length ? e.opciones.join(' + ') : '(retiró su voto)') + ' en «' + clip(e.padre_texto, 120) + '»'; }
  else if (e.ev === 'editado') { Object.assign(r, { ref: e.ref, texto_nuevo: e.texto }); txt = 'editó su mensaje → «' + clip(e.texto, 300) + '»'; }
  else if (e.ev === 'llamada') { Object.assign(r, { video: e.video, grupo: e.grupo }); txt = 'llamó a Lyra' + (e.video ? ' (video)' : '') + (e.grupo ? ' (grupal)' : '') + ' — Lyra no contesta llamadas'; }
  r.texto = txt; escribir(carpeta, fecha, r);
  const l = `[MSG] chat="${e.chat}" chat_id=${e.chat_id} msg=${e.id} de="${e.autor}" hora=${hora.slice(0, 5)} tipo=${e.ev} despierta=NO :: ${txt}`.replace(/[\r\n]+/g, ' ');
  try { fs.appendFileSync(F.mensajes, l + '\n'); } catch (x) {}
  log(e.ev.toUpperCase(), l);
}

function evento(e) {
  switch (e.ev) {
    case 'msg': return onMsg(e);
    case 'revocado': return onRevocado(e);
    case 'reaccion': case 'voto': case 'llamada': case 'editado': return onExtra(e);
    case 'media': return void guardarMedio(e.id);
    case 'media-error': return medioError(e.id, e.err);
    case 'media-omitido': { const st = porMensaje.get(e.id); log('MEDIO-OMITIDO', e.id, e.size); if (st) { escribir(st.carpeta, st.r.fecha, { ref: e.id, tipo: '_medio_omitido', bytes: e.size, hora: horaDe(Date.now() / 1000) }); if (st.espera) st.espera.clear(); cierre(st); } return; }
    case 'listo': log('LISTO', e.pn, e.lid); estado.conectado = true; estado.numero = e.pn; guardarEstado(); return void evalPage(`window.__lyraPonerAlDia(${PUESTA_AL_DIA_H})`).catch(er => log('PONER-AL-DIA-ERROR', er.message));
    case 'error': return log('ERROR-PAGINA', e.donde, e.err);
  }
}

// ---------- ciclo de conexión (reconecta solo si se cae; sin sondeo de mensajes) ----------
let espera = 2000;
async function conectar() {
  let tab;
  try {
    const t = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
    tab = t.find(x => x.type === 'page' && /web\.whatsapp\.com/.test(x.url));
    if (!tab) throw new Error('no hay pestaña de WhatsApp Web en el puerto ' + PORT);
  } catch (e) { log('ESPERANDO', e.message); estado.conectado = false; guardarEstado(); setTimeout(conectar, espera = Math.min(espera * 1.5, 30000)); return; }
  ws = new WebSocket(tab.webSocketDebuggerUrl, { maxPayload: 512 * 1024 * 1024 });
  ws.on('message', m => {
    const d = JSON.parse(m);
    if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(JSON.stringify(d.error))) : p.res(d.result); return; }
    if (d.method === 'Runtime.bindingCalled' && d.params.name === 'lyraEvt') { try { evento(JSON.parse(d.params.payload)); } catch (e) { log('EVENTO-ERROR', e.stack || e); } }
  });
  ws.on('close', () => { log('CERRADO ws'); estado.conectado = false; guardarEstado(); for (const p of pend.values()) p.rej(new Error('cerrado')); pend.clear(); setTimeout(conectar, 3000); });
  ws.on('error', e => log('WS-ERROR', e.message));
  ws.on('open', async () => {
    espera = 2000;
    try {
      const src = fs.readFileSync(path.join(BASE, 'pagina.js'), 'utf8').replace(/__MAXMB__/g, String(MAX_MB)).replace(/__EXTRA__/g, (() => { try { return JSON.stringify(JSON.parse(fs.readFileSync(path.join(BASE, 'usuarios_extra.json'), 'utf8')).usuarios.flatMap(u => u.ids)); } catch (e) { return '[]'; } })());
      await cdp('Runtime.enable'); await cdp('Page.enable');
      await cdp('Runtime.addBinding', { name: 'lyraEvt' });
      await cdp('Page.addScriptToEvaluateOnNewDocument', { source: src });
      const r = await evalPage(src); log('INYECTADO', r);
      if (r === 'ya-listo') evalPage('window.__lyraListo()').catch(() => {});
    } catch (e) { log('INYECCION-ERROR', e.message); try { ws.close(); } catch (x) {} }
  });
}
log('INICIO pid', process.pid, 'puerto', PORT); guardarEstado(); conectar();
