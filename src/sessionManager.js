// Gerencia múltiplas sessões do WhatsApp (uma por número/celular).
// Cada sessão tem sua própria pasta de credenciais e seu próprio "store" de mensagens.
// A conexão usa emparelhamento por código (requestPairingCode) -> NÃO precisa de QR/câmera.

const path = require('path');
const fs = require('fs');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
  downloadContentFromMessage,
} = require('@whiskeysockets/baileys');
const { SimpleStore } = require('./store');
const { serializeMessage, serializeChat } = require('./serialize');
const { SESSIONS_DIR } = require('./config');

const MEDIA_TYPES = {
  imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio',
  documentMessage: 'document', stickerMessage: 'sticker', pttMessage: 'audio',
};

async function downloadMedia(rawMsg) {
  const msg = rawMsg && rawMsg.message;
  if (!msg) return null;
  let type = null, content = null;
  for (const k of Object.keys(MEDIA_TYPES)) {
    if (msg[k]) { type = MEDIA_TYPES[k]; content = msg[k]; break; }
  }
  if (!type || !content) return null;
  try {
    const stream = await downloadContentFromMessage(content, type);
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    const buffer = Buffer.concat(chunks);
    const mime = content.mimetype ||
      (type === 'image' ? 'image/jpeg' :
       type === 'video' ? 'video/mp4' :
       type === 'audio' ? 'audio/ogg' : 'application/octet-stream');
    return { buffer, mime, type, fileName: content.fileName || '' };
  } catch (e) {
    return null;
  }
}

const MEDIA_SEND_KEY = {
  image: 'image', video: 'video', audio: 'audio', document: 'document', sticker: 'sticker',
};

function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
}

function normalizePhone(p) {
  return String(p || '').replace(/\D/g, '');
}

function validatePhone(phone) {
  const clean = normalizePhone(phone);
  if (!/^[1-9]\d{7,14}$/.test(clean)) {
    throw new Error('Número inválido. Informe o DDI + DDD + número, com 8 a 15 dígitos.');
  }
  return clean;
}

class SessionManager {
  constructor({ onEvent } = {}) {
    this.sessions = new Map();
    this.onEvent = onEvent || (() => {});
  }

  list() {
    return [...this.sessions.entries()].map(([id, s]) => ({
      id,
      name: s.meta.name,
      type: s.meta.type,
      phoneNumber: s.meta.phoneNumber,
      status: s.status,
      me: s.me,
    }));
  }

  _emitStatus(session) {
    this.onEvent('account:status', {
      id: session.id,
      status: session.status,
      me: session.me,
    });
    this.onEvent('accounts:list', this.list());
  }

  async create({ name, type, phoneNumber }) {
    const clean = validatePhone(phoneNumber);
    const duplicate = [...this.sessions.values()].find((session) => normalizePhone(session.meta.phoneNumber) === clean);
    if (duplicate) throw new Error('Este número já está cadastrado neste painel.');
    ensureDir(SESSIONS_DIR);
    const id = clean + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
    const folder = path.join(SESSIONS_DIR, id);
    ensureDir(folder);
    const meta = { name: String(name || clean).trim().slice(0, 80), type: type === 'business' ? 'business' : 'normal', phoneNumber: clean };
    try {
      await this._connect(id, folder, meta);
      return id;
    } catch (error) {
      if (!this.sessions.has(id)) fs.rmSync(folder, { recursive: true, force: true });
      throw error;
    }
  }

