# ROTAS HOB · build log

Código em `rotas-hob/`. Camada de dados **provisória, em memória**, com produtores fictícios
(`rotas-hob/fixtures/`). O `/replica-backend` troca por Postgres sem mexer em tela nem em handler.
Dados reais nunca entram no repositório.

## Marco M0 (fatia vertical) e casca do painel · 06/12/2026

| ID | Tela / fluxo | Estado | O que falta / observação |
| --- | --- | --- | --- |
| B01 | `/start`, `/ativar` (primeiro admin) | feito | código de uso único em `BOOTSTRAP_ADMIN_CODE`; a mensagem com o código é apagada |
| B02 | PIN (criar, entrar, expirar, bloquear, `/pin`, `/sair`) | feito | hash argon2id sobre HMAC com segredo do servidor; estado em memória |
| B03 | Busca em texto livre | feito | código, código curto, nome sem acento, qualquer ordem; limite de 30/min |
| B04 | Lista paginada com botões presos ao usuário | feito | |
| B05 | Ficha, Mapa, Como chegar, Baixar KML | feito | várias coordenadas válidas listadas sem escolher; inválida some com aviso |
| B06 | Rota (`rota 55001`) | **não feito** | responde "ainda não disponível"; é o marco M2 |
| B07 | Como chegar | feito | link de navegação, sem chave |
| B08 | `/meuid`, `/autorizar`, `/revogar`, `/usuarios`, `/ajuda`, `/atualizar` | feito | `/painel` fica para o M3 |
| S01 | Login | parcial | tela estática desabilitada; login real no M3 |
| S02 | Início | feito | números da base, aviso de idade dos dados (7 dias) |
| S03 | Enviar | parcial | só a rota e o texto "em construção" |
| S04 | Conferência | parcial | idem |
| S05 | Envios | parcial | idem |
| S06 | Usuários | feito | autorizar, revogar, perfil e zerar PIN, com as regras de proteção |
| S07 | Produtores (lista, busca, ficha) | feito | falta o botão de apagar (M3). Estados: vazio, carregando, erro, não encontrado, nome longo, 390 e 1440 px |
| S08 | Rotas | parcial | em construção (M2) |
| S09 | Rota | parcial | em construção (M2) |
| S10 | Rota no mapa | feito | trajeto, paradas numeradas e aviso de paradas fora do mapa |
| S11 | Mapa geral | feito | pontos de produtores e rota destacada à escolha |
| S12 | Auditoria | feito | lista paginada, filtro por grupo, nome de quem fez |
| S13 | Configurações | feito | 5 ajustes com faixa e padrão; valem no bot na próxima mensagem |

**Telas:** 3 feitas (S02, S07 lista, S07 ficha) e 11 em esqueleto, de 14 rotas de página.
**Funcionalidades essenciais (must):** 20 feitas, 3 parciais, 15 pendentes, de 38.

### Verificação

- `npm test`: 34 testes (parser de KML, segurança do XML, PIN, bloqueio, sessão, busca, ficha,
  botões de outra pessoa, idempotência do webhook, administração de usuários).
- `npm run typecheck` e `next build` limpos; `npm audit` sem vulnerabilidades.
- 36 verificações de página (8 telas, 390 e 1440 px, claro e escuro): 0 erros de console, 0 violações
  do axe (WCAG 2 A/AA), sem rolagem horizontal. Tabulação e busca só por teclado conferidas.
- Parser lido contra os KML reais, localmente: **31 produtores, 0 ignorados, 0 CPF guardado.**
- Capturas em `replica/clone-screens/`.

### O que foi mais difícil do que parecia

- **Dados fictícios nas fixtures.** Duas rodadas: nomes aleatórios se repetiam e quebravam testes de
  busca. Agora são únicos e determinísticos.
- **Webhook.** O grammY chama `getMe` antes de conferir o segredo. A rota agora confere o header
  primeiro (401 sem trabalho). Com o segredo certo ela precisa alcançar a API do Telegram, o que
  este ambiente não permite, então **o webhook real não foi exercitado de ponta a ponta**;
  os handlers foram testados com a API simulada.
- **`features.csv`.** Cinco linhas tinham vírgula no texto sem aspas e liam colunas deslocadas.
  Corrigido; os totais por prioridade mudaram (must 38, should 14, could 6).
- **Tailwind com os tokens:** `p-5` = 24px, `p-6` = 32px (escala dos tokens, não a padrão do Tailwind).

### Próximo

M1 (acesso e busca completos) tem pouco a fazer além do botão Aprovar/Recusar. O caminho crítico é
M2 (importador do export combinado de rotas) e o backend real. Recomendo `/replica-backend` agora.

## Marca aplicada (2026-12-06)

Manual de Identidade ROTAS HOB aplicado: paleta nos tokens claro e escuro (contraste AA: 35 e 36 pares, 0 falhas), Montserrat itálico para títulos, JetBrains Mono para códigos, logo no menu e no login, favicon, imagem de compartilhamento (OG) e avatar do bot em `public/brand/`. Verificado: typecheck, 34 testes, build, axe sem violações em claro/escuro, 390 e 1440 px, sem erro de console nem rolagem horizontal.

