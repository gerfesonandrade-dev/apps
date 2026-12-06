# ROTAS HOB · arquitetura

Nova versão do bot GS SIS (PHP + arquivos KML). Entrada: `recon.md`, `features.csv`.
Saída: este documento e `schema.sql` (testado: aplica limpo no Postgres 16 e passou num teste
de fumaça de busca, idempotência do webhook, arquivar e restaurar lote, apagar produtor,
coordenada inválida, rota vigente única e privilégios; as funções com PostGIS ficam para testar
no Supabase).

**O que muda:** os KML deixam de ser a base de dados e viram **arquivos de importação**. Tudo
vai para um Postgres, e a busca, a rota e o mapa passam a vir do banco. Isso elimina a
"releitura a cada 5 minutos", permite histórico de versões e dá ao painel e ao bot a mesma fonte.

**O que não muda:** o fluxo do usuário no Telegram (buscar, ficha, mapa, KML, rota), o PIN, a
regra de não corrigir coordenadas e o download fiel do KML.

## 1. Stack

| Camada | Escolha | Por quê |
| --- | --- | --- |
| Web + API + webhook | Next.js (App Router) + TypeScript | Um projeto só atende o painel e o webhook do Telegram. |
| Bot | grammY (`webhookCallback`) | Biblioteca madura para a Bot API, tipada, roda em função serverless. |
| Banco | Postgres no Supabase, região São Paulo | Um banco, sem microserviços. Escala de dados aqui é pequena (697 produtores, 59–64 rotas, ~1.200 paradas). |
| Geografia | PostGIS | `ST_DWithin` para "perto de mim", `geography` para distâncias em metros, índice GiST. |
| Busca | `pg_trgm` + `unaccent` | Código parcial, código curto e nome sem acento, tolerante a erro de digitação. Sem Elasticsearch. |
| ORM | Drizzle | SQL explícito, bom para colunas geradas e `geography`. |
| Auth do painel | Supabase Auth (e-mail + senha) | Bloqueio por tentativas, sessão e CSRF prontos. Substitui a senha caseira do 1.2.0. |
| Auth do bot | Telegram ID + PIN | Mantém o modelo atual. O PIN é argon2id, a sessão fica em `pin_sessions`. |
| Arquivos | Supabase Storage (bucket privado) | Guarda o ZIP/KML original de cada envio, para restaurar e auditar. |
| Jobs | Inngest | Conferir e aplicar um ZIP grande passa do limite de tempo de uma função comum. |
| Mapa (painel) | MapLibre GL + MapTiler | Mapa com sua própria chave. Não usar os tiles do OpenStreetMap em produção, a política deles proíbe uso pesado. |
| Navegação (bot) | Link `google.com/maps/dir/?api=1&destination=lat,lon` e `sendLocation` | Sem chave e sem custo. |
| Hospedagem | Vercel (região `gru1`) | Deploy por git, HTTPS, domínio próprio. O plano gratuito é só para uso não comercial; operação da empresa pede o Pro. |
| E-mail | Nenhum na v1 | Convite e aprovação passam pelo próprio Telegram. |

**Troca possível:** se você quiser continuar em hospedagem PHP, o equivalente é Laravel + MySQL.
Perde-se o PostGIS (a busca por proximidade vira conta manual) e o histórico fica mais caro de
manter. Recomendo o stack acima.

**Descartado de propósito:** a "atualização de código por pacote RSA assinado" (O08). Com deploy
por git e Vercel, o próprio deploy é a atualização. É uma superfície de ataque a menos.

## 2. Banco de dados

`schema.sql` (v1.1), 21 tabelas, todas com `id uuid`, `created_at` e (quando muda) `updated_at`.

