// Store simples em memória para chats/contatos/mensagens de uma sessão.
// Substitui o makeInMemoryStore (que não vem mais exportado nesta versão do Baileys).
// Persiste chats + contatos em disco (mensagens são recarregadas via syncFullHistory
// ao reconectar, então não precisamos gravá-las).

const fs = require('fs');

function tsNum(ts) {
  if (ts == null) return 0;
  if (typeof ts === 'object' && typeof ts.toString === 'function') return Number(ts.toString()) || 0;
  return Number(ts) || 0;
}

class SimpleStore {
  constructor() {
    this.chats = new Map();      // jid -> chat
    this.contacts = new Map();  // jid -> contact
    this.messages = new Map();  // jid -> [rawMessage]
    this.MAX_PER_CHAT = 1000;
  }

  bind(ev) {
    ev.on('chats.upsert', (chats) => {
      (chats || []).forEach((c) => { if (c && c.id) this.chats.set(c.id, c); });
    });
    ev.on('chats.update', (chats) => {
      (chats || []).forEach((c) => {
        if (c && c.id) this.chats.set(c.id, Object.assign({}, this.chats.get(c.id), c));
      });
    });
    ev.on('contacts.upsert', (contacts) => {
      (contacts || []).forEach((c) => { if (c && c.id) this.contacts.set(c.id, c); });
    });
    ev.on('messages.upsert', ({ messages }) => {
      (messages || []).forEach((m) => {
        const jid = m.key && m.key.remoteJid;
        if (!jid) return;
        if (!this.messages.has(jid)) this.messages.set(jid, []);
        const arr = this.messages.get(jid);
        const i = arr.findIndex((x) => x.key && x.key.id === (m.key && m.key.id));
        if (i >= 0) arr[i] = m; else arr.push(m);
        if (arr.length > this.MAX_PER_CHAT) arr.splice(0, arr.length - this.MAX_PER_CHAT);
      });
    });
    ev.on('messages.update', (updates) => {
      (updates || []).forEach((u) => {
        const jid = u.key && u.key.remoteJid;
        const arr = this.messages.get(jid);
        if (!arr) return;
        const i = arr.findIndex((x) => x.key && x.key.id === (u.key && u.key.id));
        if (i >= 0) arr[i] = Object.assign({}, arr[i], u);
      });
    });
  }

  chatsAll() { return [...this.chats.values()]; }
  contactsAll() { return [...this.contacts.values()]; }

  loadMessages(jid, limit = 50) {
    const arr = this.messages.get(jid) || [];
    const sliced = arr.slice(-limit);
    return sliced.sort((a, b) => tsNum(a.messageTimestamp) - tsNum(b.messageTimestamp));
  }

  writeToFile(path) {
    const data = {
      chats: [...this.chats.values()],
      contacts: [...this.contacts.values()],
    };
    fs.writeFileSync(path, JSON.stringify(data));
  }

  readFromFile(path) {
    try {
      const data = JSON.parse(fs.readFileSync(path, 'utf8'));
      this.chats = new Map((data.chats || []).map((c) => [c.id, c]));
      this.contacts = new Map((data.contacts || []).map((c) => [c.id, c]));
    } catch (e) { /* arquivo inexistente/inválido */ }
  }
}

module.exports = { SimpleStore };