Pendências da marca:
- Os arquivos do manual são imagens (PNG derivadas de JPEG). Fiz versões com fundo transparente, mas para impressão (45 mm / 12 mm) e uso em tamanho grande precisamos dos vetores (SVG/AI) originais.
- A assinatura da logo diz "BOT TLC". Nos textos do sistema o nome é SmartQuestion; confirmar se a arte ganha uma variante sem a assinatura.

## Backend (2026-12-06)

Camada Postgres, migrações, importador de produtores, login do painel pelo Telegram, limpeza diária e testes de RLS. Detalhes, decisões e o que depende de você em `replica/backend.md`. Verificação: 90 testes (com banco), typecheck, build, `npm audit` sem vulnerabilidades, fluxo completo do painel num servidor real com Postgres real (link de uso único, cookie, perfis, revogação, saída).

Mais difícil do que parecia: o stub local do Supabase. Sem os privilégios padrão e o uso do schema `extensions`, os testes de RLS falhavam por motivos que não existem no Supabase de verdade. Isso fica anotado como risco: rodar a suíte no banco real do Supabase fecha a dúvida.

## Painel de operação (2026-12-06)

Início redesenhado conforme as referências: menu lateral em trilho, busca no topo, hero com % coletado, saídas de rota com pontualidade, últimas coletas, PC e NC do dia, produtores 48h+, SOS e ações, volume médio e veículos em rota. Dados reais do SmartQuestion (API v1.24.x) via servidor, com cache de 60 s; conferido contra `/saidas` e o assistente.

Conversa com o assistente do TLC em gaveta: só admin, só leitura (lista fechada de comandos, nunca envia `confirmado`, descarta botões que alteram dados, 20 msgs/min, mesma origem).

Verificação: typecheck, testes, build, axe 0 violações (claro/escuro, 390 e 1440, com a gaveta aberta), sem erro de console.

Lacunas (dependem da API do TLC): motivo de PC/NC não é enviado; só placas (sem nome de motorista); sem litros coletados (usa volume programado e média por produtor). A tela já mostra o motivo quando o campo `motivo`/`reason`/`justificativa` passar a vir.

Segurança: o token do TLC tem acesso de serviço aos dados do administrador. Fica só no servidor (`TLC_API_TOKEN`).

Mais difícil do que parecia: a primeira leitura faz 8 chamadas à API (~6 s); por isso o cache de 60 s com deduplicação e o skeleton na navegação.

Mesmo estilo nas demais páginas (2026-12-06): `PageHeader` (sobretítulo + título Montserrat), lista e ficha de produtores em cartões, tabela com cabeçalho em caixa-alta, busca arredondada, estados vazio/carregando/não encontrado. Verificado: typecheck, 105 testes, build, axe 0 violações (claro/escuro, 390/1440), sem rolagem horizontal. As telas ainda em construção (Rotas, Mapa, Envios, Usuários, Auditoria, Configurações) usam o mesmo cartão e ganham conteúdo nos marcos M2 em diante.

## Revisão de design e UX (2026-12-06)

Revisão com telas reais em 1440 e 390 px, claro e escuro. Mudanças:
- **Erro de leitura corrigido:** rota com saída prevista para mais tarde (ex.: 23:00) aparecia como "Sem saída" em vermelho. Agora é "Aguardando" até passar do horário + 30 min. O resumo do hero diz quantas estão atrasadas sem saída e quantas aguardam.
- Linha inteira vermelha na tabela removida (só a etiqueta de situação carrega a cor).
- Celular: tabela de saídas vira lista de cartões (antes cortava "Atrasada 50…"), indicadores em 2 colunas, logo sem quebrar, botão do SmartQuestion só com ícone.
- Menu lateral mais largo (o rótulo "Configurações" não cabe em 96 px).
- Nome "SmartQuestion" em todos os textos da tela (botões, conversa, avisos).
- Entrar e abrir o painel: nova moldura de marca (faixa navy + cartão, passos numerados, botão para abrir o bot).
- Verificação: typecheck, testes, build, axe 0 violações (claro/escuro, 390/1440, incluindo login e entrar), sem rolagem horizontal.
Pendente do design: a "nova logo" não chegou; a tela usa os arquivos do manual em `public/brand/`. Trocar é substituir os PNG (ou um SVG) e rodar o build.

## Importador de rotas e telas de envio (2026-12-06)

M2 e M3 do importador: o KML de rotas do SmartQuestion entra pelo painel, é conferido e só então aplicado.

- `src/lib/kml/routes.ts`: recorta cada rota do export combinado no texto original (o download devolve o trecho como veio), lê paradas na ordem, trajeto e distância. Coordenada fora da faixa é gravada e marcada, nunca corrigida.
- `src/lib/import/`: `upload.ts` (KML, KMZ/ZIP, gzip; limites de arquivos, bytes e nome de entrada), `routes.ts` (comparar e aplicar), `batches.ts` (enviar → conferir → aplicar/descartar/arquivar/restaurar). Mesmo conteúdo que a versão vigente não cria versão nova; versão antiga fica e volta com o arquivar.
- Coordenadas de produtor que vêm no arquivo de rotas entram como `rota_kml`, somadas às existentes. A conferência conta quantas são novas e avisa se for uma parte grande da base.
- LGPD: produtor apagado a pedido não volta (parada anonimizada, Placemark removido do KML guardado). O arquivo enviado é apagado ao aplicar ou descartar.
- Telas: Enviar, Conferência, Envios, Rotas (lista, ficha, download do KML). Migração `0003_import_flow.sql`.

