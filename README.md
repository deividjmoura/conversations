# WhatsApp Multi-Conta (sem QR code) — Dashboard web grátis

Painel web para **ver e responder várias contas do WhatsApp** (normal **e** Business) a partir do
navegador do PC, com troca entre os números cadastrados, visual **Kanban** comercial
(etapas, notas, tags) e **respostas rápidas**.

Conexão feita via [`@whiskeysockets/baileys`](https://github.com/WhiskeySockets/Baileys)
(protocolo do WhatsApp Web / multidevice, open-source, MIT). **Sem API oficial e sem custo.**

> ⚠️ **Aviso importante (leia):** clientes não-oficiais violam os Termos de Uso do WhatsApp.
> Contas — principalmente Business usadas para comercial — podem levar ban temporário ou
> permanente. Use por sua conta e risco, de preferência com contas reservadas para testes.
> Este projeto é só para **uso pessoal**.

---

## Por que funciona mesmo com a câmera quebrada?

O WhatsApp Web tem dois modos de vincular um aparelho:

1. **QR Code** — exige câmera para escanear (você está bloqueado aqui).
2. **Emparelhamento por código** — você digita o número no computador, o WhatsApp manda um
   **código de 8 dígitos** no celular, e você digita esse código na tela "Conectar um aparelho".
   **Não precisa de câmera nenhuma.**

Este painel usa **só** o modo 2. Passo a passo ao adicionar uma conta:
1. Preenche nome, tipo e número (com DDI, só dígitos, ex: `5511999999999`).
2. O app gera um código de 8 dígitos e mostra na tela.
3. No celular: **Aparelhos conectados → Conectar um aparelho → Digitar código** e insere os 8 dígitos.
4. Pronto — a conta fica "Conectado" e você já manda/recebe mensagens.

---

## Requisitos

- Node.js 18+ (testado no 22)
- Um computador ou uma hospedagem que rode Node

## Rodar localmente (mais simples e 100% grátis)

```bash
npm install
npm start
# abre http://localhost:3000
```

Para proteger com senha (recomendado se expor na internet):

```bash
DASHBOARD_PASSWORD="suaSenhaForte" npm start
```

Desligar o histórico completo (conecta mais rápido, mas abre o chat vazio até chegarem novas
mensagens) — útil em contas com anos de conversa:

```bash
SYNC_HISTORY=false npm start
```

### Acessar de qualquer lugar (ainda de graça) com Cloudflare Tunnel

Mantenha o app rodando no seu PC e exponha um link público seguro:

```bash
# instale o cloudflared (https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
cloudflared tunnel --url http://localhost:3000
```

Ele retorna algo como `https://xxxx.trycloudflare.com` — abra no celular/navegador de onde quiser.
(Alternativa: `ngrok http 3000`.) Como roda no seu PC, o disco é persistente e as sessões
não se perdem.

---

## Hospedagem gratuita (nuvem)

O app é um único processo Node. Build não necessário.

### Render (plano free)
- Crie um "Web Service" apontando para este repo.
- **Build:** `npm install` · **Start:** `npm start`.
- O disco do free tier é volátil (apaga ao "dormir"). As credenciais da sessão somem e você
  precisa **re-emparelhar** (sem câmera, então é só gerar outro código). Aceitável, mas chato.
- Defina a env `PORT` automaticamente (o Render manda) e opcionalmente `DASHBOARD_PASSWORD`.

### Railway
- `railway up` ou conecte o repo. Adicione um **Volume** persistente montado em `/data` se quiser
  manter sessões (ajuste o código para gravar `sessions/` e `data/` nesse volume).
- Crédito inicial gratuito; depois é pago.

> Dica: para nuvem com disco persistente de verdade e grátis, o **Fly.io** (volume de 3GB no free
> tier) ou um **Oracle Cloud Always-Free** funcionam melhor que o free da Render.

---

## Funcionalidades

- **Multi-conta:** quantos números quiser (normal ou Business), cada um com sessão própria.
- **Troca de número:** seletor no topo; cada conta mostra seu status (online/código/offline).
- **Chat completo:** lista de conversas, busca, histórico, envio de texto em tempo real.
- **Kanban comercial:** colunas configuráveis (ex: Novo → Em atendimento → Concluído), arraste os
  contatos entre etapas, com **notas** e **tags** por contato.
- **Respostas rápidas:** textos prontos, um clique insere no chat.
- **Persistência:** credenciais e mensagens ficam em `sessions/<id>/`; metadados em `data/app.json`.
  Ao reiniciar, reconecta sozinho (enquanto os arquivos existirem).

## Estrutura

```
server.js              # Express + Socket.IO (orquestra tudo)
src/sessionManager.js  # sessões Baileys (uma por número), emparelhamento por código
src/appStore.js        # metadados (contas, kanban, templates) em JSON
src/serialize.js       # converte objetos do Baileys p/ JSON simples
public/                # front (HTML/CSS/JS puro, sem build)
sessions/              # criado em runtime (credenciais por conta) — NÃO comitar
data/                  # criado em runtime (app.json) — NÃO comitar
```

## Segurança

- Sempre defina `DASHBOARD_PASSWORD` antes de expor na internet.
- As credenciais do WhatsApp ficam em `sessions/`. Não compartilhe essa pasta nem a committe no git.
- Use em rede confiável; o Cloudflare Tunnel já dá HTTPS de ponta a ponta.

## Limitações conhecidas

- Mensagens de mídia aparecem como `[imagem]`, `[áudio]`, etc. (foco em texto neste MVP).
- `syncFullHistory=true` pode demorar no primeiro connect de contas com muito histórico
  (use `SYNC_HISTORY=false` se preferir).
- Contas podem ser banidas por uso não-oficial (veja aviso acima).
