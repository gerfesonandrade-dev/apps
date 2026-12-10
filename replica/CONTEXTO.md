# ROTAS HOB · contexto para retomar (atualizado em 2026-12-10)

## PASSAGEM DE BASTÃO (2026-12-10): leia isto primeiro

**Perfil do usuário.** Não técnico. Responder em português, tratar por "o senhor", passos curtos com o que clicar e o que esperar, sem jargão. Segredos nunca passam pelo chat (digitados só no painel dele). Não abrir pull request sem pedido.

**O objetivo real.** ROTAS HOB é o novo GS SIS (redesenho e funções novas). O usuário quer melhorar design e funções usando o que já existia. O deploy é só a etapa de colocar no ar; ele perguntou "o que estamos realmente fazendo?" e escolheu receber a lista do que falta antes de decidir entre "continuar o deploy" e "melhorias". **Perguntar qual dos dois ele quer antes de seguir.**

**Estado do código.** Branch `claude/great-fermi-f3i6ci`, último commit de código `5dcafa9` (`build` = `next build --webpack`, ver abaixo), tudo no GitHub. O aviso do hook de "N commits não enviados" é falso (referência local velha): confirme com `git ls-remote origin refs/heads/claude/great-fermi-f3i6ci` contra `git rev-parse HEAD`. O repositório `gerfesonandrade-dev/apps` é **público**.

**Estado do deploy (Hostinger, plano Business, conta com 28 sites).**
- Site `rotashob.com.br` (o usuário da conta vem de `hosting_websites_list`; tipo Node.js/Next.js, Node 22, build `npm run build`, raiz do app = raiz do zip). **Publicado e respondendo**: `/login` dá 200 com os quatro cabeçalhos de segurança; `/api/saude` dá **503 `{"ok":false}` porque não há `DATABASE_URL`** (variáveis de ambiente ainda não criadas pelo usuário no hPanel).
- O deploy pelo GitHub (instalação Git `gerfesonandrade-dev`, ativa) compilava e depois falhava com "Deployment failed unexpectedly", sem causa explicada. O **deploy automático pelo Git foi apagado** nesse site a pedido do usuário ("esquecer do git"). O que funcionou foi o **envio por arquivo**.
- Servidor da Hostinger tem glibc antiga: o SWC nativo do Next 16 não carrega, por isso o script `build` usa `--webpack` (não voltar ao Turbopack).
- **Como atualizar o site (envio por arquivo):** (1) `git archive --format=zip -o nome_AAAAMMDD_HHMMSS.zip HEAD:rotas-hob`; (2) `hosting_files_generate-upload-url` (usuário da conta e domínio acima) e envio TUS por `curl` (POST com `Upload-Length`, depois PATCH com os bytes) para `public_html`; (3) `hosting_nodejs_start-build` com `source_type: "archive"`, `archive_path` = nome do zip, `app_type: "next"`, `node_version: 22`, `root_directory: "."`, `output_directory: ".next"`, `build_script: "build"`, `package_manager: "npm"`; (4) acompanhar com `hosting_get-deployment` (a saída é enorme). Depois `curl https://rotashob.com.br/api/saude`.
- Rede do ambiente de nuvem "Rotas": foram liberados `srv542-files.hstgr.io` (upload; o número do servidor `srvNNN-files` pode mudar, use o host que `generate-upload-url` devolver) e `rotashob.com.br`.
- O conector da Hostinger mudou de formato: as ferramentas agora são `execute-read`, `execute-write`, `execute-destructive` (e `multi-execute-*`); `execute` e `multi-execute` antigos não existem mais. Carregue com ToolSearch.
- O hook de proxy bloqueia `hostinger.com`; o guia `hostinger.com/headless/skill.md` não abre daqui (a cópia local do plugin foi usada).

**O que falta para o app funcionar de verdade (ordem; o usuário recebeu esta lista):**
1. Supabase de **produção**, região **São Paulo**, plano com backup (Pro). O de teste (`rotas-hob-teste`, EUA) não deve receber dado real. Rodar `rotas-hob/db/supabase-setup.sql` e depois `rotas-hob/scripts/rls-check.sql` (esperado 27 de 27). Os dois arquivos foram enviados ao usuário. Pegar a string do **Transaction pooler** (porta 6543) = `DATABASE_URL`. **Não sabemos se o usuário já fez este passo.**
2. Criar no hPanel (Node.js → Variáveis de ambiente) `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `BOOTSTRAP_ADMIN_CODE`, `PIN_PEPPER`, `CRON_SECRET`, `APP_URL=https://rotashob.com.br`, `TLC_API_URL`, `TLC_API_TOKEN`. Nunca `HOB_PANEL_PREVIEW` nem `HOB_ALLOW_FAKE_DATA`. Os 4 segredos já foram gerados pelo usuário (Parte 2). Depois: `/api/saude` deve dar 200 `{"ok":true}`.
3. Webhook do Telegram (`npm run webhook`, no computador do usuário; o token do bot só lá).
4. Primeiro admin: `/ativar <BOOTSTRAP_ADMIN_CODE>` no bot; depois apagar `BOOTSTRAP_ADMIN_CODE`.
5. Carga de dados pelo painel: produtores (CSV), rotas (KML), movimento (.xlsm).
6. Tarefa diária no hPanel (Cron Jobs) chamando `/api/cron/limpeza` com `Authorization: Bearer <CRON_SECRET>`.
7. Teste final com dados reais e a SmartQuestion.
Roteiros completos: `replica/deploy-hostinger.md` e `replica/deploy.md`.

