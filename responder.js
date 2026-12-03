// node responder.js <chat_id> "<texto>" [--cita <msg_id>] [--archivo texto.txt] [--puerto 9222]
// Lyra responde en el chat por DENTRO de WhatsApp Web (sin teclado ni clics ni tocar la pestaña). Con --cita responde citando ese mensaje.
// Imprime {"chat","texto","cita":true|false,"ack"}.
const { createRequire } = require('module'); const WebSocket = createRequire('C:/the browser-profile manager V5/package.json')('ws');
const fs = require('fs');
const a = process.argv.slice(2); const flag = n => { const i = a.indexOf(n); if (i < 0) return null; const v = a[i + 1]; a.splice(i, 2); return v; };
const cita = flag('--cita'), archivo = flag('--archivo'), puerto = flag('--puerto') || (() => { try { return require('fs').readFileSync(require('path').join(__dirname, 'puerto.txt'), 'utf8').trim(); } catch (e) { return ''; } })() || '9222';
const chatId = a[0]; const texto = (archivo ? fs.readFileSync(archivo, 'utf8') : a[1] || '').replace(/\r/g, '').trim();
if (!chatId || !texto) { console.log(JSON.stringify({ error: 'uso: responder.js <chat_id> "<texto>" [--cita <msg_id>]' })); process.exit(1); }
const expr = `(async () => {
  const R = n => window.require(n); const C = R('WAWebCollections');
  const chat = C.Chat.get(${JSON.stringify(chatId)}); if (!chat) return JSON.stringify({ error: 'chat no encontrado' });
  // the owner 8/11: marcar como leído y los audios como escuchados antes de responder
  try { const P = R('WAWebMarkPlayedMsgAction'); for (const m of chat.msgs.getModelsArray()) if (!m.id.fromMe && /ptt|audio/.test(m.type) && P.canMarkPlayed(m)) await P.markPlayed(m); } catch (e) {}
  try { await R('WAWebUpdateUnreadChatAction').sendSeen({ chat, afterAvailable: false }); } catch (e) {}
  let q = null; const qid = ${JSON.stringify(cita)};
  if (qid) { try { q = C.Msg.get(qid); } catch (e) {} q = q || C.Msg.getModelsArray().find(x => x.id._serialized === qid); if (!q) return JSON.stringify({ error: 'mensaje a citar no encontrado' }); }
  const t = await R('WAWebSendTextMsgChatAction').sendTextMsgToChat(chat, ${JSON.stringify(texto)}, q ? { quotedMsg: q } : {});
  await new Promise(r => setTimeout(r, 1500));
  const last = chat.msgs.getModelsArray().slice().sort((x, y) => x.t - y.t).pop();
  return JSON.stringify({ chat: chat.formattedTitle, texto: (t && (t.messageSendResult || (t[1] && t[1].messageSendResult))) || 'OK', cita: !!(last && last.quotedStanzaID), ack: last && last.ack });
})()`;
fetch(`http://127.0.0.1:${puerto}/json`).then(r => r.json()).then(t => {
  const p = t.find(x => /web\.whatsapp\.com/.test(x.url)); const ws = new WebSocket(p.webSocketDebuggerUrl);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id !== 1) return; const r = d.result; console.log(r.exceptionDetails ? JSON.stringify({ error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description || 'error').split('\n')[0] }) : r.result.value); process.exit(0); });
});
setTimeout(() => { console.log(JSON.stringify({ error: 'TIMEOUT' })); process.exit(1); }, 60000);
