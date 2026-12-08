# Roteiro de deploy na Hostinger (Business Web Hosting)

Este roteiro **substitui o passo 3 e adapta o 4, o 5 e o 8** de `deploy.md` (que foi escrito para a Vercel). Os outros passos valem como estão: Supabase de produção (passo 1), segredos (passo 2), primeiro administrador (5), carga dos dados (6) e teste de fumaça (7).

## O que a Hostinger Business oferece e o que isso significa para o app

Fontes: páginas de suporte da Hostinger, consultadas por busca em 2026-12-07 (não consegui abrir as páginas inteiras daqui, então **confirme cada número no seu painel**).

| Tema | O que a Hostinger diz | Efeito no ROTAS HOB |
| --- | --- | --- |
| Node.js em plano Business | Aplicativos Node.js (inclui Next.js) em planos Business e Cloud, até 5 sites por plano | serve |
| Versões | Node 18, 20, 22 e 24 | use **22** |
| Deploy | Pelo GitHub (repositório privado serve; uma conta GitHub por plano) ou por envio de arquivos | usar GitHub |
| Subpasta do repositório | Campo **Root directory** nas configurações de build | `rotas-hob` |
| Next.js | Framework `next`, script de build `build`, saída `.next`, sempre servidor (modo standalone); o arquivo de entrada é ignorado | serve |
| Tempo de cada requisição | cortada em 120 s | as importações têm teto de 60 s: cabem |
| Processos e memória | limite de processos e de memória **compartilhado** entre os sites do plano | só este app no plano, se possível |
| Segundo plano | não há processo sempre ativo nem WebSocket de entrada | o bot usa **webhook**, não precisa de nenhum dos dois |
| Tarefas agendadas | **Avançado → Cron Jobs**; um comando por tarefa, até 255 caracteres | substitui o `vercel.json` (passo 4 abaixo) |
| Banco | PostgreSQL próprio não existe em Business; conectar a um externo é suportado (há guia para Supabase) | o banco continua no Supabase |

**Três pontos a verificar logo no primeiro deploy** (o roteiro tem o teste de cada um):
1. **Porta de saída para o banco.** Há um relato de usuário (não oficial) de hospedagem Hostinger sem alcançar um Postgres de porta incomum. A porta do pooler do Supabase é 6543. O teste é abrir `/api/saude`: deve responder `{"ok":true}`. Se der 503, veja o item 6 de "Se algo falhar".
2. **Cabeçalhos de segurança.** O app os define em `next.config.mjs` (não pode ser embutido em outro site, etc.). A documentação da Hostinger diz que ela gera um `next.config.mjs` padrão; se o seu for ignorado, esses cabeçalhos somem em silêncio. O teste é o `curl -I` do passo 6 abaixo.
3. **Módulo nativo do PIN** (`@node-rs/argon2`). Ele baixa um binário pronto para Linux; o teste é criar o PIN no passo 5 de `deploy.md`.

## 1. Antes

- [ ] Plano **Business Web Hosting** ativo, com o **domínio** apontado (a Hostinger dá SSL gratuito; o Telegram só entrega a endereços HTTPS). Se puder escolher, use o datacenter do **Brasil**.
- [ ] Supabase de produção pronto e com a `DATABASE_URL` do **pooler** (`deploy.md`, passo 1).
- [ ] Os quatro segredos gerados (`deploy.md`, passo 2).
- [ ] Decidida a branch (veja a explicação no chat: a Hostinger publica **uma** branch do GitHub; `main` é o mais arrumado). Eu não abro pull request sem você pedir.
- [ ] Conta GitHub conectada ao hPanel (um plano liga uma conta só).

## 2. Criar o app no hPanel

1. hPanel → **Websites → Add website** → **Node.js Apps** (o nome exato muda; procure "Node.js"). Escolha **Import Git Repository** e autorize o GitHub.
2. Repositório: `gerfesonandrade-dev/apps` · Branch: a decidida.
3. **Build settings** (confira cada campo):
   - **Framework preset:** Next.js
   - **Root directory:** `rotas-hob`
   - **Node.js version:** 22.x
   - **Build command:** o padrão do preset (`npm run build`; o `build` do projeto já gera os estilos antes do Next)
   - **Output directory:** `.next` · **Entry file:** em branco (ignorado)
