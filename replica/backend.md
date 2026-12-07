# ROTAS HOB · backend

Estado em 2026-12-06. Entrada: `architecture.md`, `schema.sql`. Código em `rotas-hob/`.

## O que está pronto

| Peça | Onde | Verificado como |
| --- | --- | --- |
| Banco: 21 tabelas, 13 funções, RLS, privilégios | `rotas-hob/db/migrations/0001_schema.sql` (cópia do `schema.sql`) e `0002_backend.sql` | aplicado limpo em Postgres 16 com PostGIS 3 |
| Rodar migrações | `npm run migrate` (`scripts/migrate.mjs`) | roda duas vezes sem erro; migração aplicada que muda de conteúdo é recusada |
| Camada de dados Postgres | `src/lib/data/postgres.ts` (mesmo contrato `DataLayer` da de memória) | 20 testes de contrato rodando nas duas camadas, mais os do importador |
| Importador de produtores | `src/lib/import/producers.ts` e `npm run import:produtores -- <pasta>` | lote registrado, retrato por lote, coordenada inválida marcada, mesmo arquivo recusado, lista de apagados respeitada, sem CPF |
| Login do painel pelo Telegram | `/painel` no bot, `/entrar`, `/api/painel/entrar`, `/api/painel/sair` | testado com servidor real e Postgres real (veja "Login") |
| Perfis no painel | `requirePanelUser` e `requireAdmin` em toda página | consulta é redirecionada nas telas de admin; revogado perde a sessão na hora |
| Limpeza diária | `GET /api/cron/limpeza` + `vercel.json` | testado na camada; rota exige `CRON_SECRET` |
| Testes de RLS | `tests/rls.test.ts` | entra como `anon` e `authenticated` e confere o que lê e altera |

Resultado da suíte: **90 testes** com `TEST_DATABASE_URL` (60 sem banco, 30 pulam). 0 vulnerabilidades no `npm audit`.

## Decisão que muda a arquitetura: login do painel

A arquitetura previa **Supabase Auth** (e-mail e senha). Troquei por **link de uso único gerado pelo bot**.

- Quem já está liberado no bot e com a sessão do PIN ativa envia `/painel`. O bot responde com um link (`/entrar?t=…`) que vale 5 minutos e funciona uma vez. Pedir outro link invalida o anterior.
- O link abre uma página com um botão. Só o clique (POST) gasta o link, porque o Telegram abre links sozinho para montar a prévia e isso gastaria o link antes da pessoa.
- O POST confere a origem, troca o link por uma sessão de 8 horas e grava um cookie `httpOnly`, `Secure`, `SameSite=Lax` (`__Host-` em produção). No banco fica só o hash SHA-256 do token.
- Revogar um usuário apaga a sessão do PIN e as do painel na mesma transação.

Por quê: a equipe já vive no Telegram e a arquitetura já dizia "e-mail: nenhum na v1". Assim não há senha para vazar, nem serviço de e-mail, nem conta no Supabase Auth para configurar. A tabela `app_users.auth_user_id` e as políticas de RLS continuam no banco como segunda camada: a API REST do Supabase fica exposta pela chave pública `anon`, e a RLS é o que protege se alguém a usar.

Custo: quem perde acesso ao Telegram perde acesso ao painel. Aceitável para esta equipe; um e-mail de recuperação pode entrar depois.

## O que você precisa fazer (eu não crio contas nem chaves)