| Grupo | Tabelas |
| --- | --- |
| Acesso | `app_users`, `pin_sessions`, `tg_updates`, `callback_tokens` |
| Cadastros | `regions`, `subregions`, `supervisors` |
| Importação | `import_batches`, `import_issues`, `import_changes` |
| Produtores | `producers`, `producer_locations`, `producer_versions`, `producer_erasures` |
| Rotas | `support_points`, `routes`, `route_versions`, `route_stops` |
| Operação | `search_log`, `audit_log`, `app_settings` |

Mais: 1 view (`v_producer_routes`) e 13 funções (mais o gatilho de `updated_at`):

| Função | Para quê |
| --- | --- |
| `hob_search_producers`, `hob_search_support_points` | Busca (código, código curto, nome sem acento, erro de digitação). Cada palavra digitada precisa aparecer, em qualquer ordem; `%` e `_` digitados são escapados. |
| `hob_producers_near` | "Perto de mim": um produtor aparece uma vez só, com a coordenada válida mais próxima. |
| `hob_claim_update` | Idempotência do webhook: ignora update já concluído e reprocessa o que travou há mais de 60 s. |
| `hob_snapshot_producers`, `hob_apply_producer_version` | Retrato dos atributos do produtor por lote, e a volta a um retrato. |
| `hob_set_current_route_version` | Troca atômica da versão vigente de uma rota. |
| `hob_archive_batch`, `hob_restore_batch` | Arquivar e restaurar um lote inteiro: rotas, produtores e coordenadas voltam juntos. |
| `hob_erase_producer` | Apagar um produtor a pedido (LGPD). |
| `hob_role`, `hob_norm`, `hob_like_escape` | Apoio (perfil da RLS, texto de busca, escape de curinga). |

### Decisões que merecem atenção

- **Várias coordenadas por produtor** (`producer_locations`, único em produtor+lat+lon).
  Reproduz a regra atual: o mesmo código em coordenadas diferentes permanece em mais de um
  resultado, sem escolher.
- **Coordenada inválida é gravada, não corrigida.** `is_valid` é coluna gerada
  (`lat` entre −90 e 90, `lon` entre −180 e 180) e `geom` fica nulo. Índices espaciais e a busca
  só olham `is_valid`. A conferência lista cada ocorrência. Reproduz BALSA, CORDEIRO TRANSP,
  LBV MONTEIROPOLIS e EM FRENT POSTO CAMIL.
- **Produtor também tem versões.** `producer_versions` guarda os atributos de cada lote. Sem isso,
  arquivar um envio voltaria as rotas e deixaria os dados do produtor do envio ruim. Quem aplica
  o lote chama `hob_snapshot_producers` logo depois do upsert.
- **O PIN não mora em `app_users`.** O hash fica em `pin_sessions`, que só o servidor lê. Em
  `app_users` o próprio usuário e o admin leem a linha pela API, e um PIN de 4 a 6 dígitos quebra
  offline em segundos se o hash vazar. O hash é argon2id sobre um HMAC do PIN com um segredo
  do servidor (variável de ambiente), então o banco sozinho não basta para quebrá-lo.
- **Apagar produtor** remove a linha (coordenadas e retratos saem em cascata), anonimiza as
  paradas, marca os KML de rota para reescrita (`needs_scrub`) e põe o código em
  `producer_erasures`, que o importador respeita. Sem essa lista, o próximo KML traria o
  produtor de volta.
- **Rota tem versões.** Cada importação cria uma `route_versions`. Só uma por rota é vigente
  (índice único parcial). Aplicar não apaga nada; arquivar e restaurar só mudam qual versão
  é a vigente. Reenviar o mesmo arquivo não duplica (único em `route_id + kml_sha256`).
- **KML original da rota fica em `route_versions.kml_xml`.** Como o export do SmartQuestion
  é um arquivo único com todas as rotas, o importador recorta o `Folder` de cada rota e guarda
  esse trecho como veio. O download embrulha o trecho num `<kml>` válido.
- **CPF não é importado.** O KML traz CPF de cada produtor; o bot nunca usou. Menos dado
  pessoal, menos risco com a LGPD.
