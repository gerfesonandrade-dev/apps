# Revisão de segurança (2026-12-07)

Feita à mão sobre o código da branch (a skill automática falhou: o histórico não tem base comum com `origin/HEAD`). Cobre acesso, sessão, entradas, banco, segredos e dependências. **Não substitui** teste de invasão nem a revisão do RLS no Supabase real.

## Achados e correções

| # | Gravidade | Achado | Situação |
| --- | --- | --- | --- |
| 1 | S2 | O chat da TLC no painel repassava qualquer `callback` que o administrador enviasse. A promessa era só leitura (botão que altera dado "nem chega ao navegador"), mas um administrador do ROTAS HOB podia montar à mão um callback de alteração e subir de privilégio na TLC. | Corrigido: cada botão sai assinado (HMAC ligado ao usuário, chave `TLC_API_TOKEN`, sem estado); callback sem assinatura válida é recusado antes de chamar a TLC. 3 testes. |
| 2 | S3 | `/ativar` sem limite de tentativas enquanto não há administrador (a janela do primeiro acesso). | Corrigido: 5 erros por pessoa em 15 min bloqueiam novas tentativas. Teste. Resta: o limite fica na memória do processo; use um código longo e aleatório (24+ caracteres) e apague `BOOTSTRAP_ADMIN_CODE` depois do primeiro administrador. |
| 4 | S1 | O export real de rotas traz `CPF: <11 dígitos>` na descrição de cada produtor. O KML da rota era guardado como veio e entregue no download a qualquer usuário ativo (o texto anterior desta revisão dava isso como aceitável). | Corrigido depois (BUG-009): o CPF é removido ao ler a rota, antes de guardar; a limpeza diária reescreve KML antigo; testado com o arquivo real. |
| 3 | S3 | Sem cabeçalhos de segurança. | Corrigido em `next.config.mjs`: `frame-ancestors 'none'`, `base-uri`, `form-action 'self'`, `object-src 'none'`, `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`. Conferido no servidor e nos 32 casos e2e. |

## O que foi conferido e está certo

- **Acesso:** toda página e rota de API chama `requirePanelUser`/`requireAdmin` ou `getPanelUser` junto do dado; consulta é barrado nas telas e nas APIs de administrador (casos e2e AC-N1 a N8, inclusive o corpo bruto da resposta).
- **Sessão do painel:** link de uso único de 5 min, troca por POST com checagem de origem, cookie `httpOnly` + `Secure` + `SameSite=Lax` + `__Host-`, só o hash do token no banco, 8 h, derrubada ao revogar. Prévia sem login só liga sem `DATABASE_URL`.
- **PIN:** argon2id sobre HMAC com segredo do servidor, bloqueio por erros, sessão por inatividade; o texto do PIN é apagado do chat.
- **Webhook e cron:** segredo conferido em tempo constante antes de qualquer trabalho; cron exige segredo de 16+ caracteres.
- **SQL:** todas as consultas são parametrizadas; os dois únicos identificadores dinâmicos (`hob_archive_batch`/`hob_restore_batch`) vêm de uma lista fixa; curingas de LIKE são escapados.
- **Entrada de arquivos:** 4 MB comprimido, 3 × o limite do KML descompactado (gzip e ZIP), 5.000 entradas por ZIP, nomes de entrada validados, DOCTYPE e entidades XML recusados; CPF nunca é lido.
- **XSS:** texto do banco é escapado no Telegram e renderizado como texto no painel; popups do mapa usam `textContent` (caso e2e SG-N1 com nome malicioso).
- **Botões do bot:** tokens de uso por usuário e com validade; Aprovar/Recusar confere o perfil na hora do clique.
- **Privacidade:** mensagens de erro e posição do usuário não são gravadas; apagamento LGPD cobre KML guardado, trajeto, conferências e buscas.
- **Dependências:** `npm audit --omit=dev` sem vulnerabilidades. Varredura de padrões de segredo no repositório: nada.

## Riscos que ficam (precisam de ambiente real)

1. **RLS e papéis do Supabase:** testado só em Postgres local; falta rodar `tests/rls.test.ts` e conferir as políticas no projeto real, e que a chave de serviço nunca vai ao navegador.
2. **Limites em memória** (chat TLC, `/ativar`): em vários servidores sem estado compartilhado cada instância conta separado. Para a escala atual (equipe pequena) basta; se crescer, mover para o banco.
3. **CSP sem restrição de scripts:** o Next usa scripts embutidos; uma CSP com `script-src` pede nonce por requisição. Os XSS conhecidos estão cobertos por escape; CSP completa fica como endurecimento futuro.
4. **Tiles do OpenStreetMap** são um serviço externo (o navegador do usuário envia o IP e a origem do painel a eles).
5. **Backups e Storage do provedor** guardam dados que o apagamento LGPD não alcança.
