// Serializadores: convertem objetos do Baileys em JSON simples p/ o front.

function getText(m) {
  const msg = m.message;
  if (!msg) return '';
  if (msg.conversation) return msg.conversation;
  if (msg.extendedTextMessage && msg.extendedTextMessage.text) return msg.extendedTextMessage.text;
  if (msg.imageMessage) return '[imagem]' + (msg.imageMessage.caption ? ' ' + msg.imageMessage.caption : '');
  if (msg.videoMessage) return '[vídeo]' + (msg.videoMessage.caption ? ' ' + msg.videoMessage.caption : '');
  if (msg.documentMessage) return '[documento] ' + (msg.documentMessage.fileName || '');
  if (msg.audioMessage) return '[áudio]';
  if (msg.pttMessage) return '[áudio]';
  if (msg.stickerMessage) return '[sticker]';
  if (msg.locationMessage) return '[localização]';
  if (msg.contactsArrayMessage) return '[contato]';
  if (msg.buttonsMessage && msg.buttonsMessage.contentText) return msg.buttonsMessage.contentText;
  if (msg.listResponseMessage) return '[resposta de lista]';
  return '[mensagem]';
}

function tsToNum(ts) {
  if (ts == null) return 0;
  if (typeof ts === 'object' && typeof ts.toString === 'function') {
    const n = Number(ts.toString());
    return Number.isFinite(n) ? n : 0;
  }
  return Number(ts) || 0;
}

function serializeMessage(m) {
  if (!m) return null;
  const msg = m.message || {};
  const mediaTypes = ['imageMessage', 'videoMessage', 'audioMessage', 'stickerMessage', 'documentMessage', 'pttMessage'];
  const media = mediaTypes.find((t) => msg[t]) || null;
  return {
    id: m.key && m.key.id,
    remoteJid: m.key && m.key.remoteJid,
    fromMe: !!(m.key && m.key.fromMe),
    participant: m.key && m.key.participant,
    pushName: m.pushName || (m.key && m.key.remoteJid) || '',
    timestamp: tsToNum(m.messageTimestamp),
    text: getText(m),
    type: m.message ? Object.keys(m.message)[0] : 'unknown',
    media: media ? media.replace('Message', '').replace('ptt', 'audio') : null,
    status: m.status,
  };
}

function serializeChat(c) {
  if (!c) return null;
  return {
    jid: c.id || c.jid,
    name: c.name || c.notify || (c.id || c.jid),
    conversation: c.conversation || '',
    unreadCount: c.unreadCount || 0,
    lastMessageTimestamp: tsToNum(c.lastMessageRecvTimestamp || c.t),
    pinned: !!c.pinned,
    isGroup: !!(c.id || c.jid || '').endsWith('@g.us'),
  };
}

function serializeContact(c) {
  if (!c) return null;
  return {
    jid: c.id || c.jid,
    name: c.name || c.notify || c.id || c.jid,
    notify: c.notify || '',
  };
}

module.exports = { serializeMessage, serializeChat, serializeContact };