**Pendências de segurança.**
- O segredo de rede "Supabase rotas-hob-teste (apikey anon)" no ambiente "Rotas" provavelmente guarda a chave `service_role`: o usuário deve apagá-lo, girar a chave no Supabase e salvar só a anon/publishable (o app em si não usa chave nenhuma, só a `DATABASE_URL`).
- O histórico git tem dois nomes reais de produtores em commits antigos e o repositório é público: reescrever histórico exige autorização explícita e push forçado.
- Servidor compartilhado com 27 outros sites (limite de memória/processos dividido). Se ficar lento ou cair, a saída é um VPS.
- O usuário mencionou `@supabase/supabase-js`: o app **não** usa e não deve usar (as tabelas estão fechadas para anon/authenticated de propósito, migração 0006).

**Ferramentas de acesso remoto ao computador do usuário.** Nenhuma pasta dele está disponível para sessões na nuvem (`list_computer_folders` volta só `cannot_be_used`, motivo `not_available`). Tudo que for no computador dele (webhook, `psql`) é ele quem roda, com o comando que você passar.

---

(O restante abaixo é o contexto de 2026-12-06; onde divergir da seção acima, vale a seção acima.)

Branch de trabalho: `claude/great-fermi-f3i6ci` (tudo commitado e enviado, último commit `715e1f4`). Sem PR aberto.
Commits: terminar com `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` e `Claude-Session: https://claude.ai/code/session_014HcxdekwPcRGxGBUingQQL`.

## O que é
Bot do Telegram + painel para consultar produtores e rotas (KML) numa operação de coleta de leite (centro 5055). Nome novo: ROTAS HOB (antes GS SIS). A TLC se chama **SmartQuestion** em textos, relatórios e telas (API e comandos não mudam).

## Onde está cada coisa
- `rotas-hob/` app Next.js 16 + grammY + Postgres (Supabase em produção). README, `.env.example`, tests (182, 51 só rodam com `TEST_DATABASE_URL`).
- `replica/` architecture, backend, build-log, features.csv, design (tokens, components.md), clone-screens.
- `gssis/atualizacao-1.24.53/` patch, teste PHP e LEIAME da atualização do GS SIS (sem os arquivos completos).
- Painel: login pelo bot (`/painel` gera link de 5 min, uso único, cookie de 8 h). Início = operação do dia com dados reais do SmartQuestion (cache 60 s). Conversa com o SmartQuestion só para admin, só leitura (lista fechada de comandos).

## GS SIS (PHP, produção em gssis.com.br)
- Versão ao vivo: **1.24.53** (aplicada). A API devolve `vehicle`, `driver` e `motorista` por viagem.
- Ainda **não chegam** `reason` (motivo de PC/NC) e `liters` (litros coletados): o `movimento.xlsx` importado não traz colunas com os nomes esperados. Decisão do usuário: a **macro da extensão** do SmartQuestion será treinada para puxar esses dados. Falta ver o código/arquivo da extensão.
- Atualização: HTML assinador (JSZip) leva o pacote dentro; o usuário sobe o `chave.zip` e clica em Gerar ZIP assinado; depois Atualizar sistema > Conferir > Aplicar. A chave nunca passa pelo chat. Nunca pedir a senha do painel no chat (login é formulário).
- Fonte do GS SIS está no ZIP enviado pelo usuário (`/root/.claude/uploads/.../e182d39e-kml.zip`); `Core.php` traz cadastro de placas/motoristas reais: **não commitar**.

## Regras de privacidade
Nunca commitar nomes ou códigos reais de produtores, nem nomes de motoristas. Dados de teste e fixtures são fictícios. Antes de cada commit: varrer o diff contra os nomes dos KML reais (pasta `kml/` do scratchpad). O token do SmartQuestion fica só no servidor (`TLC_API_TOKEN`).

## Decisões
- Continuar em gssis.com.br por enquanto; migrar para rotashob.com.br depois (nada no código está preso ao domínio: `APP_URL`, `TLC_API_URL`). Na troca: sessões, webhooks do Telegram, MCP/conectores e links de mapa antigos precisam ser refeitos.
- Nova logo: ainda não enviada. Hoje usa `rotas-hob/public/brand/` (manual de marca).

## Pendências (ordem sugerida)
1. Parte 3: treinar a macro da extensão (motivo de PC/NC, litros, nome do motorista). A extensão não guarda token: envia ao servidor.
2. Redesenhar lista e ficha de produtores com mais cuidado (hoje só no estilo novo).
3. Importador de rotas e telas Enviar/Envios/Rotas: **feitos**, junto com o comando `rota` do bot (ver build-log). Falta rodar o KML real de rotas e confirmar o formato; Mapas (S10 e S11): **feitos**. Usuários, Auditoria, Configurações e importar produtores pelo painel: **feitos**.
4. Configurar o Supabase real e rodar os testes de RLS lá (hoje usa um stub local); texto da política de privacidade; `/replica-test`.
5. Aberto: reescrever o histórico git de dois nomes reais de produtores enviados em commits antigos (exige force-push, só com autorização do usuário).

## Como rodar
`cd rotas-hob && npm install && cp .env.example .env.local` com `HOB_PANEL_PREVIEW=1`, depois `npm run dev`. Testes com banco: Postgres 16 local na porta 54329 (`pg_ctl` em `/var/tmp/hobpg`, pode cair entre comandos) e `TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:54329/hob_test`.
