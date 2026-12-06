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
| `APP_URL` / `CRON_SECRET` | endereço público do painel (link do `/painel`) e segredo da limpeza diária |
| `TLC_API_URL` / `TLC_API_TOKEN` | API do SmartQuestion para o Início e a conversa. Só no servidor. Sem token, produção mostra "sem conexão" (nunca dados fictícios) |
| `TELEGRAM_BOT_USERNAME` | usuário do bot, sem @ (opcional): mostra o botão "Abrir o bot no Telegram" na tela de entrada |
| `HOB_PANEL_PREVIEW` | `1` mostra o painel de prévia (sem login). Não ligar em produção. |
| `HOB_ALLOW_FAKE_DATA` | `1` permite a camada de dados em memória em produção. Só para teste. |

## Estado

M0 pronto: bot com PIN e busca, painel com esqueleto das 13 telas. Dados em memória com produtores
**fictícios** (`fixtures/`). Nada de dado real neste repositório: gere fixtures com
`node scripts/make-fixtures.mjs`. Próximos passos em `../replica/build-log.md`.

O webhook só funciona com a API do Telegram alcançável. Registre com
`setWebhook` apontando para `/api/telegram/webhook` e `secret_token` igual a `TELEGRAM_WEBHOOK_SECRET`.

## Banco de dados

```bash
npm run migrate                                   # aplica db/migrations/*.sql (DATABASE_URL)
npm run import:produtores -- fixtures/producers   # importa KMLs de produtor como um lote
TEST_DATABASE_URL=postgresql://.../hob_test npm test   # inclui testes de banco e de RLS (apaga dados!)
```

Sem `DATABASE_URL` o app usa a camada de memória com produtores fictícios (`fixtures/`).
Veja `../replica/backend.md` para o que falta configurar (Supabase, bot, Vercel).