4. **Environment variables** (as mesmas da tabela de `deploy.md`, passo 3.4): `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET`, `BOOTSTRAP_ADMIN_CODE`, `PIN_PEPPER`, `CRON_SECRET`, `APP_URL` (`https://seu-dominio`, sem barra), `TLC_API_URL`, `TLC_API_TOKEN`, e opcional `HOB_CENTROS`. **Não** crie `HOB_PANEL_PREVIEW` nem `HOB_ALLOW_FAKE_DATA`. Se uma variável for criada depois do primeiro build, **refaça o deploy** (Deployments).
5. **Deploy.** Esperado: build verde e o site no ar no seu domínio. Se falhar: abra o log do build e veja "Se algo falhar".

## 3. Domínio e SSL

Em **Domains**, ligue o domínio ao app Node.js e confirme o cadeado (SSL). `APP_URL` precisa ser exatamente esse endereço. Se mudar o domínio, mude `APP_URL`, refaça o deploy e rode o webhook de novo.

## 4. Tarefa diária (substitui o `vercel.json`)

hPanel → **Avançado → Cron Jobs** → nova tarefa, uma vez por dia (por exemplo 03:17), comando (uma linha só, até 255 caracteres):

```bash
curl -fsS -H "Authorization: Bearer SEU_CRON_SECRET" https://seu-dominio/api/cron/limpeza
```

Troque `SEU_CRON_SECRET` e o domínio pelos seus valores. O segredo fica visível para quem tem acesso ao hPanel; é aceitável. Esperado ao rodar a mão: `{"ok":true,...}`. Sem essa tarefa, os dados vencidos (buscas de 90 dias, movimento de 120, envios parados de 7) **não são apagados**, e o aviso de dados desatualizados não sai.

## 5. Webhook do Telegram

Igual a `deploy.md`, passo 4 (`npm run webhook`, no seu computador), com `APP_URL` do seu domínio. Depois, `npm run webhook -- --info` deve mostrar a URL, `pendentes: 0` e nenhum erro. Se o firewall ou o Cloudflare da Hostinger bloquear o Telegram, o `--info` mostra o erro em `ultimoErro`.

## 6. Conferências de fumaça específicas

```bash
curl -s https://seu-dominio/api/saude
```
Esperado: `{"ok":true}` (o app alcançou o banco). `{"ok":false}` com 503 = sem banco.

```bash
curl -sI https://seu-dominio/login | grep -i -E "content-security-policy|x-frame-options|x-content-type-options|referrer-policy"
```
Esperado: as quatro linhas. **Se faltarem**, a Hostinger ignorou o `next.config.mjs`: me avise; eu movo os cabeçalhos para um arquivo `src/proxy.ts`, que não depende dessa configuração.

Depois siga `deploy.md`, passos 5 a 7 (primeiro administrador, dados, teste de fumaça).

## 7. Atualizações

Com a branch ligada, a Hostinger refaz o deploy ao enviar código novo se a opção de deploy automático estiver ligada; senão use **Deployments → Redeploy**. Migração de banco nova (0007 em diante) é aplicada **antes** do deploy, no SQL Editor (`npm run bundle:sql` regenera o arquivo único).

## Se algo falhar

1. **Falha no build:** leia o log. "package.json not found" = Root directory errado (`rotas-hob`). "Turbopack is not supported on this platform" (visto no primeiro deploy real, 2026-12-08: o servidor tem glibc antigo e o binário nativo do SWC não carrega): o `build` do projeto já usa `next build --webpack`; se voltar a aparecer, confira se o script `build` em `rotas-hob/package.json` ainda tem `--webpack`.
2. **Site abre mas dá erro 500:** quase sempre falta variável. Confira `DATABASE_URL` e refaça o deploy.
3. **Login pelo bot não abre o painel:** `APP_URL` diferente do endereço real, ou o bot sem `TELEGRAM_BOT_USERNAME`.
4. **O bot não responde:** `npm run webhook -- --info` (URL errada, segredo diferente, erro de entrega).
5. **PIN falha ao criar:** módulo nativo `@node-rs/argon2` não carregou; log do app mostra o erro de carga. Me mande o texto.
6. **`/api/saude` dá 503:** `DATABASE_URL` errada ou saída para o banco bloqueada. Teste a string no seu computador com `psql`. Se funcionar lá e não na Hostinger, abra chamado perguntando se a saída para `pooler.supabase.com` na **porta 6543** está liberada; a alternativa é a mesma string do pooler no modo **sessão** (porta 5432).
7. **Memória ou processos estourados** (erro 503 ou processo reiniciando): o limite é compartilhado no plano. Deixe só este app no plano; se continuar, a saída é um VPS.

## O que continua sem teste

O app rodando de fato na Hostinger; o Telegram e o SmartQuestion de verdade; a importação do KML de rotas (5,6 MB) por lá. A rota `/api/saude` e o script do webhook foram testados só localmente.
