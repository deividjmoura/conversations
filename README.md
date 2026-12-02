# WhatsApp Conversas — dashboard web multi-conta (sem QR code)

Painel web para **ver e responder várias contas do WhatsApp** (normal **e** Business) no navegador,
com **troca entre os números**, envio de **mensagens e mídia**, **agendamento** e **webhook/CRM**.

Conexão via [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys)
(protocolo do WhatsApp Web / multidevice, open-source, MIT). **Sem API oficial e sem custo.**

> ⚠️ **Aviso importante:** clientes não-oficiais violam os Termos de Uso do WhatsApp. Contas —
> principalmente Business comerciais — podem levar ban temporário ou permanente. Use por sua conta
> e risco, de preferência com contas reservadas para testes. Este projeto é só para **uso pessoal**.

---

## Por que funciona mesmo com a câmera quebrada?

O WhatsApp Web tem dois modos de vincular um aparelho:

1. **QR Code** — exige câmera para escanear (você está bloqueado aqui).
2. **Emparelhamento por código** — você digita o número no computador, o WhatsApp manda um
   **código de 8 dígitos** no celular, e você digita esse código na tela "Conectar um aparelho".
   **Não precisa de câmera nenhuma.**

Este painel usa **só** o modo 2. Passo a passo ao adicionar uma conta:
1. Clica em **+ Adicionar conta**, preenche nome, tipo e número (com DDI, só dígitos: `5511999999999`).
2. O app gera um código de 8 dígitos e mostra na tela.
3. No celular: **Aparelhos conectados → Conectar um aparelho → Digitar código** e insere os 8 dígitos.
4. Pronto — a conta fica "online" e você manda/recebe mensagens.

Para **trocar de conta**, basta clicar no chip da conta no topo (cada conta é uma sessão própria).

---

## Rodar localmente

```bash
npm install
npm start
# abre http://localhost:3000
```

Proteger com senha (recomendado ao expor na internet):
```bash
DASHBOARD_PASSWORD="suaSenhaForte" npm start
```

Desligar o histórico completo (conecta mais rápido, mas o chat abre vazio até chegarem novas mensagens):
```bash
SYNC_HISTORY=false npm start
```

Acessar de qualquer lugar sem pagar nada: rode no seu PC e exponha com
**Cloudflare Tunnel** (`cloudflared tunnel --url http://localhost:3000`) ou `ngrok http 3000`.

---

## Deploy no Railway (grátis / pago)

1. No Railway, **New Project → Deploy from GitHub** e escolha este repositório.
2. O build é automático (nixpacks) e o start é `npm start` (ver `railway.json`).
3. **Persistência (importante):** o Railway tem disco efêmero por padrão — se reiniciar, as sessões
   somem e você precisa re-emparelhar (sem câmera, então é só gerar outro código). Para manter as
   contas conectadas, adicione um **Volume** no serviço e monte em **`/app/storage`** (é pra lá que
   o app grava `sessions/` e `data/`). Se montar em outro caminho, defina a env `STORAGE_DIR`.
4. **Variáveis de ambiente (opcionais):**
   - `DASHBOARD_PASSWORD` — protege o acesso com senha.
   - `WEBHOOK_URL` — toda mensagem recebida é POSTada para essa URL (integração CRM/planilha).
   - `PORT` — o Railway já define sozinho.
5. Deploy. O healthcheck é `/healthz`.

---

## Funcionalidades

- **Multi-conta:** quantos números quiser (normal ou Business), cada um com sessão própria.
- **Troca de conta:** clique no chip da conta no topo para carregar as conversas dela.
- **Chat completo:** lista de conversas, busca, histórico e envio de texto em tempo real.
- **Mídia:** envie e receba imagem, vídeo, áudio, documento e sticker (botão 📎).
- **Agendador:** agende o envio de uma mensagem por conversa (botão ⏰).
- **CRM lateral:** por contato você define **etapa**, **tags** e **anotações**; e salva
  **respostas rápidas** para inserir com um clique.
- **Webhook:** cada mensagem recebida dispara `POST` JSON para `WEBHOOK_URL` e grava `storage/data/inbox.jsonl`
  (conferível em `GET /api/inbox`).
- **Persistência:** credenciais e cache em `storage/`; ao reiniciar, reconecta sozinho.

## Estrutura

```
server.js                 # Express + Socket.IO (orquestra tudo)
src/config.js             # caminhos de armazenamento (STORAGE_DIR)
src/sessionManager.js     # sessões Baileys (uma por número), emparelhamento por código
src/store.js              # store em memória (chats/contatos/mensagens) + persistência
src/appStore.js           # metadados (contas, kanban, templates, agendamentos) em JSON
src/serialize.js          # converte objetos do Baileys p/ JSON simples
src/webhook.js            # POST de inbound + log em inbox.jsonl
public/                   # front (HTML/CSS/JS puro, sem build)
railway.json              # config de deploy
```

## Segurança

- Sempre defina `DASHBOARD_PASSWORD` antes de expor na internet.
- As credenciais do WhatsApp ficam em `storage/sessions/`. Não compartilhe essa pasta nem a committe.
- Use em rede confiável.

## Limitações conhecidas

- Mensagens de mídia são transferidas como base64 no socket (simples; evite arquivos muito grandes).
- `syncFullHistory=true` pode demorar no primeiro connect de contas com muito histórico.
- Contas podem ser banidas por uso não-oficial (veja aviso acima).
