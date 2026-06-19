# Bolão Copa 2026 ⚽

Bolão da Copa do Mundo FIFA 2026. Login só com nome, palpite dos placares dos
próximos jogos (com bandeiras dos times), ranking automático por pontos e área
do organizador para lançar os resultados. UI moderna e minimalista.

Backend Node.js (Express + SQLite) que serve o frontend e a API no mesmo
processo — pensado para rodar numa LXC do Proxmox e ser exposto via Tailscale.

## Funcionalidades

- **Login só com nome** — sem senha; identidade guardada via token no servidor.
- **Próximos jogos** com bandeira de cada time, grupo, horário e estádio.
- **Palpite de placar** com auto-save; **trava no horário do jogo** (kickoff).
- **Ranking ao vivo**: placar exato = 10 pts, acertou o vencedor = 5 pts.
- **Área do organizador** (`/admin.html`) protegida por token para lançar
  resultados; o ranking recalcula sozinho.
- **Assíncrono e multiusuário**: cada um palpita do seu dispositivo; o servidor
  é a fonte da verdade (SQLite).

## Estrutura

```
bolao/
├── server/
│   ├── server.js   # Express: API + arquivos estáticos
│   ├── db.js       # SQLite (schema, seed, queries, pontuação)
│   └── seed.js     # CLI: (re)carrega as partidas do seed JSON
├── public/
│   ├── index.html  # app do participante
│   ├── app.js
│   ├── admin.html  # área do organizador
│   ├── admin.js
│   └── styles.css
├── data/
│   └── matches.seed.json   # tabela de jogos (72 partidas da fase de grupos)
├── deploy/
│   ├── setup.sh        # instalador para a LXC
│   ├── bolao.service   # unit do systemd
│   └── DEPLOY.md       # guia Proxmox + Tailscale
├── .env.example
└── package.json
```

## Rodar localmente

```bash
npm install
ADMIN_TOKEN=segredo npm start
# abre em http://localhost:3000  (admin em /admin.html)
```

Variáveis de ambiente (todas opcionais — veja `.env.example`):
`PORT`, `HOST`, `ADMIN_TOKEN`, `BOLAO_DB`, `BOLAO_SEED`, `PTS_EXACT`, `PTS_OUTCOME`.
Se `ADMIN_TOKEN` não for definido, um token aleatório é gerado e impresso no log.

## API (resumo)

| Método | Rota | Auth | Descrição |
|---|---|---|---|
| POST | `/api/login` | — | `{name}` → cria/retorna usuário + token |
| GET | `/api/matches` | — | lista de jogos (com `locked`/`finished`/`result`) |
| GET | `/api/predictions` | Bearer | palpites do usuário |
| PUT | `/api/predictions/:id` | Bearer | `{home,away}` (rejeita se jogo travou) |
| DELETE | `/api/predictions/:id` | Bearer | apaga palpite |
| GET | `/api/ranking` | — | ranking com pontos |
| POST | `/api/admin/result` | X-Admin-Token | `{matchId,home,away}` |
| DELETE | `/api/admin/result/:id` | X-Admin-Token | reabre o jogo |

## Compartilhar a plataforma

Imagem de preview pronta em [`public/og-image.png`](public/og-image.png)
(1200×630) e as meta tags Open Graph/Twitter já estão no `index.html` — ao colar
o link em apps que geram preview, aparece o card. (Fonte do card:
`assets/og-card.html`.)

> O preview **automático** só aparece se o app que monta o card conseguir
> acessar a URL. Como a plataforma roda na sua tailnet (privada), crawlers
> externos (WhatsApp etc.) não alcançam — nesse caso anexe a imagem
> `og-image.png` e cole o texto abaixo, **ou** habilite `tailscale funnel` para
> deixar público. Se publicar numa URL pública, troque `og:image` pela URL
> absoluta da imagem.

**Texto sugerido para divulgar (é só trocar o link):**

> 🏆 *Bolão da Copa 2026* tá no ar!
> Entra só com o seu nome, palpita o placar dos próximos jogos e dispute o
> ranking ao vivo. Placar exato = 10 pts, acertar o vencedor = 5 pts.
> Os palpites fecham no apito inicial de cada jogo — corre! 👇
> https://SEU-LINK.ts.net

Versão curta: *“Bolão da Copa 2026 ⚽ — entra com seu nome, palpita os placares e
sobe no ranking. Palpite fecha no início do jogo. → SEU-LINK”*

## Deploy

Veja [`deploy/DEPLOY.md`](deploy/DEPLOY.md) — passo a passo para LXC no Proxmox
e exposição via `tailscale serve`.

## Tabela de jogos

`data/matches.seed.json` contém as 72 partidas da fase de grupos (datas em UTC,
`kickoff_utc`). Os confrontos foram levantados de fontes públicas (Wikipedia/
ESPN/FIFA) — **confira contra a fonte oficial antes de abrir o bolão**, pois o
sorteio/resultados podem ter ajustes. Para atualizar, edite o JSON e rode
`npm run seed`.