- **Tempo:** tudo `timestamptz` em UTC. Datas dos KML (`dd/mm/aaaa hh:mm`) são lidas como
  `America/Sao_Paulo` e convertidas.
- **Dinheiro:** `competitor_price_cents` em centavos inteiros.
- **Parada de rota coerente:** a `check` impede um apoio com produtor ou o contrário. Se um
  produtor for apagado por pedido LGPD, `producer_id` vira nulo e `name_raw` é anonimizado.

### Regras de acesso

Duas camadas, e cada uma tem um dono:

1. **Painel web:** RLS no Supabase. Qualquer usuário ativo lê os dados de consulta; só `admin`
   escreve cadastros, importações, usuários, auditoria e configurações. `hob_role()` é
   `security definer` e lê o perfil de `app_users` pelo `auth.uid()`.
2. **Bot:** roda no servidor com a service role, que **ignora a RLS**. Por isso há **uma checagem
   de autorização por consulta**, numa função só (`requireActiveUser(telegramId)`), chamada no
   início de todo handler e de todo callback. As funções que alteram dados (arquivar, restaurar,
   apagar, snapshot, claim) só a service role executa; as de leitura vão para usuários logados e
   continuam sob RLS. `pin_sessions`, `tg_updates` e `callback_tokens` têm
   RLS ligada e nenhuma policy: só o servidor as toca.

## 3. API

### Webhook de entrada

| Método e caminho | O que faz | Quem chama | Entrada → saída | Fluxo |
| --- | --- | --- | --- | --- |
| `POST /api/telegram/webhook` | Recebe o update, chama `hob_claim_update` (ignora o já concluído), roteia para o handler | Telegram | header `X-Telegram-Bot-Api-Secret-Token` + JSON → sempre `200` | F01–F05 |

### Painel (todas exigem sessão do Supabase e `hob_role()`)

| # | Método e caminho | O que faz | Quem | Fluxo |
| --- | --- | --- | --- | --- |
| 1 | `POST /api/imports/upload-url` | URL assinada para subir o ZIP/KML direto no Storage | admin | F06 |
| 2 | `POST /api/imports` | Cria o lote e dispara a conferência (job) | admin | F06 |
| 3 | `GET /api/imports` | Lista de envios | admin | F06 |
| 4 | `GET /api/imports/:id` | Estado do lote, contagens e `import_issues` | admin | F06 |
| 5 | `GET /api/imports/:id/changes` | O que o lote muda: novos, alterados, ausentes (`import_changes`) | admin | F06 |
| 6 | `POST /api/imports/:id/apply` | Aplica um lote conferido (job) | admin | F06 |
| 7 | `POST /api/imports/:id/archive` | Arquiva: as versões do lote deixam de ser vigentes | admin | F07 |
| 8 | `POST /api/imports/:id/restore` | Restaura: volta a versão anterior como vigente | admin | F07 |
| 9 | `GET /api/users` | Lista usuários | admin | F05 |
| 10 | `POST /api/users/:id/approve` | Autoriza (`status = ativo`, define perfil) | admin | F05 |
| 11 | `POST /api/users/:id/revoke` | Revoga e derruba a sessão de PIN | admin | F05 |
| 12 | `PATCH /api/users/:id` | Muda perfil | admin | F05 |
| 13 | `POST /api/users/:id/reset-pin` | Zera o PIN; o bot pede um novo | admin | F02 |
| 14 | `GET /api/producers?q=&page=` | Busca (mesma função do bot) | ativo | F03 |
| 15 | `GET /api/producers/:id` | Ficha + coordenadas + rotas vigentes | ativo | F03 |
| 16 | `GET /api/producers/:id/kml` | KML com um Placemark | ativo | F03 |
| 17 | `GET /api/producers/near?lat=&lon=&r=` | Perto de um ponto | ativo | F03 |
| 18 | `GET /api/routes` | Lista de rotas vigentes | ativo | F04 |
| 19 | `GET /api/routes/:id` | Resumo, trajeto e paradas em ordem | ativo | F04 |
| 20 | `GET /api/routes/:id/kml` | KML original da versão vigente | ativo | F04 |
| 21 | `POST /api/producers/:id/erase` | Apaga o produtor (LGPD) via `hob_erase_producer` | admin | F06 |
| 22 | `GET /api/audit` | Trilha de auditoria | admin | F05 |
| 23 | `GET /api/settings` / `PUT /api/settings` | Tempo do PIN, página da busca | admin | F02 |

