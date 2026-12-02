// Caminhos de armazenamento. Tudo numa única raiz (STORAGE_DIR) para facilitar
// montar um volume persistente no Railway (monte em /app/storage).
const path = require('path');

const STORAGE_DIR = process.env.STORAGE_DIR || path.join(__dirname, '..', 'storage');
const SESSIONS_DIR = path.join(STORAGE_DIR, 'sessions');
const DATA_DIR = path.join(STORAGE_DIR, 'data');

module.exports = { STORAGE_DIR, SESSIONS_DIR, DATA_DIR };
