// node cdpeval.js <puerto> "<expr>"   (evalúa en la pestaña de WhatsApp Web, awaitPromise)
const { createRequire } = require('module'); const WebSocket = createRequire('C:/the browser-profile manager V5/package.json')('ws');
const [port, expr] = process.argv.slice(2);
fetch(`http://127.0.0.1:${port}/json`).then(r=>r.json()).then(t=>{
  const p=t.find(x=>/web\.whatsapp\.com/.test(x.url)); const ws=new WebSocket(p.webSocketDebuggerUrl);
  ws.on('open',()=>ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:expr,returnByValue:true,awaitPromise:true}})));
  ws.on('message',m=>{const d=JSON.parse(m); if(d.id!==1)return; const r=d.result; console.log(r.exceptionDetails? 'EXC '+(r.exceptionDetails.exception&&r.exceptionDetails.exception.description||'').split('\n')[0] : (typeof r.result.value==='string'?r.result.value:JSON.stringify(r.result.value))); process.exit(0)});
});