São 23 rotas do painel + o webhook = 24 rotas de API (a última aceita GET e PUT), mais 2 de cron, ou seja, 26 route handlers, e 14 páginas.

### Cron e jobs

| Job | Quando | O que faz |
| --- | --- | --- |
| `import/check` (Inngest) | ao criar o lote | Descompacta com limites, valida, grava `import_issues` e `summary`. Não altera dados vigentes. |
| `import/apply` (Inngest) | ao aplicar | Numa transação por rota: insere versão, troca a vigente, atualiza produtores. |
| `GET /api/cron/limpeza` | diário | Apaga `tg_updates` > 7 dias, `callback_tokens` vencidos, `search_log` > 90 dias, e os originais no Storage de lotes com mais de N dias (grava `storage_purged_at`). Chama o job `route/scrub`. |
| `route/scrub` (Inngest) | quando há `needs_scrub` | Reescreve `kml_xml` sem o Placemark do produtor apagado. |
| `GET /api/cron/webhook` | a cada hora | `getWebhookInfo`; se houver erro de entrega ou URL diferente, refaz `setWebhook` e avisa o admin. |

### Comandos do bot → rota de código

`/start`, `/ativar`, `/pin`, `/sair`, `/meuid`, `/autorizar`, `/revogar`, `/usuarios`, `/painel`,
texto livre (busca), `rota <código> [sufixo]`. **`/atualizar` some**: a base já é atualizada na
hora da aplicação. O comando fica como alias que responde a data do último envio aplicado.

### Telas do painel

| ID | Tela | Rota |
| --- | --- | --- |
| S01 | Login | `/login` |
| S02 | Início (data dos dados, último envio, avisos) | `/` |
| S03 | Enviar arquivos | `/importar` |
| S04 | Conferência de um envio | `/importar/[id]` |
| S05 | Envios (aplicar, arquivar, restaurar) | `/envios` |
| S06 | Usuários | `/usuarios` |
| S07 | Produtores (lista e ficha) | `/produtores`, `/produtores/[id]` |
| S08 | Rotas (lista) | `/rotas` |
| S09 | Rota (paradas) | `/rotas/[id]` |
| S10 | Rota no mapa | `/rotas/[id]/mapa` |
| S11 | Mapa geral | `/mapa` |
| S12 | Auditoria | `/auditoria` |
| S13 | Configurações | `/config` |

## 4. As partes que mordem

- **Importador.** É o maior risco técnico. O `description` do KML é HTML solto, com chaves em
  português, `Último atendimento` em várias linhas e as duas últimas linhas sem rótulo (cidade
  e tipo de coleta). Números usam ponto decimal (`258.0`). O arquivo de rotas tem 5,6 MB. Use
  parser SAX/streaming, desligue DTD e entidades externas (XXE), limite o ZIP (número de
  entradas, tamanho descompactado, nomes de caminho com `..`), aceite KMZ. Teste com os 761
  arquivos reais, como o `VALIDACAO.md` fez.
- **Webhook em serverless.** O Telegram reentrega se a função demorar. A idempotência vem de
  `hob_claim_update(update_id)`: devolve `false` para update já concluído e `true` para o novo
  ou para o que travou há mais de 60 s (marque `done_at` ao terminar). Gravar o `update_id` e
  ignorar qualquer repetição perderia a consulta de quem caiu no meio. Responda `200`
  rápido e faça o trabalho pós-resposta com `after()`. Limites da Bot API: 4096 caracteres por
  mensagem (pagine), `callback_data` de 64 bytes (use `callback_tokens`), cerca de 1 mensagem
  por segundo por chat.
