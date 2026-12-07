# Roteiro de deploy: Vercel + Supabase + Telegram

> **Hospedagem escolhida: Hostinger (Business Web Hosting).** Siga `deploy-hostinger.md` no lugar do passo 3 e das partes de Vercel; os demais passos valem. Este arquivo continua válido para Vercel.

Tudo aqui é feito por você, nas suas contas. Eu não crio conta, chave nem token. Cada passo diz o que esperar ao final. **Não pule a ordem.**

Resumo da arquitetura: o painel e o bot são o mesmo app Next.js (pasta `rotas-hob/`). O Telegram chama `POST /api/telegram/webhook`; o painel abre por link de uso único do bot; uma tarefa diária (`/api/cron/limpeza`, 06:17 UTC) limpa dados vencidos; o banco é o Postgres do Supabase, acessado direto pelo servidor (a API REST do Supabase não é usada).

## 0. Antes de começar

- [ ] **Projeto Supabase de produção.** O projeto de teste (`rotas-hob-teste`) pode virar o de produção se você preferir, mas o recomendado é criar um novo, **região São Paulo**, e deixar o de teste só para testes. No de produção os dados serão reais (CPF não entra; coordenadas de propriedades entram), então:
  - ligue os **backups diários** (plano Pro). No gratuito não há backup: não use dado real nele.
  - guarde a senha do banco num gerenciador de senhas.
- [ ] **Vercel:** plano **Pro** é o indicado, porque a Hobby é para uso não comercial. O app roda na Hobby tecnicamente (a tarefa diária e o limite de 60 s da importação cabem nela).
- [ ] **O código a publicar.** O trabalho está na branch `claude/great-fermi-f3i6ci`. Decida: (a) publicar a partir dela, ou (b) integrar na `main` antes. Eu não abro pull request sem você pedir.
- [ ] **Bot do Telegram** (BotFather). Se ainda não existe, no Telegram fale com `@BotFather`: `/newbot`, escolha nome e usuário (termina em `bot`). Guarde o **token** e o **@usuário**.

## 1. Banco de produção (Supabase)

1. Crie o projeto (região São Paulo) e anote o **Reference ID**.
2. **SQL Editor → New query** → cole o conteúdo de `rotas-hob/db/supabase-setup.sql` (as migrações 0001 a 0006 juntas; `npm run bundle:sql` o refaz quando houver migração nova) → **Run**. Esperado: `Success. No rows returned`.
   - Quando houver migração nova (0007 em diante), rode o arquivo da migração no SQL Editor, ou `npm run migrate` de um computador com a conexão ao banco.
3. Confira a segurança: cole `rotas-hob/scripts/rls-check.sql` no SQL Editor → **Run**. Esperado: `27 de 27 verificações passaram`.
4. Pegue a **string de conexão**: botão **Connect** (topo) → **Transaction pooler** (porta **6543**). Ela se parece com
   `postgresql://postgres.<REF>:<SENHA>@aws-0-sa-east-1.pooler.supabase.com:6543/postgres`.
   Troque `[YOUR-PASSWORD]` pela senha. Esta é a sua `DATABASE_URL`. É **segredo**: só vai no cofre de variáveis da Vercel.
   - Use o **pooler**, não a conexão direta: as funções da Vercel abrem muitas conexões curtas, e a direta (porta 5432) é só IPv6 no plano gratuito.
5. **Chaves da API do Supabase não são necessárias.** O app não usa `anon` nem `service_role`. Se alguma chave `service_role` foi colada em algum lugar durante os testes, gire-a em *Project Settings → API Keys*.

## 2. Segredos que você inventa

Gere cada um num terminal (cada linha dá um valor diferente):

```bash
openssl rand -base64 48 | tr -d '=+/' | cut -c1-48   # PIN_PEPPER (mínimo 32; trocar invalida todos os PINs)
openssl rand -hex 32                                  # TELEGRAM_WEBHOOK_SECRET (só A-Z a-z 0-9 _ -)
openssl rand -hex 24                                  # CRON_SECRET (mínimo 16)
openssl rand -hex 8                                   # BOOTSTRAP_ADMIN_CODE (você digita no Telegram; use só uma vez)
```

Guarde os quatro valores no gerenciador de senhas.

## 3. Projeto na Vercel

1. **Add New → Project** → importe o repositório `gerfesonandrade-dev/apps`.
2. **Root Directory:** `rotas-hob` (o repositório tem outras pastas na raiz). **Framework:** Next.js (detectado). **Build command:** o padrão (`npm run build`). **Node:** 22 ou 20.
3. **Production Branch:** a branch decidida no item 0.
4. **Environment Variables** (marque só **Production**; não marque Preview, para que uma pré-visualização nunca fale com o banco nem com o bot reais):

| Variável | Valor | Observação |
| --- | --- | --- |
| `DATABASE_URL` | string do pooler (passo 1.4) | segredo |
| `TELEGRAM_BOT_TOKEN` | token do BotFather | segredo |
| `TELEGRAM_BOT_USERNAME` | usuário do bot, sem `@` | aparece na tela de login |
| `TELEGRAM_WEBHOOK_SECRET` | passo 2 | segredo |
| `BOOTSTRAP_ADMIN_CODE` | passo 2 | **remova depois do passo 6** |
| `PIN_PEPPER` | passo 2 | segredo; não troque depois sem avisar a equipe |
| `CRON_SECRET` | passo 2 | a Vercel o envia como Bearer na tarefa diária |
| `APP_URL` | `https://<seu-dominio>`, sem barra no fim | defina **depois** do primeiro deploy, quando souber o endereço (ou já use o domínio próprio) |
| `TLC_API_URL` | `https://gssis.com.br/kml/telegram/admin.php` | leitura do SmartQuestion |
| `TLC_API_TOKEN` | token da API do SmartQuestion | segredo; **só no servidor** |
| `HOB_CENTROS` | `5055,5059` | opcional; é o padrão |

   **Não defina** `HOB_PANEL_PREVIEW` nem `HOB_ALLOW_FAKE_DATA`: são só para desenvolvimento (sem `DATABASE_URL` em produção o app se recusa a subir, de propósito).
