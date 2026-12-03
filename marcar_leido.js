// node marcar_leido.js <chat_id> [--puerto 9222]
// the owner 8/11: marca el chat como leído y sus audios como escuchados (por dentro de WhatsApp Web, sin tocar la pestaña).
const { createRequire } = require('module'); const WebSocket = createRequire('C:/the browser-profile manager V5/package.json')('ws');
const a = process.argv.slice(2); const i = a.indexOf('--puerto'); const puerto = i >= 0 ? a.splice(i, 2)[1] : '9222';
const chatId = a[0]; if (!chatId) { console.log(JSON.stringify({ error: 'uso: marcar_leido.js <chat_id>' })); process.exit(1); }
const expr = `(async () => {
  const R = n => window.require(n); const chat = R('WAWebCollections').Chat.get(${JSON.stringify(chatId)});
  if (!chat) return JSON.stringify({ error: 'chat no encontrado' });
  let audios = 0; try { const P = R('WAWebMarkPlayedMsgAction'); for (const m of chat.msgs.getModelsArray()) if (!m.id.fromMe && /ptt|audio/.test(m.type) && P.canMarkPlayed(m)) { await P.markPlayed(m); audios++; } } catch (e) {}
  await R('WAWebUpdateUnreadChatAction').sendSeen({ chat, afterAvailable: false });
  return JSON.stringify({ chat: chat.formattedTitle, sin_leer: chat.unreadCount, audios_escuchados: audios });
})()`;
fetch(`http://127.0.0.1:${puerto}/json`).then(r => r.json()).then(t => {
  const p = t.find(x => /web\.whatsapp\.com/.test(x.url)); const ws = new WebSocket(p.webSocketDebuggerUrl);
  ws.on('open', () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } })));
  ws.on('message', m => { const d = JSON.parse(m); if (d.id !== 1) return; const r = d.result; console.log(r.exceptionDetails ? JSON.stringify({ error: (r.exceptionDetails.exception && r.exceptionDetails.exception.description || 'error').split('\n')[0] }) : r.result.value); process.exit(0); });
});
setTimeout(() => { console.log(JSON.stringify({ error: 'TIMEOUT' })); process.exit(1); }, 30000);