- **PIN.** Apagar a mensagem pode falhar (ela fica no histórico do usuário): login não pode
  quebrar por isso, mas deve avisar a pessoa. O PIN é fraco por natureza; quem protege é o
  bloqueio (5 erros, 15 min), o hash fora de `app_users` e o argon2id com segredo do servidor. O PIN
  digitado trafega pelo Telegram (que não é ponta a ponta nas conversas com bots). O bot só atende conversa **privada**; rejeita grupo.
- **Dados desatualizados.** O dado é um retrato do último export. Toda ficha mostra "dados de
  dd/mm/aaaa" (F-017). Sem isso, alguém decide rota com base em um arquivo velho.
- **LGPD.** Há nome, endereço, coordenada da fazenda e dados comerciais de pessoas. Acesso por
  perfil, `audit_log`, `search_log` com retenção de 90 dias, CPF fora da base e apagamento
  por pedido (F-050). **O dado também está nos ZIPs originais do Storage e no `kml_xml`:** os
  originais são apagados depois de N dias (padrão 90, ver perguntas) e o `route/scrub` limpa os
  KML de rota. `search_log` pode conter o nome buscado, por isso a retenção curta. A chave de instalação e o PIN não entram em log nem em repositório.
- **Duplicidade.** Mesmo código com coordenadas diferentes, mesmo produtor em várias rotas,
  produtores com o mesmo nome e códigos que só diferem no sufixo (`…0001` e `…0002`). Não deduplicar por nome.
- **Fuso e formato.** Datas `dd/mm/aaaa`, UTC no banco, exibição em `America/Sao_Paulo`.
  `lon,lat` no KML, `lat,lon` na tela.
- **Busca.** `unaccent` não é `IMMUTABLE`: por isso o `hob_norm` embrulha a função, senão
  não dá para usá-la em coluna gerada nem em índice (já resolvido no schema).
- **Tempo real.** O bot atual não consulta a coleta; o ROTAS HOB também não na v1. Ligar a API do
  SmartQuestion (F-049) é uma melhoria separada e só faz sentido depois de conferir o que a
  API expõe, o que este recon não verificou.

## 5. Qualidade e operação

- **Testes de referência do importador (F-057).** Os 761 KML reais e os números do `VALIDACAO.md`
  viram teste automático: 697 locais de produtores, 64 rotas, as 4 apoios com latitude inválida,
  a rota 55001 D com 17 produtores em sequência, um produtor presente em 55106 R e 55107 R, e o
  download da rota com os mesmos bytes. Roda a cada mudança no importador.
- **Testes do banco.** O `schema.sql` tem um teste de fumaça (busca, claim, arquivar e restaurar,
  apagar, privilégios) que roda num Postgres limpo; as funções com PostGIS precisam ser testadas
  no Supabase.
- **Monitoramento (F-055).** Registro de erros (Sentry ou equivalente) sem dados pessoais nos
  logs; alerta no Telegram do admin quando uma importação falha ou o webhook acumula erros.
- **Backup.** A recuperação para qualquer ponto no tempo exige o plano Pro do Supabase. No plano
  gratuito, agendar um `pg_dump` diário para o Storage.
- **Adiado (F-058):** limitar um usuário a certas sub-regiões. Hoje todo usuário ativo vê todos
  os produtores. O schema não impede acrescentar isso depois.

## 6. Ordem de construção

