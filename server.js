// Servidor: Express (static) + Socket.IO (tempo real) que orquestra as sessões.
// Tudo roda em um único processo Node — ideal para uso pessoal e hospedagem gratuita.

const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { SessionManager } = require('./src/sessionManager');
const appStore = require('./src/appStore');
const webhook = require('./src/webhook');

const PORT = process.env.PORT || 3000;
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || '';

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (req, res) => res.json({ ok: true }));
// Log de inbound em JSONL (útil para conferir o que o webhook recebeu)
app.get('/api/inbox', (req, res) => {
  const fs = require('fs');
  const f = path.join(__dirname, 'data', 'inbox.jsonl');
  if (!fs.existsSync(f)) return res.json([]);
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  res.json(lines.slice(-200).reverse());
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const sm = new SessionManager({
  onEvent: (event, payload) => {
    io.emit(event, payload);
    // Webhook/CRM: mensagens recebidas (inbound) disparando integração externa
    if (event === 'message:new' && payload && payload.message && payload.message.fromMe === false) {
      webhook.notify({
        accountId: payload.id,
        from: payload.message.remoteJid,
        fromMe: false,
        text: payload.message.text,
        media: payload.message.media || null,
        timestamp: payload.message.timestamp,
        messageId: payload.message.id,
      });
    }
  },
});

function guard(socket) {
  // bloqueia comandos se a senha do dashboard não bater
  if (DASHBOARD_PASSWORD && socket.handshake.auth && socket.handshake.auth.password === DASHBOARD_PASSWORD) return true;
  if (!DASHBOARD_PASSWORD) return true;
  return false;
}

io.on('connection', (socket) => {
  if (!guard(socket)) socket.emit('auth:required');

  const run = (fn) => (...args) => {
    if (!guard(socket)) { socket.emit('auth:required'); return; }
    return fn(...args);
  };

  // estado inicial
  socket.emit('accounts:list', sm.list());
  socket.emit('app:state', appStore.getState());

  socket.on('account:create', run(async ({ name, type, phoneNumber }, cb) => {
    try {
      const id = await sm.create({ name, type, phoneNumber });
      appStore.addAccount(id, { name, type, phoneNumber });
      io.emit('accounts:list', sm.list());
      io.emit('app:state', appStore.getState());
      if (cb) cb({ ok: true, id });
    } catch (e) {
      if (cb) cb({ ok: false, error: String((e && e.message) || e) });
    }
  }));

  socket.on('account:logout', run(async ({ id }, cb) => {
    await sm.logout(id);
    appStore.removeAccount(id);
    io.emit('accounts:list', sm.list());
    io.emit('app:state', appStore.getState());
    if (cb) cb({ ok: true });
  }));

  socket.on('chat:list', run(({ id }, cb) => { if (cb) cb(sm.listChats(id)); }));
  socket.on('chat:contacts', run(({ id }, cb) => { if (cb) cb(sm.listContacts(id)); }));
  socket.on('chat:messages', run(async ({ id, jid, limit }, cb) => {
    if (cb) cb(sm.loadMessages(id, jid, limit || 50));
  }));

  socket.on('message:send', run(async ({ id, jid, text }, cb) => {
    try {
      const m = await sm.sendMessage(id, jid, text);
      if (cb) cb({ ok: true, message: m });
    } catch (e) { if (cb) cb({ ok: false, error: String((e && e.message) || e) }); }
  }));

  socket.on('message:sendMedia', run(async ({ id, jid, mediaType, base64, caption, fileName, mimetype }, cb) => {
    try {
      const b64 = String(base64 || '').replace(/^data:.*;base64,/, '');
      const buffer = Buffer.from(b64, 'base64');
      const m = await sm.sendMedia(id, jid, { mediaType, buffer, caption, fileName, mimetype });
      if (cb) cb({ ok: true, message: m });
    } catch (e) { if (cb) cb({ ok: false, error: String((e && e.message) || e) }); }
  }));

  socket.on('message:media', run(async ({ id, jid, messageId }, cb) => {
    try {
      const media = await sm.downloadMessageMedia(id, jid, messageId);
      if (!media) return cb && cb({ ok: false });
      const dataUrl = 'data:' + media.mime + ';base64,' + media.buffer.toString('base64');
      if (cb) cb({ ok: true, mime: media.mime, type: media.type, dataUrl });
    } catch (e) { if (cb) cb({ ok: false, error: String((e && e.message) || e) }); }
  }));

  socket.on('kanban:get', run(({ id }, cb) => { if (cb) cb(appStore.getKanban(id)); }));
  socket.on('kanban:move', run(({ id, jid, column, note, tags }, cb) => {
    const res = appStore.setKanbanItem(id, jid, { column, note, tags });
    io.emit('app:state', appStore.getState());
    if (cb) cb(res);
  }));
  socket.on('kanban:columns', run(({ id, columns }, cb) => {
    appStore.setColumns(id, columns);
    io.emit('app:state', appStore.getState());
    if (cb) cb(appStore.getKanban(id));
  }));

  socket.on('templates:set', run(({ id, templates }, cb) => {
    appStore.setTemplates(id, templates);
    io.emit('app:state', appStore.getState());
    if (cb) cb(appStore.getTemplates(id));
  }));

  // Agendador
  socket.on('schedule:add', run(({ id, jid, text, at }, cb) => {
    const schedId = 'sch_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    appStore.addSchedule(id, { id: schedId, jid, text, at, status: 'pending' });
    io.emit('app:state', appStore.getState());
    if (cb) cb({ ok: true, id: schedId });
  }));
  socket.on('schedule:list', run(({ id }, cb) => { if (cb) cb(appStore.getSchedules(id)); }));
  socket.on('schedule:remove', run(({ id, scheduleId }, cb) => {
    appStore.removeSchedule(id, scheduleId);
    io.emit('app:state', appStore.getState());
    if (cb) cb({ ok: true });
  }));
});

// Loop do agendador: envia mensagens cujo horário já chegou
setInterval(async () => {
  const now = Date.now();
  const all = appStore.getAllSchedules();
  for (const s of all) {
    if (s.status === 'done' || s.status === 'failed') continue;
    let when = 0;
    try { when = new Date(s.at).getTime(); } catch (e) { when = 0; }
    if (when > 0 && when <= now) {
      try {
        await sm.sendMessage(s.accountId, s.jid, s.text);
        appStore.markSchedule(s.accountId, s.id, 'done');
      } catch (e) {
        appStore.markSchedule(s.accountId, s.id, 'failed', String((e && e.message) || e));
      }
    }
  }
}, 30_000);

async function start() {
  try {
    const restored = await sm.restore(appStore.getState().accounts || {});
    if (restored.length) console.log(`Sessões restauradas: ${restored.length}`);
  } catch (error) {
    console.error('Falha ao restaurar sessões salvas:', error && error.message ? error.message : error);
  }
  server.listen(PORT, () => {
  console.log(`Dashboard WhatsApp Multi-Conta rodando em http://localhost:${PORT}`);
  if (DASHBOARD_PASSWORD) console.log('Senha do dashboard ATIVADA.');
  if (process.env.WEBHOOK_URL) console.log('Webhook de inbound ATIVADO:', process.env.WEBHOOK_URL);
  });
}

start();