  async _connect(id, folder, meta) {
    let state, saveCreds;
    try {
      ({ state, saveCreds } = await useMultiFileAuthState(folder));
    } catch (e) {
      this.onEvent('account:status', { id, status: 'error', error: String(e && e.message || e) });
      throw e;
    }

    const storeFile = path.join(folder, 'store.json');
    const store = new SimpleStore();
    if (fs.existsSync(storeFile)) {
      try { store.readFromFile(storeFile); } catch (e) { /* ignore */ }
    }
    const writeStore = () => { try { store.writeToFile(storeFile); } catch (e) { /* ignore */ } };
    const writeTimer = setInterval(writeStore, 10_000);

    let version = [2, 3000, 0];
    try {
      const r = await fetchLatestBaileysVersion();
      if (r && r.version) version = r.version;
    } catch (e) { /* usa default */ }

    let sock;
    try {
      sock = makeWASocket({
        version,
        auth: state,
        printQRInTerminal: false,
        browser: Browsers.macOS('Desktop'),
        syncFullHistory: process.env.SYNC_HISTORY !== 'false',
        connectTimeoutMs: 30_000,
      });
    } catch (e) {
      clearInterval(writeTimer);
      this.onEvent('account:status', { id, status: 'error', error: String(e && e.message || e) });
      return;
    }

    store.bind(sock.ev);

    const session = {
      id, meta, sock, store, status: 'connecting',
      me: sock.user || null, writeTimer, pairingRequested: false,
    };
    this.sessions.set(id, session);

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        // modo QR não é usado aqui; ignorado de propósito (câmeras quebradas).
      }
      if (connection === 'connecting') {
        session.status = 'connecting';
        // Solicita código de emparelhamento somente se ainda não registrado.
        if (!state.creds.registered && !session.pairingRequested && session.meta.phoneNumber) {
          session.pairingRequested = true;
          try {
            const code = await sock.requestPairingCode(session.meta.phoneNumber);
            session.status = 'pairing';
            this.onEvent('account:code', { id, code });
          } catch (err) {
            session.pairingRequested = false;
            this.onEvent('account:status', {
              id, status: 'pairing_error',
              error: String((err && err.message) || err),
            });
          }
        }
        this._emitStatus(session);
      } else if (connection === 'open') {
        session.status = 'connected';
        session.reconnectAttempts = 0;
        session.me = sock.user;
        this.onEvent('account:status', { id, status: 'connected', me: sock.user });
        this.onEvent('accounts:list', this.list());
        writeStore();
      } else if (connection === 'close') {
        const statusCode = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
          ? lastDisconnect.error.output.statusCode
          : undefined;
        const loggedOut = statusCode === DisconnectReason.loggedOut;
        clearInterval(writeTimer);
        if (loggedOut) {
          session.status = 'logged_out';
          this.onEvent('account:status', { id, status: 'logged_out' });
        } else {
          this.onEvent('account:status', { id, status: 'disconnected' });
          // reconecta com backoff (evita "furar" CPU se a rede cair)
          const attempt = (session.reconnectAttempts = (session.reconnectAttempts || 0) + 1);
          const delay = Math.min(5000 * Math.pow(2, attempt - 1), 30000);
          this.onEvent('account:status', { id, status: 'reconnecting', delay });
          setTimeout(() => this._reconnect(id, folder, meta), delay);
        }
      }
    });

    sock.ev.on('messages.upsert', ({ messages }) => {
      for (const m of messages || []) {
        const sm = serializeMessage(m);
        if (sm) this.onEvent('message:new', { id, message: sm });
      }
      writeStore();
    });

    sock.ev.on('chats.upsert', (chats) => {
      this.onEvent('chats:update', { id, chats: (chats || []).map(serializeChat).filter(Boolean) });
      writeStore();
    });
    sock.ev.on('chats.update', (chats) => {
      this.onEvent('chats:update', { id, chats: (chats || []).map(serializeChat).filter(Boolean) });
    });
    sock.ev.on('contacts.upsert', () => { /* mantido no store */ });
  }

  async restore(savedAccounts = {}) {
    ensureDir(SESSIONS_DIR);
    const restored = [];
    for (const [id, saved] of Object.entries(savedAccounts || {})) {
      const folder = path.join(SESSIONS_DIR, id);
      if (!fs.existsSync(folder)) continue;
      try {
        await this._connect(id, folder, {
          name: String(saved.name || saved.phoneNumber || id),
          type: saved.type === 'business' ? 'business' : 'normal',
          phoneNumber: normalizePhone(saved.phoneNumber),
        });
        restored.push(id);
      } catch (error) {
        this.onEvent('account:status', { id, status: 'error', error: String((error && error.message) || error) });
      }
    }
    return restored;
  }

  _reconnect(id, folder, meta) {
    const old = this.sessions.get(id);
    if (old && old.sock) {
      try { old.sock.ev.removeAllListeners(); } catch (e) {}
      try { old.sock.end?.(undefined); } catch (e) {}
      if (old.writeTimer) clearInterval(old.writeTimer);
    }
    this._connect(id, folder, meta);
  }

  get(id) {
    return this.sessions.get(id);
  }

  async logout(id) {
    const s = this.sessions.get(id);
    if (!s) return;
    try { if (s.sock && s.sock.logout) await s.sock.logout(); } catch (e) {}
    if (s.writeTimer) clearInterval(s.writeTimer);
    this.sessions.delete(id);
    fs.rmSync(path.join(SESSIONS_DIR, id), { recursive: true, force: true });
  }

  loadMessages(id, jid, limit = 50) {
    const s = this.sessions.get(id);
    if (!s) return [];
    let msgs = [];
    try { msgs = s.store.loadMessages(jid, limit) || []; } catch (e) { msgs = []; }
    return msgs.map(serializeMessage).filter(Boolean);
  }

  listChats(id) {
    const s = this.sessions.get(id);
    if (!s) return [];
    try { return s.store.chatsAll().map(serializeChat).filter(Boolean); }
    catch (e) { return []; }
  }

  listContacts(id) {
    const s = this.sessions.get(id);
    if (!s) return [];
    try { return s.store.contactsAll().map(serializeContact).filter(Boolean); }
    catch (e) { return []; }
  }

  async sendMessage(id, jid, text) {
    const s = this.sessions.get(id);
    if (!s || !s.sock) throw new Error('Sessão não encontrada ou desconectada');
    const res = await s.sock.sendMessage(jid, { text });
    return serializeMessage(res);
  }

  async sendMedia(id, jid, { mediaType, buffer, caption, fileName, mimetype }) {
    const s = this.sessions.get(id);
    if (!s || !s.sock) throw new Error('Sessão não encontrada ou desconectada');
    const key = MEDIA_SEND_KEY[mediaType];
    if (!key) throw new Error('Tipo de mídia não suportado: ' + mediaType);
    const content = { [key]: buffer };
    if (caption) content.caption = caption;
    if (key === 'document') {
      content.mimetype = mimetype || 'application/octet-stream';
      content.fileName = fileName || 'arquivo';
    }
    const res = await s.sock.sendMessage(jid, content);
    return serializeMessage(res);
  }

  getRawMessage(id, jid, messageId) {
    const s = this.sessions.get(id);
    if (!s) return null;
    const arr = (s.store.messages && s.store.messages.get(jid)) || [];
    return arr.find((m) => m.key && m.key.id === messageId) || null;
  }

  async downloadMessageMedia(id, jid, messageId) {
    const raw = this.getRawMessage(id, jid, messageId);
    if (!raw) return null;
    return downloadMedia(raw);
  }
}

module.exports = { SessionManager };
