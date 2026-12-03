// node enviar_dm.js <puerto> <id de persona, ej. YOUR_CHAT_ID@lid o 5939XXXXXXXX@c.us> <texto.txt>
// Abre (en el modelo interno, sin tocar la pestaña) o crea el chat privado y envía el texto. Imprime {"chat","id","texto","ack"}.
const { createRequire } = require('module'); const WebSocket = createRequire('C:/the browser-profile manager V5/package.json')('ws');
const fs = require('fs');
const [port, wid, txtFile] = process.argv.slice(2);
const texto = fs.readFileSync(txtFile, 'utf8').replace(/\r/g, '').trim();
const expr = `(async () => {
  const R = n => window.require(n); const C = R('WAWebCollections');
  const w = R('WAWebWidFactory').createWid(${JSON.stringify(wid)});
  const r = await R('WAWebFindChatAction').findOrCreateLatestChat(w); const chat = r && (r.chat || r);
  if (!chat) return JSON.stringify({ error: 'no se pudo abrir el chat' });
  const t = await R('WAWebSendTextMsgChatAction').sendTextMsgToChat(chat, ${JSON.stringify(texto)});
  const res = (t && (t.messageSendResult || (t[1] && t[1].messageSendResult))) || 'OK';
  await new Promise(r => setTimeout(r, 2500));
  const last = chat.msgs.getModelsArray().slice().sort((a, b) => a.t - b.t).pop();
  return JSON.stringify({ chat: chat.formattedTitle, id: chat.id._serialized, texto: res, ack: last && last.ack, fromMe: last && last.id.fromMe });
})()`;
fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(t => {
  const p = t.find(x => x.type === 'page' && /web\.whatsapp\.com/.test(x.url)); const ws = new WebSocket(p.webSocketDebuggerUrl);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id !== 1) return; const r = d.result; console.log(r.exceptionDetails ? JSON.stringify({ error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description || 'error').split('\n')[0] }) : r.result.value); process.exit(0); });
});
setTimeout(() => { console.log(JSON.stringify({ error: 'TIMEOUT' })); process.exit(1); }, 60000);
