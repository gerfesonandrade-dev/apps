# ROTAS HOB

Bot de Telegram e painel para produtores e rotas de coleta. Plano em `../replica/`.

```bash
cd rotas-hob
npm install
npm test                 # 34 testes
npm run dev              # painel em http://localhost:3000 (prévia, dados fictícios)
```

## Variáveis de ambiente (`.env.example`)

| Variável | Para quê |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | token do BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | segredo conferido em todo POST do webhook (`X-Telegram-Bot-Api-Secret-Token`) |
| `BOOTSTRAP_ADMIN_CODE` | código de uso único para `/ativar` (só vale enquanto não existe admin) |
| `PIN_PEPPER` | segredo do servidor misturado ao PIN antes do argon2id (mínimo 32 caracteres) |
| `HOB_PANEL_PREVIEW` | `1` mostra o painel de prévia (sem login). Não ligar em produção. |
| `HOB_ALLOW_FAKE_DATA` | `1` permite a camada de dados em memória em produção. Só para teste. |

## Estado

M0 pronto: bot com PIN e busca, painel com esqueleto das 13 telas. Dados em memória com produtores
**fictícios** (`fixtures/`). Nada de dado real neste repositório: gere fixtures com
`node scripts/make-fixtures.mjs`. Próximos passos em `../replica/build-log.md`.

O webhook só funciona com a API do Telegram alcançável. Registre com
`setWebhook` apontando para `/api/telegram/webhook` e `secret_token` igual a `TELEGRAM_WEBHOOK_SECRET`.