Verificação: 173 testes (com banco), typecheck, build, axe 0 violações em 14 telas (1440 e 390 px), sem rolagem horizontal. Fluxo completo num servidor real com Postgres real e PostGIS: enviar arquivo errado, enviar o certo, aplicar, ver a rota, baixar o KML, arquivar, restaurar, e perfil de consulta barrado. Arquivo sintético de 59 rotas e 1.239 paradas: conferir ~0,2 s, aplicar ~0,4 s.

**Risco aberto:** o formato foi escrito a partir do recon (`Folder` por rota com "Trajeto Planejado" e "Pontos Planejados"). O KML real de rotas não estava disponível nesta sessão; falta rodá-lo e conferir distância, tipo dos apoios e contagens (59 rotas, 900 paradas de produtor, 257 de apoio).

Mais difícil do que parecia: o limite de 4,5 MB do corpo de requisição na Vercel (o KML tem ~5,6 MB). Solução: gzip no navegador; o caminho definitivo é URL assinada para o Storage.

Fora desta rodada (feito depois, ver as seções abaixo): comando `rota` do bot, mapa, histórico de versões na tela, importar produtores pelo painel, retenção/limpeza de envios antigos.

## Comando `rota` no bot (2026-12-06)

`rota 55001` e `rota 55106 R` agora respondem com o resumo (planejada em, distância, contagens, data dos dados) e dois botões: **Ver produtores** (paradas em ordem, código copiável, mensagens divididas antes do limite de 4.096 caracteres, HTML escapado) e **Baixar KML** (o trecho da rota como veio, num `<kml>` válido). Sem a letra, se o código tem mais de uma versão o bot pergunta qual. Mesmo controle de acesso e limite por minuto da busca; a consulta entra no log de busca como `rota 55001 D`. 9 testes novos no harness do bot. Sem rotas importadas, o bot avisa para pedir o envio a um administrador.

## Mapas (2026-12-06)

`/rotas/[id]/mapa` (S10) desenha o trajeto planejado e as paradas numeradas na ordem de visita (círculo laranja = produtor, quadrado azul = apoio); o popup abre a ficha do produtor. `/mapa` (S11) mostra todas as coordenadas válidas de produtores como pontos e deixa escolher uma rota para destacar (`?rota=`). Ponto com coordenada fora da faixa não é desenhado: a tela avisa quantos ficaram de fora. Rota sem trajeto desenhável (ausente ou com ponto inválido) mostra só as paradas.

Leaflet com tiles do OpenStreetMap (atribuição visível, sem chave). Popups montados com DOM e `textContent`, nunca HTML em texto. Dados novos: `RouteDetail.track` e `listMapPoints()` na camada de dados (memória e Postgres, com `ST_AsText` do trajeto), cobertos pelo teste de contrato.

Verificação: testes de contrato, typecheck, build, axe 0 violações nas telas de mapa (1280 e 390 px), sem erro de console. Os tiles do OSM não carregam no sandbox (sem internet): conferir no navegador real. Para volume alto de uso, trocar por provedor de tiles próprio (a política do OSM não é para tráfego pesado).

## Usuários e Auditoria (2026-12-06)

**Usuários (S06, só administrador):** lista com situação, perfil e se o PIN está definido; ações por linha: autorizar (ou autorizar de novo), tornar administrador, passar para consulta, zerar PIN e revogar. Regras em `src/lib/admin/users.ts`: ninguém revoga nem rebaixa a si mesmo, e nunca sobra o painel sem administrador ativo. Revogar e zerar PIN encerram as sessões do painel da pessoa. O resultado volta na URL como código (`?r=`), nunca texto livre.

**Auditoria (S12, só administrador):** registros do mais recente ao mais antigo, com o nome de quem fez, rótulo legível, link para o envio ou a rota quando existe e detalhes simples (só valores curtos). Filtro por grupo (usuários, envios, rotas, produtores, acesso ao painel) e paginação de 30. Os comandos `/autorizar` e `/revogar` do bot agora também deixam registro (`via: bot`).

Dois defeitos achados no caminho e corrigidos: a camada de memória devolvia o próprio objeto do usuário (uma mudança alterava quem já tinha lido o dado antes; o Postgres não tinha esse problema) e o `Button` de tamanho `sm` virava 64px de altura, porque nesta escala `min-h-8` vale `--space-8`. Também corrigi a linha F-046/F-048 do features.csv, que o commit dos mapas tinha trocado de lugar.

Verificação: 200 testes com banco (regras, leitura da auditoria nas duas camadas, bot), typecheck, build, axe 0 violações e sem rolagem horizontal em 1280 e 390 px, e fluxo real contra Postgres: autorizar, mudar perfil, zerar PIN, revogar, e a trilha mostrando cada passo. Ainda não registra na auditoria: troca de PIN pelo bot e saída do painel.

## Configurações (2026-12-06)