1. Criar o projeto no **Supabase**, região São Paulo. Em *Project Settings → Database*, copiar a *connection string* do pooler (porta 6543) para `DATABASE_URL`.
2. `npm run migrate` com `DATABASE_URL` no ambiente. Depois `npm run import:produtores -- <pasta com os KML> --data-dos-dados AAAA-MM-DD`.
3. Criar o bot no BotFather e preencher `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `BOOTSTRAP_ADMIN_CODE`, `PIN_PEPPER` (32+ caracteres), `APP_URL`, `CRON_SECRET`. Todos os nomes estão em `.env.example`, sem valores.
4. Subir no Vercel (região `gru1`), registrar o webhook (`setWebhook` com a URL e o secret) e enviar `/ativar <código>` para virar o primeiro administrador. Depois remova `BOOTSTRAP_ADMIN_CODE`.
5. Ligar os **backups** do Supabase. Os diários vêm no plano Pro; no gratuito não há. Confirme no painel do projeto antes de usar dados reais.

Antes de usar dados reais, o ideal é o banco ser seu e eu rodar os testes de novo apontando para um banco de teste separado (o nome precisa ter "test"; os testes apagam dados).

## Checklist de segurança

- [x] segredos só em variáveis de ambiente; `.env*` no `.gitignore`; nada no bundle do navegador
- [~] entrada validada no servidor: webhook (segredo conferido antes de tudo), token do link (regex), `id` da ficha (formato de UUID), busca (parâmetros SQL, curinga escapado). Sem zod porque as entradas são strings simples; entra quando houver o formulário de envio de arquivo
- [x] autorização em toda leitura e escrita do painel (`requirePanelUser`/`requireAdmin` em cada página, não só no layout) e no bot (`gate` antes de todo handler); testada com usuário de consulta, revogado e cookie inventado
- [~] limites de taxa: busca do bot (30/min), um link de painel por vez, link de 144 bits e uso único. **Falta** limite por IP em `/api/painel/entrar` (com 144 bits o risco prático é só custo de requisição)
- [x] webhook confere o segredo com `timingSafeEqual` antes de criar o bot
- [ ] upload de arquivo: não existe ainda (tela S03 é marco M3), então fica para lá
- [x] nenhum dado pessoal em URL ou log além do link de uso único; CPF nunca é guardado; texto de busca é gravado por no máximo 90 dias (limpeza)
- [x] `npm audit`: 0 vulnerabilidades
- [ ] política de privacidade: precisa listar Supabase, Vercel e Telegram como operadores de dados. Texto a escrever antes de usar dados reais

## O que não se aplica a este projeto

Pagamentos (Stripe), e-mail transacional e OAuth de terceiros não fazem parte do escopo: o bot não cobra ninguém, avisos passam pelo Telegram e o acesso é por Telegram. Integração externa é só a Bot API do Telegram, com o token que você cria.

## O que ainda falta no backend

- **Rotas** (M2): importar o export combinado do SmartQuestion (59 rotas, 900 paradas de produtor e 257 de apoio), versões de rota, `rota <código>` no bot. As tabelas e funções já estão no schema; falta o importador e a tela.
- **Painel de envios** (M3): subir ZIP/KML pelo navegador (Storage), conferir sem aplicar, aplicar, arquivar e restaurar (as funções SQL existem e foram testadas na fase da arquitetura). Aqui entram o Inngest e o limite de tamanho de ZIP.
- **Cron do webhook**: conferir de hora em hora se o `setWebhook` continua certo.
- **Apagar produtor a pedido (LGPD)**: a função SQL existe; falta o botão no painel.
- **Testar no Supabase de verdade** (feito em 2026-12-07 num projeto de teste: 27 de 27, ver abaixo): os testes locais usam um *stub* mínimo dos papéis e do schema `auth` (`db/local/supabase-stub.sql`). Rodar os mesmos testes no banco do Supabase confirma que os privilégios padrão dele são os que o stub imita.

## Conferir a RLS no Supabase real

Não há projeto Supabase criado nem credenciais neste ambiente, então a conferência real depende de você. O script `rotas-hob/scripts/rls-check.mjs` faz tudo sem gravar nada (fixtures numa transação desfeita) e pode rodar até em produção.

1. Crie um projeto (de preferência um de teste, região São Paulo) e aplique o schema:
   ```bash
   cd rotas-hob && DATABASE_URL='postgresql://postgres:SENHA@db.REF.supabase.co:5432/postgres' npm run migrate
   ```
2. Rode a verificação (banco e, se quiser, a API REST pública com a chave `anon`):
   ```bash
   DATABASE_URL='postgresql://postgres:SENHA@db.REF.supabase.co:5432/postgres' SUPABASE_URL='https://REF.supabase.co' SUPABASE_ANON_KEY='CHAVE_ANON' npm run rls:check
   ```
3. O resultado esperado é `26/26` mais as verificações da API (uma por tabela sensível, o insert e a função de apagar). Qualquer ✗ vem com o nome da tabela ou função.

O que ela cobre: papéis `anon`/`authenticated`/`service_role` presentes; RLS ligada em todas as tabelas; `anon` sem privilégio em nenhuma; tabelas só do servidor (PIN, sessões, arquivos de envio, movimento, apagamentos, migrações) sem privilégio para quem usa a API; nenhuma política para `anon`/`public`; escrita só para administrador; funções que alteram dados só para a service role; e, como cada papel, o que consulta, administrador e revogado leem e alteram.

Achados na preparação (corrigidos na migração `0006`): `schema_migrations` não tinha RLS e era gravável por quem está logado; `movimento_atendimentos` e outras tabelas só do servidor mantinham privilégio para `anon` e `authenticated` (a RLS já escondia as linhas); `hob_search_producers` nasceu com EXECUTE para PUBLIC.

Sem conexão direta ao banco (por exemplo, a partir de uma sessão na nuvem), use a versão em SQL: cole `rotas-hob/scripts/rls-check.sql` no SQL Editor e rode. Ela devolve uma tabela com ✓ ou ✗ por verificação (27 no total), não grava nada e desfaz os dados de teste. Foi validada no Postgres local com o stub, com e sem privilégios para os papéis da API, e com defeitos plantados de propósito (todos apareceram como ✗).

**Resultado no Supabase real (projeto de teste, 2026-12-07):** `rls-check.sql` passou 27 de 27. Schema aplicado pelo SQL Editor (migrações 0001 a 0006, todas registradas em `schema_migrations`). Em todas as verificações de comportamento o erro foi `42501` (sem privilégio): no projeto novo os papéis da API não têm privilégio algum nas tabelas, então a exposição pela API é nula, antes mesmo da RLS. Isso também significa que as políticas de leitura de `authenticated` ficam dormentes ali; elas só foram exercitadas no Postgres local, onde o stub dá os privilégios padrão antigos do Supabase (`tests/rls.test.ts`). Se um dia alguém conceder privilégio a esses papéis, rode `rls:check` de novo. Não testado ainda: a API REST com a chave `anon` (a chave salva era a `service_role`, ver build-log) e o aplicativo conectado ao Supabase (`DATABASE_URL` do pooler).

