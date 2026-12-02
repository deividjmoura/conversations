// Webhook/CRM: a cada mensagem recebida (inbound), faz POST para WEBHOOK_URL (se definida)
// e grava um log local em data/inbox.jsonl. Use para integrar com planilhas, CRMs, etc.

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'inbox.jsonl');
const URL = process.env.WEBHOOK_URL || '';

async function notify(payload) {
  const line = JSON.stringify({ ts: Date.now(), ...payload }) + '\n';
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(FILE, line);
  } catch (e) { /* ignore */ }

  if (!URL) return;
  try {
    await fetch(URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (e) { /* ignore */ }
}

module.exports = { notify };