5. **Deploy.** A região das funções (`gru1`, São Paulo) e a tarefa diária já estão em `rotas-hob/vercel.json`. Esperado: build verde. Anote o endereço (`https://<projeto>.vercel.app`).
6. Volte em **Settings → Environment Variables**, defina `APP_URL` com esse endereço e faça **Redeploy**.
7. (Opcional) **Settings → Domains:** use um domínio seu, ajuste o DNS como a Vercel mostrar e atualize `APP_URL`.

## 4. Ligar o bot (webhook)

No **seu computador** (o token não deve passar por chat). Com o repositório baixado e `npm install` feito em `rotas-hob/`:

```bash
TELEGRAM_BOT_TOKEN='...' TELEGRAM_WEBHOOK_SECRET='...' APP_URL='https://<seu-dominio>' npm run webhook
```

Esperado: `webhook registrado em https://<seu-dominio>/api/telegram/webhook`. Para conferir depois (não muda nada):

```bash
TELEGRAM_BOT_TOKEN='...' npm run webhook -- --info
```

Deve mostrar a URL, `pendentes: 0` e nenhum `ultimoErro`.

## 5. Primeiro administrador

1. No Telegram, abra o bot e envie `/ativar <BOOTSTRAP_ADMIN_CODE>`. Esperado: "✅ Você é o administrador." (o bot apaga a sua mensagem com o código.)
2. Crie o PIN quando ele pedir (duas etapas).
3. **Imediatamente:** na Vercel, **apague `BOOTSTRAP_ADMIN_CODE`** e faça Redeploy. Sem a variável, `/ativar` nunca mais funciona.
4. Envie `/painel` ao bot, abra o link (uso único) e confira que o painel abre. Cada pessoa nova manda `/meuid` ao bot e você a autoriza em **Usuários**.

## 6. Carregar os dados (no painel, como administrador, em **Enviar**)

Nesta ordem, conferindo cada tela antes de **Aplicar**:

1. **Cadastro de produtores** (CSV do SAP). CPF, RG, e-mail, telefone e nascimento não são lidos nem guardados. Informe a **data dos dados**.
2. **Rotas** (KML do SmartQuestion com todas as rotas), depois de aplicar os produtores, para as paradas ligarem à ficha.
3. **Movimento** (planilha Base de Dados `.xlsm`). Litros, motivo de PC e NC aparecem na ficha de cada produtor.

## 7. Teste de fumaça (10 minutos)

- [ ] No bot: buscar um produtor pelo código e pelo nome; aparece a ficha, o mapa e "Como chegar".
- [ ] No bot: `rota <código>`; as paradas aparecem na ordem.
- [ ] No painel: **Produtores**, **Rotas**, **Mapa** (os pontos aparecem), **Auditoria** (mostra as importações).
- [ ] Com um segundo usuário de perfil **consulta**: não vê Usuários, Envios, Auditoria nem Configurações.
- [ ] Tarefa diária: em **Settings → Cron Jobs** da Vercel, rode `/api/cron/limpeza` ao menos uma vez; resposta `ok: true`.
- [ ] `npm run webhook -- --info`: `pendentes: 0` e sem erro.
- [ ] Inicial do painel: aparece o aviso de dados parados só se passou do limite configurado.

## 8. Depois do deploy

- **Backups:** confirme no painel do Supabase que estão ligados e **teste uma restauração** num projeto de teste antes de depender deles.
- **Privacidade:** complete `replica/privacidade-minuta.md` (itens `[confirmar]`) e liste Supabase, Vercel e Telegram como operadores de dados antes de usar dados reais.
- **Monitorar:** falha de importação gera aviso no Início do painel e mensagem aos administradores no Telegram. Vercel → **Logs** mostra erros do servidor (os logs não trazem nome de produtor nem texto de arquivo).
- **Trocar segredos:** `TELEGRAM_WEBHOOK_SECRET` e `CRON_SECRET` podem ser trocados a qualquer hora (mude na Vercel, redeploy, e rode `npm run webhook` de novo para o webhook). `PIN_PEPPER` invalida todos os PINs; só troque se necessário e avise a equipe.
- **Reverter:** na Vercel, **Deployments → ⋯ → Promote to Production** num deploy anterior. As migrações só andam para frente; não reverta o banco sem backup.
- **Extensão do SmartQuestion (GS SIS):** o fluxo antigo do movimento continua como está e não depende deste deploy.

## 9. O que ainda não foi testado

- O app rodando contra o Supabase real (só o schema e a RLS foram conferidos lá; o app foi testado contra Postgres local com 342 testes e 34 casos de ponta a ponta).
- A API do SmartQuestion e o Telegram de verdade (os testes usam respostas simuladas).
- O desempenho da importação do KML de rotas (~5,6 MB) na Vercel; o limite de corpo de requisição é de 4,5 MB e o navegador comprime antes de enviar.
- Tiles do OpenStreetMap em navegador real e leitor de tela.

Se algo falhar em qualquer passo, me mande a mensagem de erro (sem segredos) e o número do passo.