`/config` (S13, só administrador) edita cinco ajustes guardados em `app_settings`: sessão do PIN (padrão 30 min), erros antes do bloqueio (5), tempo de bloqueio (15 min), resultados por página (8) e buscas por minuto por pessoa (30). Cada um tem faixa (ex.: página de 3 a 20); o servidor valida tudo e, se um campo falhar, **nada é salvo** (sem corrigir em silêncio). O bot lê os ajustes a cada mensagem (uma consulta pequena), então a mudança vale na hora, sem reiniciar. Sem ajuste salvo vale o padrão. A auditoria registra só o que mudou de fato (`busca.pagina: 8 → 12`); salvar sem mudança não registra. Ficam de fora, de propósito: sessão do painel (8 h) e prazo do link (5 min). A chave `dados.reindexar_min` do seed não é usada e não aparece.

Verificação: 215 testes com banco, typecheck, build, axe 0 violações (1280 e 390 px), e fluxo real no Postgres: salvar, valor inválido (nada salvo, mensagem com o campo) e a auditoria.

## Importar produtores pelo painel e limpeza de envios (2026-12-06)

A tela **Enviar** agora aceita KMLs de produtores (ZIP com os arquivos, até 5.000 KMLs e 4 MB) além do KML de rotas, e reconhece o tipo sozinha: se o arquivo tem rotas, é de rotas (um KML de rotas também tem pontos, por isso rotas são testadas primeiro); senão, se tem produtores, é de produtores. Mesmo fluxo das rotas: **conferir** (nada muda) → **aplicar** (uma transação) → arquivar/restaurar.

A conferência de produtores mostra: produtores no arquivo, novos, alterados, sem mudança, coordenadas novas (e quantas fora da faixa) e apagados a pedido do titular (pulados). Cada código conta uma vez; o código repetido no arquivo só traz outra coordenada. A conferência e a aplicação usam as mesmas regras (`changed`, mesma ordem), e um teste garante que os números batem. Como o KML não traz a data dos dados, a tela pede a **data dos dados** (padrão hoje; futuro é recusado) e ela vira o "Dados de…" no bot e no painel.

O núcleo da aplicação (`applyProducersTx`) agora é reaproveitado pelo script de servidor e pelo painel; `record` decide quem grava mudanças e avisos (o painel já gravou na conferência, sem duplicar). CPF continua sendo descartado na leitura e o arquivo guardado é apagado ao aplicar.

**Limpeza:** o cron diário apaga envio parado (enviado, conferindo, conferido, falhou) há mais de 7 dias, com o arquivo guardado, que pode ter CPF; registra `importacao.expirar` na auditoria. Envio aplicado nunca é apagado.

Dois defeitos achados: empurrar um ZIP com mais de ~1.800 arquivos pequenos de uma vez estourava a pilha do fflate (virava "ZIP corrompido"); agora é empurrado em pedaços de 64 KB, e o limite subiu de 50 para 5.000 arquivos, testado nos dois lados do limite. E o seletor de arquivo da tela de envio tinha `min-h-8` (64 px nesta escala), como o `Button` sm.

Verificação: 224 testes com banco (conferir, números batem com aplicar, data dos dados, mesmo arquivo duas vezes, mudança de nome, arquivar e restaurar, LGPD, CPF fora das tabelas, limpeza), typecheck, build, e fluxo real no navegador: enviar o ZIP, conferir, aplicar, reenviar (recusado); axe sem violações.
**Risco aberto:** o formato real do KML de produtores em ZIP (nomes dos arquivos, quantidade) não foi visto aqui; testado com as fixtures fictícias de 30 arquivos.

## Histórico de versões da rota (2026-12-06)

A ficha da rota (`/rotas/[id]`) ganhou a seção **Histórico de versões**: cada envio que trouxe o KML da rota diferente criou uma versão. A tabela mostra quando foi enviada, a situação (vigente, anterior ou de envio arquivado), a data planejada, a distância, as paradas e, para administrador, o link para o envio. Arquivar um envio mantém a versão dele na lista, marcada, e a anterior volta a ser a vigente. Dado novo na camada de dados: `listRouteVersions` (Postgres e memória, esta só com a vigente), coberto no contrato das duas camadas e no teste com dois envios reais (arquivar e restaurar).

Verificação: 227 testes com banco, typecheck, build, axe sem violações, e fluxo no navegador com dois envios reais da mesma rota (uma parada a menos no segundo).

## QA geral (/replica-test) (2026-12-06)

Plano em `replica/test-plan.md` (fluxos F01 a F07 do recon, mais transversais) e bugs em `replica/bugs.md`. Novo: `rotas-hob/e2e/` com uma suíte Playwright (27 casos) que roda contra o servidor de verdade com Postgres: acesso e permissões (sem sessão, vencida, revogada, cookie com lixo, perfil consulta, Origin), **vazamento na resposta bruta** (o Next redireciona no cliente depois de já ter começado a transmitir, então conferi que o corpo não traz dado), envio e conferência de produtores e rotas, arquivos inválidos e grandes, duas abas e duplo clique no Aplicar, XSS no nome de produtor (busca, ficha e mapa), usuários, configurações (inclusive só por teclado), mapas, busca com entradas hostis, axe em todas as telas, rolagem horizontal a 390 px e erro de console ou 5xx. `npm run e2e:seed` prepara o banco; `npm run e2e` roda.

