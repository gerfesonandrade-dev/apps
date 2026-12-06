# ROTAS HOB

Bot de Telegram e painel para produtores e rotas de coleta. Plano em `../replica/`.

```bash
cd rotas-hob
npm install
npm test                 # 182 testes (51 só rodam com TEST_DATABASE_URL)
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

### Importar rotas pelo painel

Com `DATABASE_URL` configurado, o administrador usa **Enviar** (`/importar`) e **Envios** (`/envios`):

1. envia o KML de rotas do SmartQuestion (ou um ZIP/KMZ com KML dentro, até 4 MB; o navegador comprime o KML antes de enviar);
2. confere: rotas novas, alteradas, ausentes e avisos. **Nada vigente muda ainda**;
3. aplica (uma transação; a rota nova vale na hora) ou descarta. Dá para arquivar e restaurar um envio aplicado.

Importe os **produtores antes**: as paradas só ligam à ficha se o produtor já existe. Isso também se faz pelo painel
(envie o ZIP com os KMLs de produtores; o painel reconhece sozinho se é de rotas ou de produtores) ou, no servidor, com
`npm run import:produtores`. Envio que ninguém aplica nem descarta é apagado pela limpeza diária depois de 7 dias.
O arquivo enviado fica guardado só até aplicar ou descartar (tabela `import_files`); o KML de cada rota
fica em `route_versions.kml_xml`. Rotas que não vêm num envio continuam como estão.

Testes: `npm test` (vitest) e `npm run e2e` (Playwright contra o servidor real; ver `e2e/painel.e2e.cjs` para preparar o banco e o servidor).
O plano está em `../replica/test-plan.md` e os bugs em `../replica/bugs.md`.

Mapas: `/rotas/[id]/mapa` (trajeto e paradas) e `/mapa` (todos os produtores, com rota à escolha), em
Leaflet com tiles do OpenStreetMap. Só coordenadas válidas são desenhadas.

Sem `DATABASE_URL` o app usa a camada de memória com produtores fictícios (`fixtures/`).
Veja `../replica/backend.md` para o que falta configurar (Supabase, bot, Vercel).
