// Servidor: Express (static) + Socket.IO (tempo real) que orquestra as sessões.
// Tudo roda em um único processo Node — ideal para uso pessoal e hospedagem gratuita.

const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { SessionManager } = require('./src/sessionManager');
const appStore = require('./src/appStore');

const PORT = process.env.PORT || 3000;
const DASHBOARD_PASSWORD = process.env.DASHBOARD_PASSWORD || '';

const app = express();
app.use(express.static(path.join(__dirname, 'public')));
app.get('/healthz', (req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const sm = new SessionManager({
  onEvent: (event, payload) => {
    io.emit(event, payload);
  },
});

function guard(socket) {
  // bloqueia comandos se a senha do dashboard não bater
  if (DASHBOARD_PASSWORD && socket.handshake.auth && socket.handshake.auth.password === DASHBOARD_PASSWORD) {
    return true;
  }
  if (!DASHBOARD_PASSWORD) return true;
  return false;
}

io.on('connection', (socket) => {
  const ok = guard(socket);
  if (!ok) {
    socket.emit('auth:required');
    // ainda enviamos a lista vazia p/ o front saber que precisa de senha
  }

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

  socket.on('chat:list', run(({ id }, cb) => {
    const chats = sm.listChats(id);
    if (cb) cb(chats);
  }));

  socket.on('chat:contacts', run(({ id }, cb) => {
    const contacts = sm.listContacts(id);
    if (cb) cb(contacts);
  }));

  socket.on('chat:messages', run(async ({ id, jid, limit }, cb) => {
    const msgs = sm.loadMessages(id, jid, limit || 50);
    if (cb) cb(msgs);
  }));

  socket.on('message:send', run(async ({ id, jid, text }, cb) => {
    try {
      const m = await sm.sendMessage(id, jid, text);
      if (cb) cb({ ok: true, message: m });
    } catch (e) {
      if (cb) cb({ ok: false, error: String((e && e.message) || e) });
    }
  }));

  socket.on('kanban:get', run(({ id }, cb) => {
    if (cb) cb(appStore.getKanban(id));
  }));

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
});

server.listen(PORT, () => {
  console.log(`Dashboard WhatsApp Multi-Conta rodando em http://localhost:${PORT}`);
  if (DASHBOARD_PASSWORD) console.log('Senha do dashboard ATIVADA.');
});