Resultado: 231 testes vitest e 27 e2e passando. Bugs: 1 novo achado pelo e2e (404 padrão em inglês e sem estilo, S3, corrigido) e 4 achados antes e registrados (memória devolvia referência, botão sm de 64 px, ZIP com milhares de arquivos, linhas trocadas no features.csv). Um furo do plano: o segredo do webhook do Telegram não tinha teste; agora tem. Nenhum S1 ou S2 aberto.

Não testado, por depender do que o ambiente não tem: Telegram real, Supabase real com RLS, tiles do OpenStreetMap, leitor de tela, rede lenta, KML real de rotas e de produtores.

## Apagar produtor a pedido do titular (LGPD) (2026-12-06)

Achado ao preparar a política de privacidade: a função `hob_erase_producer` só **marcava** os KML de rota para reescrita e nada reescrevia; não havia tela para apagar; a conferência de envios, os avisos e a busca digitada guardavam nome e código; e o trajeto planejado seguia passando pela coordenada da casa. Registrado como BUG-006 (S1, corrigido).

Agora, na ficha do produtor, o administrador abre "Apagar este produtor…", digita o código e confirma. Numa transação só: remove o cadastro (e em cascata coordenadas e retratos), anonimiza as paradas (inclusive as sem ligação), apaga das conferências e dos avisos o que mostrava nome e coordenada, apaga as buscas digitadas com o código ou o nome, reescreve os KML de rota guardados sem o Placemark dele **e sem o vértice do trajeto que passa pela casa** (também na coluna `track`), e põe o código na lista de bloqueio. Uma rota reenviada depois já nasce sem ele. A auditoria guarda só um hash curto do código. A limpeza diária reescreve o que ainda estiver marcado (rede de segurança).

Trade-off: o trajeto fica sem o ponto da casa, então a linha desenhada pula esse trecho (reta entre os vizinhos). Preferi isso a manter a coordenada exata.

Fora do alcance do código: cópias do arquivo original no Storage (saem ao aplicar ou em 7 dias) e backups do provedor; isso vai na política de privacidade.

Verificação: 238 testes vitest com banco, typecheck, build, 29 casos e2e (inclui apagar com código errado e com o certo, perfil consulta sem o card, axe).

## Rotas do produtor na ficha do painel (2026-12-06)

A ficha do produtor no painel ganhou a linha **Rotas**: cada rota vigente em que ele está, com a posição da parada e link para a rota. O bot já mostrava isso. `ProducerRoute` ganhou `routeId` (Postgres e memória), coberto no teste de contrato; novo caso e2e RT-H1. Verificação: 238 testes, tsc, build, 30 casos e2e.

## Aprovar e Recusar pelo bot (2026-12-06)

O aviso de novo pedido de acesso agora traz os botões **Aprovar** e **Recusar** (o comando `/autorizar ID` continua no texto). Cada administrador recebe botões com token próprio (3 dias). O clique usa `changeUser`, a mesma regra e a mesma auditoria do painel; Aprovar avisa a pessoa; Recusar deixa o pedido como revogado. Só decide pedido pendente: quem já foi tratado por outro administrador, no painel ou por comando não é alterado, e os botões somem. Cinco testes novos no bot (botões no aviso, aprovar, recusar, clicar de novo, token de outra pessoa). 243 testes, tsc.

## Buscar ponto de apoio no bot (2026-12-06)

Novo: `apoio balsa`, `/apoio lavador`, `apoio laticínios`. A busca acha por tipo, nome ou código (acento e plural não importam; todas as palavras precisam bater). Um resultado abre direto com **Mapa** e **Como chegar**; vários viram lista de botões (até o tamanho de página das Configurações, com aviso de quantos há). Apoio com coordenada fora da faixa aparece com o aviso e sem mapa. A busca conta no limite por minuto e fica no `search_log` como "apoio …" (mesma retenção de 90 dias). Dado: `searchSupportPoints` nas duas camadas (Postgres sobre `support_points`; memória a partir das rotas carregadas), contrato testado nas duas, mais 5 testes no bot. 252 testes, tsc.

## Registro de erros e alerta de falha na importação (2026-12-06)

Antes, uma falha inesperada ao conferir, aplicar, arquivar, restaurar ou descartar só ia para o `console.error` do servidor, e o administrador via "não foi possível". Agora (`src/lib/import/failure.ts`): a falha vira uma linha `importacao.falha` na Auditoria (etapa, tipo e código do erro, id do envio), os administradores ativos recebem um aviso no Telegram, e o Início do administrador mostra um alerta por 7 dias com link para a Auditoria. **A mensagem do erro nunca é gravada nem enviada** (pode trazer pedaço do arquivo, com nome ou coordenada); id de envio inválido é descartado. Erro de uso (arquivo repetido, estado errado, arquivo inválido) não conta, a tela já explica. O registro e o aviso nunca lançam erro nem escondem o erro original.

Fora do alcance: falha do cron de limpeza e do bot (ficam só no log do servidor); isso pede uma ferramenta de monitoramento no deploy.

Verificação: 257 testes (5 novos de falha), tsc, build e 31 casos e2e (novo FL-H1: aviso para administrador, ausente para consulta, axe, link para a Auditoria).

