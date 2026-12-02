/* Painel WhatsApp — conversas (vanilla JS + Socket.IO) */
(function () {
  'use strict';

  const socket = io({ auth: { password: localStorage.getItem('dash_pwd') || '' } });

  const APP = {
    accounts: [],
    appState: { accounts: {}, columns: {}, kanban: {}, templates: {}, schedules: {} },
    currentAccountId: null,
    chatsArr: [], chatsMap: {}, contactsMap: {},
    currentJid: null, messages: [],
    pendingAddId: null,
    pendingPairingCodes: {},
    pendingMedia: null,        // { file, name, type, base64 }
    mediaCache: {},            // messageId -> { mime, type, dataUrl }
    mediaLoading: {},          // messageId -> bool
  };

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, props = {}, children = []) => {
    const n = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (v !== null && v !== undefined) n.setAttribute(k, v);
    });
    (Array.isArray(children) ? children : [children]).forEach((c) => {
      if (c == null) return;
      n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return n;
  };

  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add('hidden'), 2600);
  }

  function initials(name) {
    const p = String(name || '?').trim().split(/\s+/);
    return ((p[0]?.[0] || '') + (p[1]?.[0] || '')).toUpperCase() || '?';
  }

  function displayName(jid) {
    if (!jid) return '';
    if (APP.contactsMap[jid]) return APP.contactsMap[jid];
    const c = APP.chatsMap[jid];
    if (c && c.name && c.name !== jid) return c.name;
    return jid.replace('@s.whatsapp.net', '').replace('@g.us', ' (grupo)');
  }

  // ---------- Contas (troca de conta) ----------
  function renderAccounts() {
    const wrap = $('#account-switcher');
    wrap.innerHTML = '';
    if (!APP.accounts.length) {
      wrap.appendChild(el('span', { class: 'chat-time', text: 'Nenhuma conta ainda' }));
      return;
    }
    APP.accounts.forEach((a) => {
      wrap.appendChild(el('div', { class: 'acc-chip' + (a.id === APP.currentAccountId ? ' active' : ''),
        onclick: () => selectAccount(a.id) }, [
        el('span', { class: 'acc-dot ' + (a.status || 'disconnected') }),
        el('span', { text: a.name || a.phoneNumber || a.id }),
        el('span', { class: 'chat-time', text: statusLabel(a.status) }),
      ]));
    });
  }

  function statusLabel(s) {
    return ({
      connected: 'online', connecting: 'conectando', pairing: 'código',
      pairing_error: 'erro cód.', disconnected: 'offline', logged_out: 'deslogado',
      reconnecting: 'reconectando', error: 'erro',
    })[s] || (s || 'offline');
  }

  function selectAccount(id) {
    APP.currentAccountId = id;
    APP.currentJid = null; APP.chatsArr = []; APP.chatsMap = {}; APP.contactsMap = {};
    APP.messages = []; APP.pendingMedia = null; APP.mediaCache = {};
    renderMediaPreview(); renderAccounts(); renderChats();
    $('#conv-header').textContent = ''; $('#messages').innerHTML = ''; $('#contact-info').innerHTML = '';
    socket.emit('chat:list', { id }, (chats) => { mergeChats(id, chats); renderChats(); });
    socket.emit('chat:contacts', { id }, (contacts) => {
      (contacts || []).forEach((c) => { if (c.jid && c.name) APP.contactsMap[c.jid] = c.name; });
      renderChats();
    });
  }

  // ---------- Chats ----------
  function mergeChats(id, chats) {
    if (id !== APP.currentAccountId) return;
    chats.forEach((c) => {
      const existing = APP.chatsMap[c.jid];
      APP.chatsMap[c.jid] = existing ? Object.assign({}, existing, c) : c;
    });
    APP.chatsArr = Object.values(APP.chatsMap).sort((a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0));
  }

  function renderChats() {
    const box = $('#chat-items'); box.innerHTML = '';
    const q = ($('#chat-search').value || '').toLowerCase();
    const list = APP.chatsArr.filter((c) => !q || displayName(c.jid).toLowerCase().includes(q));
    if (!list.length) {
      box.appendChild(el('div', { class: 'empty', text: APP.accounts.length ? 'Nenhuma conversa ainda.' : 'Adicione uma conta para começar.' }));
      return;
    }
    list.forEach((c) => {
      box.appendChild(el('div', { class: 'chat-item' + (c.jid === APP.currentJid ? ' active' : ''),
        onclick: () => openChat(c.jid) }, [
        el('div', { class: 'chat-avatar', text: initials(displayName(c.jid)) }),
        el('div', { class: 'chat-meta' }, [
          el('div', { class: 'chat-name' }, [
            el('span', { text: displayName(c.jid) }),
            el('span', { class: 'chat-time', text: fmtTime(c.lastMessageTimestamp) }),
          ]),
          el('div', { class: 'chat-last', text: c.conversation || '' }),
          c.unreadCount ? el('span', { class: 'unread', text: String(c.unreadCount) }) : null,
        ]),
      ]));
    });
  }

  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000); const now = new Date();
    if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }

  function openChat(jid) {
    APP.currentJid = jid; renderChats();
    const c = APP.chatsMap[jid];
    $('#conv-header').textContent = displayName(jid) + (c && c.isGroup ? ' (grupo)' : '');
    socket.emit('chat:messages', { id: APP.currentAccountId, jid, limit: 60 }, (msgs) => {
      APP.messages = (msgs || []).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      renderMessages();
    });
    renderContactPanel();
  }

  function renderMessageMedia(m) {
    const cached = APP.mediaCache[m.id];
    if (cached) {
      if (cached.type === 'image') return el('img', { class: 'msg-media', src: cached.dataUrl });
      if (cached.type === 'video') return el('video', { class: 'msg-media', src: cached.dataUrl, controls: 'controls' });
      if (cached.type === 'audio') return el('audio', { src: cached.dataUrl, controls: 'controls' });
      return el('a', { class: 'msg-media-link', href: cached.dataUrl, download: '', text: '📎 baixar arquivo' });
    }
    const btn = el('button', { class: 'ghost', text: '📎 ' + (m.media || 'mídia'), onclick: () => fetchMedia(m) });
    if (m.fromMe) fetchMedia(m);
    return btn;
  }

  function fetchMedia(m) {
    if (APP.mediaCache[m.id] || APP.mediaLoading[m.id]) return;
    APP.mediaLoading[m.id] = true;
    socket.emit('message:media', { id: APP.currentAccountId, jid: m.remoteJid, messageId: m.id }, (res) => {
      APP.mediaLoading[m.id] = false;
      if (res && res.ok) { APP.mediaCache[m.id] = res; renderMessages(); }
      else toast('Não foi possível carregar a mídia');
    });
  }

  function renderMessages() {
    const box = $('#messages'); box.innerHTML = '';
    APP.messages.forEach((m) => {
      const children = [el('span', { text: m.text || '' })];
      if (m.media) children.push(renderMessageMedia(m));
      children.push(el('span', { class: 'msg-time', text: fmtTime(m.timestamp) }));
      box.appendChild(el('div', { class: 'msg ' + (m.fromMe ? 'me' : 'them') }, children));
    });
    box.scrollTop = box.scrollHeight;
  }

  function doSend() {
    const txt = $('#composer-text').value.trim();
    if (!APP.currentJid || !APP.currentAccountId) return;
    if (APP.pendingMedia) {
      socket.emit('message:sendMedia', {
        id: APP.currentAccountId, jid: APP.currentJid,
        mediaType: APP.pendingMedia.type, base64: APP.pendingMedia.base64,
        caption: txt, fileName: APP.pendingMedia.name, mimetype: APP.pendingMedia.file.type,
      }, (res) => {
        if (res && res.ok) { APP.messages.push(res.message); APP.messages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)); renderMessages(); }
        else toast('Erro: ' + ((res && res.error) || 'desconhecido'));
        clearComposer();
      });
    } else if (txt) {
      socket.emit('message:send', { id: APP.currentAccountId, jid: APP.currentJid, text: txt }, (res) => {
        if (res && res.ok) { APP.messages.push(res.message); APP.messages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0)); renderMessages(); }
        else toast('Erro: ' + ((res && res.error) || 'desconhecido'));
        clearComposer();
      });
    }
  }

  function clearComposer() {
    $('#composer-text').value = '';
    APP.pendingMedia = null; renderMediaPreview();
  }

  // ---------- Mídia (anexar) ----------
  function detectMediaType(file) {
    if (file.type.startsWith('image/')) return 'image';
    if (file.type.startsWith('video/')) return 'video';
    if (file.type.startsWith('audio/')) return 'audio';
    return 'document';
  }

  function renderMediaPreview() {
    const box = $('#media-preview');
    if (!APP.pendingMedia) { box.classList.add('hidden'); box.innerHTML = ''; return; }
    box.classList.remove('hidden'); box.innerHTML = '';
    box.appendChild(el('span', { text: '📎 ' + APP.pendingMedia.name }));
    box.appendChild(el('button', { class: 'ghost', text: '✕', onclick: () => { APP.pendingMedia = null; renderMediaPreview(); } }));
  }

  // ---------- Painel do contato (etapa + notas + tags) ----------
  function renderContactPanel() {
    const info = $('#contact-info'); const sel = $('#contact-column');
    info.innerHTML = ''; sel.innerHTML = '';
    if (!APP.currentJid) { info.textContent = 'Selecione uma conversa.'; return; }
    info.textContent = displayName(APP.currentJid) + ' · ' + APP.currentJid;
    const cols = (APP.appState.columns[APP.currentAccountId] || ['Novo', 'Em atendimento', 'Concluído']);
    const item = (APP.appState.kanban[APP.currentAccountId] || {})[APP.currentJid] || {};
    cols.forEach((c) => sel.appendChild(el('option', { value: c, text: c, selected: c === item.column ? 'selected' : null })));
    $('#contact-tags').value = (item.tags || []).join(', ');
    $('#contact-note').value = item.note || '';
  }

  function saveContact() {
    if (!APP.currentJid) return;
    const tags = $('#contact-tags').value.split(',').map((t) => t.trim()).filter(Boolean);
    socket.emit('kanban:move', { id: APP.currentAccountId, jid: APP.currentJid,
      column: $('#contact-column').value, note: $('#contact-note').value, tags },
      () => toast('Contato salvo'));
  }

  // ---------- Respostas rápidas ----------
  function renderTemplates() {
    const box = $('#templates'); box.innerHTML = '';
    const tpls = APP.appState.templates[APP.currentAccountId] || [];
    if (!tpls.length) { box.appendChild(el('div', { class: 'hint', text: 'Nenhuma. Clique em "Gerenciar".' })); return; }
    tpls.forEach((t) => box.appendChild(el('div', { class: 'tpl', title: 'Clique para inserir',
      onclick: () => { const ta = $('#composer-text'); ta.value = (ta.value ? ta.value + '\n' : '') + t; ta.focus(); } },
      [el('span', { text: t.length > 60 ? t.slice(0, 60) + '…' : t })])));
  }

  // ---------- Agendador (por conversa) ----------
  function toLocalInput(d) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function openScheduleModal() {
    if (!APP.currentJid) { toast('Abra uma conversa primeiro.'); return; }
    const d = new Date(Date.now() + 3600_000);
    $('#sched-datetime').value = toLocalInput(d);
    $('#sched-text').value = $('#composer-text').value;
    $('#schedule-overlay').classList.remove('hidden');
  }

  // ---------- Eventos do servidor ----------
  socket.on('connect', () => {});
  socket.on('auth:required', () => $('#auth-overlay').classList.remove('hidden'));

  socket.on('accounts:list', (list) => {
    APP.accounts = list || []; renderAccounts();
    if (APP.currentAccountId && !APP.accounts.find((a) => a.id === APP.currentAccountId)) {
      APP.currentAccountId = null; APP.chatsArr = []; renderChats();
    }
    const cur = APP.accounts.find((a) => a.id === APP.currentAccountId);
    if (cur && cur.status === 'connected') {
      socket.emit('chat:list', { id: cur.id }, (chats) => { mergeChats(cur.id, chats); renderChats(); });
    }
  });

  socket.on('app:state', (st) => {
    APP.appState = st || APP.appState;
    renderContactPanel(); renderTemplates();
  });

  socket.on('account:code', ({ id, code }) => {
    APP.pendingPairingCodes[id] = code;
    if (id === APP.pendingAddId) {
      $('#add-code-value').textContent = String(code).replace(/(\d{4})(\d{4})/, '$1-$2');
      $('#add-code').classList.remove('hidden');
      toast('Código gerado! Insira no celular.');
    }
  });

  socket.on('account:status', ({ id, status, error }) => {
    const a = APP.accounts.find((x) => x.id === id); if (a) a.status = status; renderAccounts();
    if (id === APP.pendingAddId && status === 'connected') {
      $('#add-overlay').classList.add('hidden'); $('#add-code').classList.add('hidden');
      APP.pendingAddId = null; toast('Conta conectada!'); selectAccount(id);
    }
    if (status === 'pairing_error') toast('Erro ao gerar código: ' + (error || 'verifique o número e a conexão'));
    if (status === 'logged_out') toast('Conta desconectada (logout no celular).');
  });

  socket.on('chats:update', ({ id, chats }) => { mergeChats(id, chats); renderChats(); });

  socket.on('message:new', ({ id, message }) => {
    if (id !== APP.currentAccountId) return;
    const jid = message.remoteJid;
    if (jid === APP.currentJid) {
      if (!APP.messages.find((m) => m.id === message.id)) { APP.messages.push(message); renderMessages(); }
    }
    const c = APP.chatsMap[jid];
    if (c) { c.conversation = message.text; c.lastMessageTimestamp = message.timestamp; c.unreadCount = (c.unreadCount || 0) + (message.fromMe ? 0 : 1); }
    else { APP.chatsMap[jid] = { jid, name: jid, conversation: message.text, lastMessageTimestamp: message.timestamp, unreadCount: message.fromMe ? 0 : 1 }; }
    APP.chatsArr = Object.values(APP.chatsMap).sort((a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0));
    renderChats();
  });

  // ---------- Wire da UI ----------
  $('#chat-search').addEventListener('input', renderChats);
  $('#btn-send').addEventListener('click', doSend);
  $('#composer-text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend(); } });
  $('#btn-save-contact').addEventListener('click', saveContact);
  $('#btn-manage-templates').addEventListener('click', () => {
    $('#tpl-text').value = (APP.appState.templates[APP.currentAccountId] || []).join('\n');
    $('#tpl-overlay').classList.remove('hidden');
  });

  // Auth
  $('#auth-submit').addEventListener('click', () => {
    const pwd = $('#auth-password').value;
    localStorage.setItem('dash_pwd', pwd);
    socket.auth = { password: pwd }; socket.connect();
    $('#auth-overlay').classList.add('hidden');
  });

  // Adicionar conta
  $('#btn-add').addEventListener('click', () => {
    $('#add-name').value = ''; $('#add-phone').value = ''; $('#add-type').value = 'normal';
    $('#add-code').classList.add('hidden'); $('#add-overlay').classList.remove('hidden');
  });
  $('#add-cancel').addEventListener('click', () => $('#add-overlay').classList.add('hidden'));
  $('#add-submit').addEventListener('click', () => {
    const name = $('#add-name').value.trim();
    const type = $('#add-type').value;
    const phoneNumber = $('#add-phone').value.replace(/\D/g, '');
    if (!phoneNumber) { toast('Digite o número.'); return; }
    socket.emit('account:create', { name, type, phoneNumber }, (res) => {
      if (res && res.ok) {
        APP.pendingAddId = res.id;
        toast('Gerando código de emparelhamento...');
        const earlyCode = APP.pendingPairingCodes[res.id];
        if (earlyCode) {
          $('#add-code-value').textContent = String(earlyCode).replace(/(\d{4})(\d{4})/, '$1-$2');
          $('#add-code').classList.remove('hidden');
          delete APP.pendingPairingCodes[res.id];
        }
      }
      else toast('Erro: ' + ((res && res.error) || ''));
    });
  });

  // Respostas rápidas
  $('#tpl-cancel').addEventListener('click', () => $('#tpl-overlay').classList.add('hidden'));
  $('#tpl-save').addEventListener('click', () => {
    const tpls = $('#tpl-text').value.split('\n').map((s) => s.trim()).filter(Boolean);
    socket.emit('templates:set', { id: APP.currentAccountId, templates: tpls }, () => { $('#tpl-overlay').classList.add('hidden'); toast('Respostas salvas'); });
  });

  // Mídia
  $('#btn-attach').addEventListener('click', () => $('#composer-file').click());
  $('#composer-file').addEventListener('change', (e) => {
    const file = e.target.files[0]; if (!file) return;
    APP.pendingMedia = { file, name: file.name, type: detectMediaType(file) };
    const reader = new FileReader();
    reader.onload = () => { APP.pendingMedia.base64 = String(reader.result).split(',')[1]; renderMediaPreview(); };
    reader.readAsDataURL(file);
    e.target.value = '';
  });

  // Agendador
  $('#btn-schedule').addEventListener('click', openScheduleModal);
  $('#sched-cancel').addEventListener('click', () => $('#schedule-overlay').classList.add('hidden'));
  $('#sched-send').addEventListener('click', () => {
    const at = $('#sched-datetime').value;
    const text = $('#sched-text').value.trim();
    if (!at || !text) { toast('Preencha data e mensagem.'); return; }
    socket.emit('schedule:add', { id: APP.currentAccountId, jid: APP.currentJid, text, at }, (res) => {
      if (res && res.ok) { $('#schedule-overlay').classList.add('hidden'); toast('Mensagem agendada!'); }
      else toast('Erro ao agendar.');
    });
  });

  renderAccounts();
})();
