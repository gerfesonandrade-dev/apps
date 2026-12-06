# ROTAS HOB · contexto para retomar (2026-12-06)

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
3. Importador de rotas e telas Enviar/Envios/Rotas: **feitos**, junto com o comando `rota` do bot (ver build-log). Falta rodar o KML real de rotas e confirmar o formato; Mapas (S10 e S11): **feitos**. Usuários e Auditoria: **feitos**. Configurações e importar produtores pelo painel seguem pendentes.
4. Configurar o Supabase real e rodar os testes de RLS lá (hoje usa um stub local); texto da política de privacidade; `/replica-test`.
5. Aberto: reescrever o histórico git de dois nomes reais de produtores enviados em commits antigos (exige force-push, só com autorização do usuário).

## Como rodar
`cd rotas-hob && npm install && cp .env.example .env.local` com `HOB_PANEL_PREVIEW=1`, depois `npm run dev`. Testes com banco: Postgres 16 local na porta 54329 (`pg_ctl` em `/var/tmp/hobpg`, pode cair entre comandos) e `TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:54329/hob_test`.