## Aviso de dados desatualizados (2026-12-06)

Nova configuração **Aviso de dados desatualizados** (`dados.alerta_dias`, 1 a 90 dias, padrão 7). Quando a data dos dados dos produtores passa do limite, o Início do **administrador** mostra um alerta com link para enviar o arquivo novo, e o cron diário manda uma mensagem no Telegram aos administradores no primeiro dia depois do limite e depois a cada 7 dias (não enche a conversa). Sem nenhum produtor no sistema, o Início avisa e o Telegram não (não há "atraso" a medir). Regras puras em `src/lib/data/stale.ts` (4 testes); o perfil consulta não vê o aviso. Verificação: 261 testes, tsc, build e 32 casos e2e (novo DA-H1 com dado de 30 dias).

Limite conhecido: a data usada é a dos produtores (`data_as_of`); o atraso das rotas não é medido.

## Produtores perto de mim (2026-12-06)

Quem manda a **localização** no Telegram (clipe, Localização) recebe os produtores com coordenada válida até 5 km, do mais perto ao mais longe, com a distância no botão e a ficha ao toque. Se não há ninguém em 5 km, amplia para 20 km e avisa. O tamanho da lista segue a configuração de resultados por página. Cada produtor aparece uma vez, com a coordenada mais próxima (a Maria tem duas). Usa a função `hob_producers_near` do banco (PostGIS, índice geográfico); a camada de memória calcula pela distância no globo. **A posição da pessoa não é guardada**: o registro de buscas só recebe "perto de mim" e a contagem, e o bot não ecoa a posição. Passa pelo mesmo acesso, PIN e limite por minuto das outras buscas. Testado nas duas camadas (ordem, sem repetição, raio, entradas inválidas) e no bot (5 testes, inclusive o que prova que a posição não vai para o registro). 267 testes, tsc. Não rodei no Telegram real nem medi a velocidade do índice com a base real.

## Última coleta em tempo real na ficha (2026-12-07)

A ficha do produtor, no bot e no painel, ganhou **Última coleta (SmartQuestion)**: "hoje às 08:12, 540 L" (litros só se a API mandar) ou "03/12 às 08:00, há 3 d 2 h sem coleta" para quem está na lista de pendências. Sai do mesmo retrato do SmartQuestion que o Início já usa (cache de 60 s), então não multiplica as consultas: o `Snapshot` ganhou `lastByCode` (a coleta de hoje vale mais que a linha de pendência; entre coletas do dia, a mais recente). A ficha **nunca espera nem quebra** por causa disso: espera no máximo 3 s, e sem token, em demonstração, com erro ou demora a linha simplesmente não aparece; texto vindo da API é escapado.

Verificação: 273 testes (6 novos), tsc, build, 32 casos e2e, e uma conferência no navegador contra um servidor SmartQuestion falso local no formato da API (`hoje às 06:12, 612 L` na ficha a 390 px). **Não testado contra a API real.** Limite: um produtor coletado há alguns dias que não está na lista de pendências (só entram os sem coleta há muito tempo) fica sem a linha; a ficha continua trazendo o "Último atendimento" do KML. Por isso o item fica como parcial.

## Revisão de segurança (2026-12-07)

Revisão manual do acesso, sessão, entradas, SQL, arquivos, segredos e dependências (relatório em `replica/security-review.md`). Dois achados corrigidos com teste: o chat da TLC no painel repassava qualquer `callback` (um administrador do painel podia montar um que altera dado; agora cada botão sai assinado e o resto é recusado) e `/ativar` não limitava tentativas (5 erros em 15 min bloqueiam). Mais cabeçalhos de segurança (moldura, `nosniff`, referência, permissões). `npm audit` limpo. 277 testes, tsc, build, 32 casos e2e. Riscos que só o ambiente real resolve: RLS no Supabase, limites em memória em vários servidores, CSP de scripts.

## Primeiro teste com o export real de rotas (2026-12-07)

Rodei o importador no export real de rotas enviado (5,7 MB; 1 MB em gzip, cabe no limite de 4 MB): **59 rotas, 1.157 paradas (897 de produtor, 260 de apoio), 680 produtores distintos, 59 trajetos com distância e data, 0 erros**. Conferir leva 0,35 s e aplicar 0,7 s. O arquivo e os dados dele ficaram fora do repositório e o banco de desenvolvimento foi esvaziado depois.

Três achados:
1. **BUG-009 (S1):** cada parada de produtor traz `CPF: <11 dígitos>` e o sistema guardava e entregava isso no download da rota. Agora o CPF é removido ao ler (e a limpeza diária limpa KML antigo).
2. Código `-GAR` (`NSG014-GAR - …`) agora é garagem mesmo sem a palavra no nome (7 garagens, antes contadas como apoio genérico).
3. 3 paradas com código de 4 dígitos e nome de pessoa viraram "apoio"; a conferência agora avisa (`APOIO_COM_CODIGO_NUMERICO`) para o administrador confirmar com a operação.

Ainda sem o KML/ZIP real de **produtores**: por isso F-031 e F-057 seguem parciais. Verificação: 284 testes (7 novos), tsc.

## Coleta agregada (2026-12-07)

