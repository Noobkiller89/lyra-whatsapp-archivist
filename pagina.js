// Se inyecta en la pestaña de WhatsApp Web (perfil "lyra", puerto 9222) desde vigilante.js. NO toca la interfaz: solo escucha el evento
// "mensaje agregado" del almacén interno y avisa a node por el binding window.lyraEvt. __MAXMB__ lo sustituye vigilante.js.
(() => {
  if (window.top !== window) return 'iframe';
  if (window.__lyraV === 15) return window.__lyraReady ? 'ya-listo' : 'ya';
  window.__lyraV = 15;
  window.__lyraM = window.__lyraM || {};
  const MAXB = __MAXMB__ * 1024 * 1024;
  const MEDIA = new Set(['image', 'video', 'audio', 'ptt', 'document', 'sticker']);
  const IGNORAR = new Set(['e2e_notification', 'protocol', 'notification_template', 'call_log', 'ciphertext', 'revoked']);
  const send = o => { try { window.lyraEvt(JSON.stringify(o)); } catch (e) {} };
  const intento = () => {
    let R, C, MeU, pn, lid;
    try {
      R = n => window.require(n); C = R('WAWebCollections'); MeU = R('WAWebUserPrefsMeUser');
      pn = MeU.getMaybeMePnUser();
      if (!pn || !C.Msg || !C.Chat) return false;
      try { lid = MeU.getMaybeMeLidUser(); } catch (e) {}
    } catch (e) { return false; }
    const mine = new Set([pn.user, lid && lid.user].filter(Boolean));
    const ser = j => !j ? '' : (j._serialized || String(j));
    const user = j => !j ? '' : (j.user ? String(j.user) : String(j).split('@')[0].split(':')[0]);
    const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const RE = /(^|[^a-z0-9])@?l[iy]ra([^a-z0-9]|$)/;
    // su número escrito en el texto, en cualquier formato (09XXXXXXXX, +593 96 328 9504, 96-328-9504…), sin confundirlo con números más largos
    const RE_NUM = new RegExp('(^|[^0-9])(?:\\+?593[\\s.\\-]*|0)?' + String(pn.user).slice(-9).split('').join('[\\s.\\-]*') + '(?![0-9])');
    const contacto = j => { try { return C.Contact.get(ser(j)); } catch (e) { return null; } };
    const nombre = j => { if (mine.has(user(j))) return 'Lyra'; const c = contacto(j); return (c && (c.name || c.pushname || c.shortName || c.formattedName)) || user(j); };
    const tel = j => { const c = contacto(j); const ph = c && c.phoneNumber; if (ph) return user(ph); return /@c\.us$/.test(ser(j)) ? user(j) : ''; };

    const CERRADO = 'YOUR_CHAT_ID@g.us';   // «Grupo cerrado Campaña AccountA»: el único grupo donde Lyra habla
    let miembros = null, miembrosT = 0;
    const esMiembro = j => {
      if (!miembros || Date.now() - miembrosT > 60000) {
        miembros = new Set(); miembrosT = Date.now();
        try {
          C.Chat.getModelsArray().filter(c => ser(c.id) === CERRADO).forEach(c => {   // 5/11: solo el grupo cerrado da membresía (Lyra entra a los grupos de community solo a leer)   // isGroup no existe en esta versión de WhatsApp Web (bug 31/10)
            const ps = c.groupMetadata && c.groupMetadata.participants; const arr = ps ? (ps.getModelsArray ? ps.getModelsArray() : ps._models || []) : [];
            arr.forEach(p => { miembros.add(user(p.id)); const k = contacto(p.id); if (k && k.phoneNumber) miembros.add(user(k.phoneNumber)); });
          });
        } catch (e) {}
        (__EXTRA__).forEach(u => miembros.add(String(u)));   // usuarios_extra.json (the owner 3/11)
        mine.forEach(u => miembros.delete(u));
      }
      const k = contacto(j);
      return miembros.has(user(j)) || !!(k && k.phoneNumber && miembros.has(user(k.phoneNumber)));
    };

    const handle = m => {
      try {
        if (!m || !m.id || IGNORAR.has(m.type)) return;
        const type = m.type, fromMe = !!m.id.fromMe, chatId = ser(m.id.remote);
        const esEstado = chatId === 'status@broadcast';   // estados (historias) de los contactos: se archivan, nunca despiertan
        if (esEstado && fromMe) return;
        const chat = esEstado ? { formattedTitle: 'Estados' } : C.Chat.get(chatId);
        const autorJid = fromMe ? pn : (m.author || m.from);
        let txt = type === 'chat' ? (m.body || '') : (m.caption || '');
        if (type === 'poll_creation') txt = '[encuesta] ' + (m.pollName || '') + ' — opciones: ' + (m.pollOptions || []).map(x => x.name).join(' / ');
        if (type === 'location') txt = '[ubicación] ' + (m.loc || '') + ' https://maps.google.com/?q=' + m.lat + ',' + m.lng;
        if ((type === 'vcard' || type === 'multi_vcard') && !txt) txt = '[contacto] ' + String(m.vcardFormattedName || m.body || '').replace(/\s+/g, ' ').slice(0, 200);
        const mj = (m.mentionedJidList || []).map(ser);
        // @números -> @nombres (legible)
        mj.forEach(j => { const u = user(j); txt = txt.split('@' + u).join('@' + nombre(j)); });
        const o = {
          ev: 'msg', id: ser(m.id), ts: m.t, tipo: type, fromMe,
          chat_id: chatId, chat: chat ? (chat.formattedTitle || chat.name || chatId) : chatId, grupo: !!(chat && chat.isGroup) || /@g\.us$/.test(chatId),
          autor: fromMe ? 'Lyra' : nombre(autorJid), autor_id: ser(autorJid), tel: tel(autorJid),
          texto: txt, autochat: mine.has(user(m.id.remote)),
        };
        if (type === 'location') o.loc = { lat: m.lat, lng: m.lng, lugar: m.loc || '' };
        if (type === 'vcard' || type === 'multi_vcard') o.vcard = String(m.body || '').slice(0, 2000);
        if (type === 'poll_creation') o.encuesta = { pregunta: m.pollName, opciones: (m.pollOptions || []).map(x => x.name) };
        if (type === 'gp2') o.aviso = { subtipo: m.subtype, a: (m.recipients || []).map(j => nombre(j)) };
        if (MEDIA.has(type)) o.media = { mime: m.mimetype || '', nombre: m.filename || '', size: m.size || 0, dur: m.duration || 0, gif: !!m.isGif };
        // cita
        if (m.quotedStanzaID) {
          let q = null; try { q = typeof m.quotedMsgObj === 'function' ? m.quotedMsgObj() : (m.quotedMsg || null); } catch (e) {}
          const qp = m.quotedParticipant || (q && (q.author || q.from)) || null;
          const qt = q ? ((q.type === 'chat' ? q.body : q.caption) || '') : '';
          o.cita = { id: m.quotedStanzaID, de_lyra: !!qp && mine.has(user(qp)), autor: qp ? nombre(qp) : '', tipo: q ? q.type : '', texto: String(qt).slice(0, 600) };
          if (!o.cita.de_lyra && !qp && q && q.id && q.id.fromMe) o.cita.de_lyra = true;
        }
        const porArroba = mj.some(j => mine.has(user(j)));
        const porNombre = RE.test(norm(m.type === 'chat' ? m.body : m.caption));
        const porNumero = RE_NUM.test(String((m.type === 'chat' ? m.body : m.caption) || ''));
        const porCita = !!(o.cita && o.cita.de_lyra);
        const privado = !fromMe && !o.grupo && !o.autochat && /@(lid|c\.us)$/.test(chatId);
        o.miembro = privado ? esMiembro(autorJid) : undefined;
        const porPrivado = privado && o.miembro;      // un miembro del grupo cerrado le escribe al privado: se le atiende
        o.mencion = !fromMe && !esEstado && (!o.grupo || chatId === CERRADO) && (porArroba || porNombre || porNumero || porCita || porPrivado);
        if (esEstado) o.estado = true;
        o.via = porArroba ? 'arroba' : (porCita ? 'respuesta' : (porNombre ? 'nombre' : (porNumero ? 'numero' : (porPrivado ? 'privado' : ''))));
        send(o);
      } catch (e) { send({ ev: 'error', donde: 'handle', err: String(e && e.message || e).slice(0, 300) }); }
    };

    if (window.__lyraH) { try { C.Msg.off('add', window.__lyraH.add); C.Msg.off('change:type', window.__lyraH.ct); } catch (e) {} }   // versión anterior inyectada: la quita
    const revocados = new Set();
    const revocado = m => {   // mensaje eliminado para todos: el original ya está archivado; avisa quién y cuándo
      try {
        if (!m || !m.id) return;
        // el WhatsApp actual crea un mensaje "revoked" nuevo; el original viene en protocolMessageKey (v13)
        const pk = m.protocolMessageKey, id = pk && pk.id ? (pk._serialized || `${!!pk.fromMe}_${ser(pk.remote)}_${pk.id}`) : ser(m.id);
        if (revocados.has(id)) return; revocados.add(id);
        const chatId = ser(m.id.remote); if (chatId === 'status@broadcast') return;
        const fromMe = !!m.id.fromMe, autorJid = fromMe ? pn : (m.author || m.from), chat = C.Chat.get(chatId);
        send({ ev: 'revocado', id, ts: Math.floor(Date.now() / 1000), fromMe, chat_id: chatId, chat: chat ? (chat.formattedTitle || chat.name || chatId) : chatId, autor: fromMe ? 'Lyra' : nombre(autorJid), por: m.subtype || '', autochat: mine.has(user(m.id.remote)) });
      } catch (e) {}
    };
    const ct = m => { try { if (m.type === 'revoked') revocado(m); else if (m.type !== 'ciphertext') handle(m); } catch (e) {} };
    window.__lyraH = { add: handle, ct };
    C.Msg.on('add', handle);
    C.Msg.on('change:type', ct);

    // ---- reacciones, votos de encuesta y llamadas (v10, the owner 31/10). Solo eventos recientes: al cargar, WhatsApp re-sincroniza lo viejo ----
    const reciente = s => s && Date.now() / 1000 - s < 600;
    const padre = k => { const id = ser(k); let p = null; try { p = C.Msg.get(id); } catch (e) {} return { id, p }; };
    const resumen = p => p ? String((p.type === 'chat' ? p.body : (p.caption || p.pollName || '[' + p.type + ']')) || '').slice(0, 200) : '';
    const tituloChat = id => { const c = C.Chat.get(id); return c ? (c.formattedTitle || c.name || id) : id; };
    const envolver = (mod, nombreMod, fn) => {   // envuelve bulkUpsert sin perder el original (re-inyección segura)
      try {
        const t = R(mod)[nombreMod]; window.__lyraOrig = window.__lyraOrig || {};
        const og = window.__lyraOrig[mod] || t.bulkUpsert; window.__lyraOrig[mod] = og;
        t.bulkUpsert = function (...a) { try { (a[0] || []).forEach(fn); } catch (e) { send({ ev: 'error', donde: mod, err: String(e && e.message || e).slice(0, 300) }); } return og.apply(this, a); };
      } catch (e) { send({ ev: 'error', donde: 'envolver ' + mod, err: String(e && e.message || e).slice(0, 300) }); }
    };
    envolver('WAWebAddonReactionTableMode', 'reactionTableMode', r => {
      const ts = (r.reactionTimestamp || r.timestamp || 0) / 1000, aut = r.author || r.from;
      if (!reciente(ts) || (r.id && r.id.fromMe) || mine.has(user(aut))) return;
      const { id, p } = padre(r.reactionParentKey || r.parentMsgKey); const chatId = p ? ser(p.id.remote) : '';
      if (!chatId || chatId === 'status@broadcast') return;
      send({ ev: 'reaccion', id: ser(r.id), ts: Math.floor(ts), chat_id: chatId, chat: tituloChat(chatId), autor: nombre(aut), autor_id: ser(aut), emoji: r.reactionText || '', padre: id, padre_de_lyra: !!(p && p.id.fromMe), padre_texto: resumen(p) });
    });
    envolver('WAWebAddonPollVoteTableMode', 'pollVoteTableMode', v => {
      const ts = (v.senderTimestampMs || v.t * 1000 || 0) / 1000, aut = v.author || v.sender || v.from;
      if (!reciente(ts) || (v.id && v.id.fromMe) || mine.has(user(aut))) return;
      const { id, p } = padre(v.pollUpdateParentKey || v.parentMsgKey); const chatId = p ? ser(p.id.remote) : '';
      if (!chatId) return;
      const ops = (p && p.pollOptions) || [], sel = (v.selectedOptionLocalIds || []).map(n => (ops.find(o => o.localId === n) || {}).name || String(n));
      send({ ev: 'voto', id: ser(v.id), ts: Math.floor(ts), chat_id: chatId, chat: tituloChat(chatId), autor: nombre(aut), autor_id: ser(aut), opciones: sel, padre: id, padre_texto: resumen(p) });
    });
    // mensaje editado (v11): WhatsApp cambia el body del mismo mensaje y marca latestEditMsgKey
    if (window.__lyraEd) { try { C.Msg.off('change:body', window.__lyraEd); } catch (e) {} }
    window.__lyraEd = m => {
      try {
        if (!m || !m.id || !m.latestEditMsgKey || m.id.fromMe) return;
        const ts = (m.latestEditSenderTimestampMs || Date.now()) / 1000; if (!reciente(ts)) return;
        const chatId = ser(m.id.remote), aut = m.author || m.from;
        send({ ev: 'editado', id: ser(m.id) + ':' + Math.floor(ts), ref: ser(m.id), ts: Math.floor(ts), chat_id: chatId, chat: tituloChat(chatId), autor: nombre(aut), autor_id: ser(aut), texto: String((m.type === 'chat' ? m.body : m.caption) || '').slice(0, 2000) });
      } catch (e) {}
    };
    C.Msg.on('change:body', window.__lyraEd);
    try {
      const CC = C.WAWebCallCollection || R('WAWebCallCollection').CallCollection;
      if (window.__lyraCall) { try { CC.off('add', window.__lyraCall); } catch (e) {} }
      window.__lyraCall = c => { try { if (c.outgoing) return; const j = c.peerJid; send({ ev: 'llamada', id: String(c.id), ts: Math.floor((c.offerTime || Date.now() / 1000)), chat_id: ser(j), chat: tituloChat(ser(j)), autor: nombre(j), autor_id: ser(j), video: !!c.isVideo, grupo: !!c.isGroup }); } catch (e) {} };
      CC.on('add', window.__lyraCall);
    } catch (e) { send({ ev: 'error', donde: 'llamadas', err: String(e && e.message || e).slice(0, 300) }); }

    const buscar = id => { let m = null; try { m = C.Msg.get(id); } catch (e) {} return m || C.Msg.getModelsArray().find(x => ser(x.id) === id); };
    window.__lyraBaja = async id => {
      try {
        const m = buscar(id); if (!m) throw new Error('mensaje no está en el almacén');
        if (MAXB && m.size && m.size > MAXB) { send({ ev: 'media-omitido', id, size: m.size }); return; }
        let blob = null;
        const b0 = m.mediaData && m.mediaData.mediaBlob;
        if (b0) blob = await b0.forceToBlob();   // ya descargado por WhatsApp (o enviado por nosotros)
        if (!blob) {                               // descarga + descifrado directos (validado 31/10 contra los servidores de WhatsApp)
          const dm = R('WAWebDownloadManager').downloadManager;
          const base = { mimetype: m.mimetype, directPath: m.directPath, encFilehash: m.encFilehash, filehash: m.filehash, mediaKey: m.mediaKey, mediaKeyTimestamp: m.mediaKeyTimestamp, signal: new AbortController().signal, downloadQpl: { addAnnotations() {}, addPoint() {}, markerEnd() {} } };
          let ab = null, ult = '';
          for (const t of [m.type, m.type === 'ptt' ? 'audio' : null].filter(Boolean)) {
            try { ab = await dm.downloadAndMaybeDecrypt(Object.assign({ type: t }, base)); if (ab && ab.byteLength) break; } catch (e) { ult = String(e && e.message || e); }
          }
          if (ab && ab.byteLength) blob = new Blob([ab], { type: m.mimetype || 'application/octet-stream' });
          else throw new Error('descarga directa falló: ' + ult);
        }
        window.__lyraM[id] = blob;
        setTimeout(() => { delete window.__lyraM[id]; }, 15 * 60 * 1000);
        send({ ev: 'media', id, size: blob.size, mime: blob.type });
      } catch (e) { send({ ev: 'media-error', id, err: String(e && e.message || e).slice(0, 300) }); }
    };
    window.__lyraLeer = async (id, off, n) => {
      const b = window.__lyraM[id]; if (!b) return null;
      const u = new Uint8Array(await b.slice(off, off + n).arrayBuffer()); let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    window.__lyraSoltar = id => { delete window.__lyraM[id]; return 1; };
    // pone al día lo que llegó mientras el vigilante estaba apagado (node descarta los ya archivados)
    window.__lyraPonerAlDia = horas => {
      const desde = Date.now() / 1000 - horas * 3600;
      C.Msg.getModelsArray().filter(m => m.t >= desde).sort((a, b) => a.t - b.t).forEach(handle);
      return 1;
    };
    window.__lyraListo = () => send({ ev: 'listo', pn: ser(pn), lid: lid ? ser(lid) : '' });
    window.__lyraReady = true;
    window.__lyraListo();
    return true;
  };
  if (!intento()) {
    let n = 0;
    const iv = setInterval(() => { n++; if (intento()) clearInterval(iv); else if (n === 90) { clearInterval(iv); setInterval(() => { if (!window.__lyraReady) intento(); }, 5000); } }, 700);
  }
  return window.__lyraReady ? 'ok' : 'espera';
})()
