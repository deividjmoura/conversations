/* Painel WhatsApp Multi-Conta — front (vanilla JS + Socket.IO) */
(function () {
  'use strict';

  const socket = io({ auth: { password: localStorage.getItem('dash_pwd') || '' } });

  const APP = {
    accounts: [],          // [{id,name,type,phoneNumber,status,me}]
    appState: { accounts: {}, columns: {}, kanban: {}, templates: {} },
    currentAccountId: null,
    chatsArr: [],          // conversas da conta atual
    chatsMap: {},          // jid -> chat
    contactsMap: {},       // jid -> nome
    currentJid: null,
    messages: [],
    pendingAddId: null,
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
    t.textContent = msg;
    t.classList.remove('hidden');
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

  // ---------- Contas ----------
  function renderAccounts() {
    const wrap = $('#account-switcher');
    wrap.innerHTML = '';
    APP.accounts.forEach((a) => {
      const chip = el('div', { class: 'acc-chip' + (a.id === APP.currentAccountId ? ' active' : ''),
        onclick: () => selectAccount(a.id) }, [
        el('span', { class: 'acc-dot ' + (a.status || 'disconnected') }),
        el('span', { text: a.name || a.phoneNumber || a.id }),
        el('span', { class: 'chat-time', text: statusLabel(a.status) }),
      ]);
      wrap.appendChild(chip);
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
    APP.currentJid = null;
    APP.chatsArr = [];
    APP.chatsMap = {};
    APP.contactsMap = {};
    APP.messages = [];
    renderAccounts();
    renderChats();
    $('#conv-header').textContent = '';
    $('#messages').innerHTML = '';
    $('#contact-info').innerHTML = '';
    // pede chats + contatos
    socket.emit('chat:list', { id }, (chats) => { mergeChats(id, chats); renderChats(); });
    socket.emit('chat:contacts', { id }, (contacts) => {
      (contacts || []).forEach((c) => { if (c.jid && c.name) APP.contactsMap[c.jid] = c.name; });
      renderChats();
      renderKanban();
    });
    if (!$('#view-kanban').classList.contains('hidden')) renderKanban();
    $('#kanban-account').textContent = 'Conta: ' + (APP.accounts.find((a) => a.id === id)?.name || id);
  }

  // ---------- Chats ----------
  function mergeChats(id, chats) {
    if (id !== APP.currentAccountId) return;
    chats.forEach((c) => {
      const existing = APP.chatsMap[c.jid];
      APP.chatsMap[c.jid] = existing ? Object.assign({}, existing, c) : c;
    });
    APP.chatsArr = Object.values(APP.chatsMap).sort(
      (a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0));
  }

  function renderChats() {
    const box = $('#chat-items');
    box.innerHTML = '';
    const q = ($('#chat-search').value || '').toLowerCase();
    const list = APP.chatsArr.filter((c) => !q || displayName(c.jid).toLowerCase().includes(q));
    if (!list.length) {
      box.appendChild(el('div', { class: 'empty', text: APP.accounts.length ? 'Nenhuma conversa ainda.' : 'Adicione uma conta.' }));
      return;
    }
    list.forEach((c) => {
      const item = el('div', { class: 'chat-item' + (c.jid === APP.currentJid ? ' active' : ''),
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
      ]);
      box.appendChild(item);
    });
  }

  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts * 1000);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  }

  function openChat(jid) {
    APP.currentJid = jid;
    renderChats();
    const c = APP.chatsMap[jid];
    $('#conv-header').textContent = displayName(jid) + (c && c.isGroup ? ' (grupo)' : '');
    socket.emit('chat:messages', { id: APP.currentAccountId, jid, limit: 60 }, (msgs) => {
      APP.messages = (msgs || []).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
      renderMessages();
    });
    renderContactPanel();
  }

  function renderMessages() {
    const box = $('#messages');
    box.innerHTML = '';
    APP.messages.forEach((m) => {
      const node = el('div', { class: 'msg ' + (m.fromMe ? 'me' : 'them') }, [
        el('span', { text: m.text }),
        el('span', { class: 'msg-time', text: fmtTime(m.timestamp) }),
      ]);
      box.appendChild(node);
    });
    box.scrollTop = box.scrollHeight;
  }

  function sendMessage() {
    const txt = $('#composer-text').value.trim();
    if (!txt || !APP.currentJid || !APP.currentAccountId) return;
    socket.emit('message:send', { id: APP.currentAccountId, jid: APP.currentJid, text: txt }, (res) => {
      if (res && res.ok) {
        $('#composer-text').value = '';
        APP.messages.push(res.message);
        APP.messages.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));
        renderMessages();
      } else {
        toast('Erro: ' + ((res && res.error) || 'desconhecido'));
      }
    });
  }

  // ---------- Painel do contato (Kanban + notas + tags) ----------
  function renderContactPanel() {
    const info = $('#contact-info');
    const sel = $('#contact-column');
    info.innerHTML = '';
    sel.innerHTML = '';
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
    socket.emit('kanban:move', {
      id: APP.currentAccountId, jid: APP.currentJid,
      column: $('#contact-column').value, note: $('#contact-note').value, tags,
    }, () => toast('Contato salvo'));
  }

  // ---------- Respostas rápidas ----------
  function renderTemplates() {
    const box = $('#templates');
    box.innerHTML = '';
    const tpls = APP.appState.templates[APP.currentAccountId] || [];
    if (!tpls.length) { box.appendChild(el('div', { class: 'hint', text: 'Nenhuma. Clique em "Gerenciar".' })); return; }
    tpls.forEach((t) => {
      box.appendChild(el('div', { class: 'tpl', title: 'Clique para inserir',
        onclick: () => { const ta = $('#composer-text'); ta.value = (ta.value ? ta.value + '\n' : '') + t; ta.focus(); } },
        [el('span', { text: t.length > 60 ? t.slice(0, 60) + '…' : t })]));
    });
  }

  // ---------- Kanban ----------
  function renderKanban() {
    const board = $('#kanban-board');
    board.innerHTML = '';
    const acc = APP.currentAccountId;
    if (!acc) { board.appendChild(el('div', { class: 'empty', text: 'Selecione uma conta.' })); return; }
    const cols = APP.appState.columns[acc] || ['Novo', 'Em atendimento', 'Concluído'];
    const items = APP.appState.kanban[acc] || {};
    cols.forEach((col, idx) => {
      const cards = APP.chatsArr.filter((c) => {
        const it = items[c.jid];
        if (it && it.column) return it.column === col;
        return idx === 0; // sem etapa -> primeira coluna
      });
      const cardBox = el('div', { class: 'kcol-cards',
        ondragover: (e) => e.preventDefault(),
        ondrop: (e) => {
          e.preventDefault();
          const jid = e.dataTransfer.getData('text/plain');
          if (jid) socket.emit('kanban:move', { id: acc, jid, column: col }, () => {});
        } },
        cards.map((c) => {
          const it = items[c.jid] || {};
          return el('div', { class: 'kcard', draggable: 'true',
            ondragstart: (e) => e.dataTransfer.setData('text/plain', c.jid),
            onclick: () => { switchToChatView(); openChat(c.jid); } }, [
            el('div', { class: 'kname', text: displayName(c.jid) }),
            el('div', { class: 'klast', text: c.conversation || '(sem mensagens)' }),
            (it.tags && it.tags.length) ? el('div', { class: 'ktags' }, it.tags.map((t) => el('span', { class: 'tag', text: t }))) : null,
          ]);
        }));
      const colEl = el('div', { class: 'kcol' }, [
        el('h4', {}, [el('span', { text: col }), el('span', { class: 'chat-time', text: String(cards.length) })]),
        cardBox,
      ]);
      board.appendChild(colEl);
    });
  }

  // ---------- Troca de visão ----------
  function switchToChatView() {
    $('#view-chat').classList.remove('hidden');
    $('#view-kanban').classList.add('hidden');
    $('#btn-view-chat').classList.add('active');
    $('#btn-view-kanban').classList.remove('active');
  }
  function switchToKanbanView() {
    $('#view-kanban').classList.remove('hidden');
    $('#view-chat').classList.add('hidden');
    $('#btn-view-kanban').classList.add('active');
    $('#btn-view-chat').classList.remove('active');
    renderKanban();
  }

  // ---------- Eventos do servidor ----------
  socket.on('connect', () => { /* o servidor emite o estado inicial */ });

  socket.on('auth:required', () => { $('#auth-overlay').classList.remove('hidden'); });

  socket.on('accounts:list', (list) => {
    APP.accounts = list || [];
    renderAccounts();
    if (APP.currentAccountId && !APP.accounts.find((a) => a.id === APP.currentAccountId)) {
      APP.currentAccountId = null; APP.chatsArr = []; renderChats();
    }
    // se a conta atual ficou conectada, recarrega chats
    const cur = APP.accounts.find((a) => a.id === APP.currentAccountId);
    if (cur && cur.status === 'connected') {
      socket.emit('chat:list', { id: cur.id }, (chats) => { mergeChats(cur.id, chats); renderChats(); if (!$('#view-kanban').classList.contains('hidden')) renderKanban(); });
    }
  });

  socket.on('app:state', (st) => {
    APP.appState = st || APP.appState;
    renderContactPanel();
    renderTemplates();
    if (!$('#view-kanban').classList.contains('hidden')) renderKanban();
  });

  socket.on('account:code', ({ id, code }) => {
    if (id === APP.pendingAddId) {
      $('#add-code-value').textContent = String(code).replace(/(\d{4})(\d{4})/, '$1-$2');
      $('#add-code').classList.remove('hidden');
      toast('Código gerado! Insira no celular.');
    }
  });

  socket.on('account:status', ({ id, status }) => {
    const a = APP.accounts.find((x) => x.id === id);
    if (a) a.status = status;
    renderAccounts();
    if (id === APP.pendingAddId && status === 'connected') {
      $('#add-overlay').classList.add('hidden');
      $('#add-code').classList.add('hidden');
      APP.pendingAddId = null;
      toast('Conta conectada!');
      selectAccount(id);
    }
    if (status === 'logged_out') toast('Conta desconectada (logout no celular).');
  });

  socket.on('chats:update', ({ id, chats }) => { mergeChats(id, chats); renderChats(); if (!$('#view-kanban').classList.contains('hidden')) renderKanban(); });

  socket.on('message:new', ({ id, message }) => {
    if (id !== APP.currentAccountId) return;
    const jid = message.remoteJid;
    if (message.fromMe) {
      if (jid === APP.currentJid) {
        // evita duplicar o que já enviamos (otimização simples)
        if (!APP.messages.find((m) => m.id === message.id)) { APP.messages.push(message); renderMessages(); }
      }
    } else {
      if (jid === APP.currentJid) { APP.messages.push(message); renderMessages(); }
    }
    // atualiza preview na lista
    const c = APP.chatsMap[jid];
    if (c) { c.conversation = message.text; c.lastMessageTimestamp = message.timestamp; c.unreadCount = (c.unreadCount || 0) + (message.fromMe ? 0 : 1); }
    else { APP.chatsMap[jid] = { jid, name: jid, conversation: message.text, lastMessageTimestamp: message.timestamp, unreadCount: message.fromMe ? 0 : 1 }; }
    APP.chatsArr = Object.values(APP.chatsMap).sort((a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0));
    renderChats();
    if (!$('#view-kanban').classList.contains('hidden')) renderKanban();
  });

  // ---------- Wire da UI ----------
  $('#btn-view-chat').addEventListener('click', switchToChatView);
  $('#btn-view-kanban').addEventListener('click', switchToKanbanView);
  $('#chat-search').addEventListener('input', renderChats);
  $('#btn-send').addEventListener('click', sendMessage);
  $('#composer-text').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  $('#btn-save-contact').addEventListener('click', saveContact);
  $('#btn-manage-templates').addEventListener('click', () => {
    $('#tpl-text').value = (APP.appState.templates[APP.currentAccountId] || []).join('\n');
    $('#tpl-overlay').classList.remove('hidden');
  });

  // Auth
  $('#auth-submit').addEventListener('click', () => {
    const pwd = $('#auth-password').value;
    localStorage.setItem('dash_pwd', pwd);
    socket.auth = { password: pwd };
    socket.connect();
    $('#auth-overlay').classList.add('hidden');
  });

  // Adicionar conta
  $('#btn-add').addEventListener('click', () => {
    $('#add-name').value = '';
    $('#add-phone').value = '';
    $('#add-type').value = 'normal';
    $('#add-code').classList.add('hidden');
    $('#add-overlay').classList.remove('hidden');
  });
  $('#add-cancel').addEventListener('click', () => $('#add-overlay').classList.add('hidden'));
  $('#add-submit').addEventListener('click', () => {
    const name = $('#add-name').value.trim();
    const type = $('#add-type').value;
    const phoneNumber = $('#add-phone').value.replace(/\D/g, '');
    if (!phoneNumber) { toast('Digite o número.'); return; }
    socket.emit('account:create', { name, type, phoneNumber }, (res) => {
      if (res && res.ok) { APP.pendingAddId = res.id; toast('Gerando código de emparelhamento...'); }
      else toast('Erro: ' + ((res && res.error) || ''));
    });
  });

  // Colunas do Kanban
  $('#btn-edit-columns').addEventListener('click', () => {
    $('#cols-text').value = (APP.appState.columns[APP.currentAccountId] || []).join('\n');
    $('#cols-overlay').classList.remove('hidden');
  });
  $('#cols-cancel').addEventListener('click', () => $('#cols-overlay').classList.add('hidden'));
  $('#cols-save').addEventListener('click', () => {
    const cols = $('#cols-text').value.split('\n').map((s) => s.trim()).filter(Boolean);
    socket.emit('kanban:columns', { id: APP.currentAccountId, columns: cols }, () => { $('#cols-overlay').classList.add('hidden'); });
  });

  // Respostas rápidas
  $('#tpl-cancel').addEventListener('click', () => $('#tpl-overlay').classList.add('hidden'));
  $('#tpl-save').addEventListener('click', () => {
    const tpls = $('#tpl-text').value.split('\n').map((s) => s.trim()).filter(Boolean);
    socket.emit('templates:set', { id: APP.currentAccountId, templates: tpls }, () => { $('#tpl-overlay').classList.add('hidden'); toast('Respostas salvas'); });
  });

  renderAccounts();
})();