O usuário confirmou: parada com código curto de números ("1993 - NOME") é o produtor responsável por outros produtores agregados (**Coleta Agregada**). Antes eu a tratava como ponto de apoio, o que colocava o nome de uma pessoa na lista de apoios (busca do bot e mapa de apoios). Agora o tipo de parada é `agregada` ("Coleta agregada" na rota, no bot e no painel): continua na rota, na posição e com a coordenada dela, mas **não vira ponto de apoio** (nada em `support_points`, nada na busca de apoio). A conferência registra uma linha informativa `COLETA_AGREGADA` por parada, sem o nome. No export real: 14 pontos de apoio (eram 16) e 3 paradas agregadas. Testes: parser, memória e Postgres (286 no total).

Em aberto: ligar a parada ao cadastro do produtor responsável. Depende de ver, no ZIP real de produtores, se o código curto aparece lá (por exemplo como código do fornecedor).

## TRP é travessia (2026-12-07)

Confirmado pelo usuário: o código `-TRP` ("TRV- NSG") é travessia. Passa a ser do tipo **balsa**. `-PRBQ` (acostamento, posto) continua "apoio" genérico. Teste no parser; 286 testes.

## Cadastro de produtores em CSV (2026-12-07)

O export real de produtores não é um ZIP de KMLs: é um **CSV do SAP** (1.391 linhas, 106 colunas, vírgula decimal, duas colunas "SubRegião", linha de total no fim). O painel agora aceita esse CSV no mesmo envio (reconhece pelo cabeçalho; também em gzip e em Windows-1252).

- **Privacidade:** o CSV traz CPF, RG, e-mail, telefone, data de nascimento e inscrição estadual. Só uma lista fechada de colunas é lida (`src/lib/import/producer-csv.ts`) e o que fica guardado entre "conferido" e "aplicado" é o CSV **já sem essas colunas** e só dos centros atendidos; o arquivo original enviado nunca é gravado. Teste confere que nenhum desses valores chega ao banco, às conferências ou à tela.
- **Centros:** por padrão 5055 e 5059 (o 5059 aparece em 67 produtores das rotas); troca com `HOB_CENTROS="5055,5059"`. Os demais (5056, Paraná) são contados num aviso e deixados de fora.
- **Ativo:** a coluna "Ativo" em branco coincide com "Interrupção de Fornecimento" preenchida; esses produtores ficam guardados mas somem da busca. Migração `0004`: restaurar um lote deixa de reativar todo mundo, e a origem da coordenada ganha `produtor_csv`.
- **Resultado com o arquivo real:** 1.177 produtores nos centros atendidos (748 ativos, 429 sem fornecer), 0 sem coordenada válida, conferir 0,15 s, aplicar 1,2 s. Aplicando depois o KML de rotas real: 897 paradas de produtor, todas ligadas (680 produtores distintos, todos ativos), 0 "fora da base".
- Em aberto: o código curto da Coleta Agregada (1992, 1993) não aparece em nenhuma coluna do CSV; só dá para casar pelo nome. F-031 e F-057 passam a "feito".
- Verificação: 307 testes (21 novos), tsc, build e 33 casos e2e (novo: envio do CSV pela tela).

## Extensão TLC v1.2.0 e leitor da Base de Dados (2026-12-07)

O movimento real ("Base de Dados", .xlsm com 31 dias) traz o que a API não mandava: litros (`Volume 1`/`Volume 2`) e motivo de PC/NC (`Justificativa PC/NC`). A extensão do SmartQuestion passou a gerar esse relatório (Filtrar → segundo Gerar Excel → "Coleta / NaoColeta / PreColeta - Base de Dados") além do Excel da grade, com uma autorização de download por arquivo. O código da extensão não está neste repositório (traz a lógica de senha do monitor); foi entregue como ZIP.

Aqui ficou `gssis/base-dados/`: leitor PHP autônomo, em fluxo, testado com o arquivo real (14.467 atendimentos, 9,1 milhões de L) e com fixtures fictícias (20 verificações). Falta ligar no servidor do GS SIS (precisa do fonte) e trocar a senha previsível da extensão por token.

## Movimento (Base de Dados) pelo painel (2026-12-07)

Decisão do usuário: o fluxo antigo do movimento (monitor/extensão do GS SIS) continua como está, e a planilha **Base de Dados** (.xlsm) é enviada pelo painel em **Enviar**, que "gera a atualização".