| Marco | Entrega | Telas | Tabelas | Rotas | Funcionalidades |
| --- | --- | --- | --- | --- | --- |
| **M0 · fatia vertical** | Importar os 25 KML de produtores por script, subir o webhook, `/start` → PIN → buscar → ficha. Feio, mas ponta a ponta. | B01–B03, B05 | `app_users`, `pin_sessions`, `tg_updates`, `producers`, `producer_locations`, `import_batches` (funções `hob_claim_update`, `hob_search_producers`) | webhook | F-001..F-007, F-011, F-013, F-016 |
| **M1 · acesso e busca (must)** | Autorizar/revogar, bloqueio do PIN, paginação, mapa, como chegar, KML individual, coordenadas inválidas | B02, B04, B05, B07, B08 | `callback_tokens`, `regions`, `subregions`, `supervisors` | webhook | F-008, F-011..F-022 |
| **M2 · rotas (must)** | Importar o export combinado do SmartQuestion, consultar rota, sequência, KML original | B06 | `support_points`, `routes`, `route_versions`, `route_stops` | webhook, `/api/routes*` | F-025..F-028 |
| **M3 · painel (must)** | Login, enviar, conferir, aplicar, arquivar, restaurar, usuários | S01–S06 | `import_issues`, `import_changes`, `producer_versions`, `producer_erasures`, `audit_log` (funções `hob_archive_batch`, `hob_restore_batch`, `hob_erase_producer`) | `/api/imports*`, `/api/users*` | F-031..F-038, F-041..F-043, F-050, F-051, F-056, F-057 |
| **M4 · should** | Perfis, pedido de acesso com botão, rotas do produtor, painel de consulta, mapa da rota, versões, auditoria | S07–S10, S12 | `search_log` | restante da lista | F-009, F-010, F-023, F-029, F-030, F-037, F-039, F-044..F-046, F-052..F-055 |
| **M5 · could** | Perto de mim, mapa geral, configurações, alerta de dados velhos, API do SmartQuestion | B09 (nova), S11, S13 | `app_settings` | `/api/producers/near`, `/api/settings` | F-024, F-040, F-047..F-049 (F-058 adiado) |
| **Virada** | Rodar o novo bot em paralelo, comparar as mesmas consultas (códigos, nomes, `rota 55001`, `rota 55106 R`), trocar o webhook do bot e desligar o PHP | todos | — | — | — |

**Critério de aceite do M0:** um produtor de referência (código e nome definidos nos testes, fora deste documento) devolve o mesmo produtor que o
bot atual, com as mesmas coordenadas.

## 7. Três maiores riscos

1. **Fidelidade do importador** com o export real (5,6 MB, duplicados, 46 coordenadas inválidas,
   HTML solto). Se o parser errar, o bot manda alguém para o lugar errado.
2. **Bot sem estado em serverless** (idempotência, PIN, callbacks forjados, mensagem do PIN).
   É onde está a segurança de acesso.
3. **Confiança nos dados.** A fonte continua sendo um export manual. O mais provável é a base
   ficar velha, e não quebrar.

## 8. Perguntas em aberto (assumi o padrão)

| Pergunta | Padrão assumido |
| --- | --- |
| Endereço do painel e do webhook | subdomínio de `gssis.com.br` (por exemplo `rotas.gssis.com.br`) apontando para a Vercel, com um registro CNAME |
| Criar um bot novo ou trocar o webhook do atual na virada | bot novo para testar; na virada, trocar o webhook do bot definitivo |
| Perfis | `admin` (escreve) e `consulta` (lê). Hoje só existem admin e autorizado |
| PIN | continua, 4 a 6 dígitos |
| CPF | não importar |
| Quem pode apagar produtores (LGPD) | só admin |
| Chave do MapTiler | você cria a conta e fornece a chave |
| Retenção dos ZIPs originais no Storage | 90 dias após o lote ser substituído ou arquivado |
| Limite de buscas por usuário | 30 por minuto |
| Texto do bot | Português, com o nome **ROTAS HOB** em todas as mensagens |

**Próximo passo:** `/replica-design` (tokens e componentes do painel e das mensagens do bot).
