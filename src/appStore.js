// Persistência de metadados do app (não das mensagens do WhatsApp):
// contas cadastradas, colunas do Kanban, itens (etapa/nota/tags por contato) e respostas rápidas.
// Usa um arquivo JSON simples — suficiente para uso pessoal.

const fs = require('fs');
const path = require('path');
const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'app.json');
const DEFAULT_COLUMNS = ['Novo', 'Em atendimento', 'Concluído'];

function load() {
  try {
    if (fs.existsSync(FILE)) return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) { /* ignore */ }
  return { accounts: {}, columns: {}, kanban: {}, templates: {} };
}

let state = load();
let saveTimer = null;

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
    } catch (e) { /* ignore */ }
  }, 200);
}

function getState() { return state; }

function addAccount(id, { name, type, phoneNumber }) {
  state.accounts[id] = { id, name, type, phoneNumber, createdAt: Date.now() };
  if (!state.columns[id]) state.columns[id] = [...DEFAULT_COLUMNS];
  if (!state.kanban[id]) state.kanban[id] = {};
  if (!state.templates[id]) state.templates[id] = [];
  save();
}

function removeAccount(id) {
  delete state.accounts[id];
  delete state.columns[id];
  delete state.kanban[id];
  delete state.templates[id];
  save();
}

function getKanban(id) {
  return {
    columns: state.columns[id] || [...DEFAULT_COLUMNS],
    items: state.kanban[id] || {},
  };
}

function setKanbanItem(id, jid, { column, note, tags }) {
  if (!state.kanban[id]) state.kanban[id] = {};
  const cur = state.kanban[id][jid] || {};
  state.kanban[id][jid] = {
    column: column !== undefined ? column : (cur.column || null),
    note: note !== undefined ? note : (cur.note || ''),
    tags: tags !== undefined ? tags : (cur.tags || []),
  };
  save();
  return state.kanban[id][jid];
}

function setColumns(id, columns) {
  state.columns[id] = columns;
  save();
}

function setTemplates(id, templates) {
  state.templates[id] = templates || [];
  save();
}

function getTemplates(id) {
  return state.templates[id] || [];
}

module.exports = {
  getState, addAccount, removeAccount, getKanban, setKanbanItem,
  setColumns, setTemplates, getTemplates,
};