- **Leitura no navegador** (`src/lib/import/base-dados.ts`, fflate): o arquivo real tem ~4,5 MB, acima do limite de corpo de 4 MB; só os atendimentos (JSON em gzip, ~0,7 MB para 14 mil linhas) seguem para `/api/imports/movimento`. A macro (`vbaProject.bin`) nunca é aberta. O servidor revalida cada campo (`cleanRecord`) e não confia no navegador.
- **Conferir → aplicar** como os outros envios (`src/lib/import/movimento.ts`): resumo (atendimentos, coletas e litros, PC, NC, novos × já existentes, período), avisos (`OUTRO_CENTRO`, `ANTIGO` > 120 dias, `APAGADO_LGPD`, `COLETA_AGREGADA`, `SEM_CADASTRO`, `REGISTRO_INVALIDO`). Aplicar faz upsert por N° Atendimento em lotes de 1.000: reenviar o mesmo período ou um maior atualiza e acrescenta, sem duplicar. Produtor apagado entre conferir e aplicar também é pulado. Movimento não se arquiva (é por atendimento); descartar só antes de aplicar.
- **Onde aparece:** card "Movimento recente" na ficha do painel e bloco "Movimento" na ficha do bot (últimos 30 dias: coletas, litros total e média, PC, NC, últimos atendimentos com motivo, "dados até DD/MM").
- **Privacidade:** migração `0005` (tabela com RLS e sem política; `hob_erase_producer` apaga o movimento do produtor). Retenção de 120 dias na limpeza diária. Observação livre, nome de produtor e de motorista não são lidos.
- **Lançamento manual:** 75 linhas reais têm N° Atendimento de 1 a 4 dígitos (se repete entre dias); a chave vira `AAAAMMDD` + número com 6 dígitos (também no leitor PHP).
- **Corrigido no leitor:** calendário 1904 somava no sentido errado (TS e PHP).
- **Com o arquivo real:** 14.467 linhas lidas em 0,6 s; conferir 0,2 s; aplicar 0,6 s; 14.435 atendimentos nos centros 5055/5059 (13.250 coletas, 9,09 milhões de L; 765 PC; 420 NC; 710 produtores). Banco de desenvolvimento esvaziado depois.
- **Verificação:** 342 testes (35 novos: leitor, servidor no Postgres, ficha, bot), tsc, build; E2E novo (F06-H3) envia um .xlsm gerado, confere, aplica e abre a ficha; 34 casos e2e.
- Em aberto: litros por produtor dependem do `Cod Produtor` estar no cadastro (710 com movimento; os sem cadastro entram quando forem importados); Coleta Agregada ainda sem ligação ao produtor.

## Conferência de RLS: roteiro e fechamento de privilégios (2026-12-07)

Pedido: testar com o Supabase real. Não existe projeto nem credencial neste ambiente (e a conexão Postgres do Supabase não passa pelo proxy HTTPS de credenciais), então preparei o que dá para rodar com um comando assim que houver um projeto: `npm run rls:check` (`scripts/rls-check.mjs`), 26 verificações de catálogo e de comportamento por papel, mais a API REST com a chave `anon` quando `SUPABASE_URL` e `SUPABASE_ANON_KEY` são dados. Nada é gravado. Passou 26/26 no Postgres local com o stub.

Rodando-o achei três folgas reais, fechadas na migração `0006_privilegios_servico.sql`: `schema_migrations` sem RLS e gravável por `authenticated`; tabelas só do servidor (movimento, PIN, sessões, arquivos de envio, apagamentos) com privilégio total para `anon`/`authenticated` (a RLS sem política já barrava as linhas, agora também não há privilégio); `hob_search_producers` com EXECUTE para PUBLIC. 342 testes e tsc passam. O teste no Supabase real segue pendente.

## RLS no Supabase real (2026-12-07)

Projeto de teste criado pelo usuário; schema aplicado com `supabase-setup.sql` (migrações 0001 a 0006 juntas, validado antes num banco limpo local). `rls-check.sql` rodado no SQL Editor: **27 de 27**. Todas as tentativas de `anon` e `authenticated` deram `42501`: o projeto novo não concede privilégio nas tabelas aos papéis da API, então nada fica exposto pela API. A API REST respondeu com a chave salva no ambiente como `service_role` (a dica de erro dizia "TO service_role"); pedi a troca pela chave `anon`. Pendente: REST com a chave `anon`, e rodar o app contra este banco.

## Roteiro de deploy (2026-12-07)

`replica/deploy.md`: Supabase de produção (pooler 6543, backups), segredos, projeto na Vercel (Root Directory `rotas-hob`, variáveis só em Production, sem as de desenvolvimento), webhook do Telegram (`npm run webhook`, novo `scripts/set-webhook.mjs` com `--info` e `--delete`), primeiro administrador e remoção do `BOOTSTRAP_ADMIN_CODE`, ordem de carga dos dados (produtores, rotas, movimento), teste de fumaça, reversão e o que ainda não foi testado. Nada foi publicado: as contas e os segredos são seus.

## Roteiro para a Hostinger (2026-12-07)

O usuário hospeda na **Hostinger Business Web Hosting**. Pela documentação pública (busca; as páginas da Hostinger não abrem daqui): plano Business roda Node.js/Next.js com deploy pelo GitHub e campo Root directory; requisição cortada em 120 s; sem processo sempre ativo nem WebSocket (o bot é por webhook, serve); limites de memória e processos compartilhados; cron em Avançado → Cron Jobs (um comando de até 255 caracteres); sem PostgreSQL próprio (o banco segue no Supabase). `replica/deploy-hostinger.md` substitui o passo da Vercel: Root directory `rotas-hob`, Node 22, variáveis, tarefa diária por `curl` com o `CRON_SECRET`, webhook e três riscos para conferir no primeiro deploy (saída para o pooler na porta 6543, cabeçalhos de `next.config.mjs` possivelmente ignorados, módulo nativo do argon2). Novo `GET /api/saude` (`{"ok":true}` quando o app alcança o banco, sem detalhe de erro) com testes: 345 no total.

