# Bugs: ROTAS HOB

Só o que foi reproduzido. Gravidade: S1 perda de dado ou furo de segurança; S2 função quebrada sem contorno; S3 quebrado com contorno ou visivelmente errado; S4 cosmético.
**Nenhum S1 aberto. Nenhum bug aberto.** (BUG-006 e BUG-009, S1, e BUG-007, S2, achados e corrigidos.)

### BUG-001: 404 padrão do Next, em inglês e sem estilo, em rota e envio inexistentes

- Severity: S3
- Flow / case: transversal / TX-N2
- Screen: qualquer endereço com id que não existe (`/rotas/xxxx`, `/importar/xxxx`, `/rotas/xxxx/mapa`) e endereço que não existe
- Build: dd8be70  Browser / device: Chromium 1280 px

Steps
1. Entrar no painel como administrador.
2. Abrir `/rotas/xxxx`.

Expected: tela em português, no estilo do painel, com saída para o início (como `/produtores/xxxx` já tinha).
Actual: "404 | This page could not be found." do Next, em inglês, sem o estilo.
Evidence: e2e AC-N6 falhava com o texto da página.
Suspected cause: só `produtores/[id]` tinha `not-found.tsx`.
Status: fixed in bbfcd3c (teste e2e escrito antes; `not-found.tsx` no grupo do painel e na raiz)

### BUG-002: camada de memória devolvia o objeto de usuário armazenado

- Severity: S3 (só a camada de memória, usada em teste e prévia; o Postgres não tinha)
- Flow / case: F05 / F05-N1
- Screen: Usuários
- Build: 5dfcab8^  Browser / device: vitest

Steps
1. `getUser(id)` e depois `setUserStatus(id, status, novoPerfil)`.
2. Ler o `role` do objeto obtido no passo 1.

Expected: o objeto lido antes continua com o perfil antigo.
Actual: o objeto lido antes já vinha com o perfil novo, e a auditoria gravava "de: admin, para: admin".
Evidence: tests/admin.test.ts "muda o perfil e audita de/para" falhou antes da correção.
Suspected cause: `getUser`, `listUsers`, `createUser` e `setUserStatus` devolviam a referência guardada.
Status: fixed in 0412b14 (devolvem cópias)

### BUG-003: Button tamanho sm e seletor de arquivo com 64 px de altura

- Severity: S4
- Flow / case: transversal
- Screen: Usuários (botões de ação), Enviar (seletor de arquivo)
- Build: d4af8cd  Browser / device: Chromium 1280 e 390 px

Steps
1. Abrir Usuários com `Button size="sm"`.

Expected: botão compacto.
Actual: botão com 64 px de altura, esticando a linha.
Evidence: captura de tela; estilo computado.
Suspected cause: nesta escala de espaçamento `min-h-8` vale `--space-8` (64 px).
Status: fixed in 0412b14 (Button) e ecc384c (seletor de arquivo)

### BUG-004: ZIP com mais de ~1.800 arquivos pequenos virava "ZIP corrompido"

- Severity: S2 (bloquearia o envio real de produtores, que são um KML por produtor)
- Flow / case: F06 / F06-E3
- Screen: Enviar
- Build: antes de ecc384c  Browser / device: vitest

Steps
1. Montar um ZIP com 2.000 KMLs pequenos e passar a `unpackUpload`.

Expected: lê os 2.000 arquivos.
Actual: "O ZIP está corrompido." (estouro de pilha da biblioteca ao empurrar tudo de uma vez).
Evidence: diagnóstico com 1.000 e 1.500 (ok) e 2.000 a 8.000 (falha) antes da correção; depois 5.000 ok e 5.001 recusado.
Suspected cause: `Unzip.push` do ZIP inteiro numa chamada, com recursão por arquivo.
Status: fixed in ecc384c (pedaços de 64 KB; limite de 50 para 5.000 arquivos, testado nos dois lados)

### BUG-005: linhas F-046 e F-048 do features.csv trocadas

- Severity: S4
- Flow / case: documentação
- Screen: nenhuma
- Build: d4af8cd

Expected: Mapa geral (F-048) feito; Auditoria (F-046) ainda pendente naquele momento.
Actual: o texto "feito" foi para a linha da Auditoria.
Suspected cause: substituição de texto pegou a primeira ocorrência de "marco M3 a M5".
Status: fixed in 0412b14

### BUG-006: apagar produtor (LGPD) não chegava a apagar tudo

- Severity: S1 (o titular pede para apagar e o dado continua guardado)
- Flow / case: privacidade (F-056), achado ao preparar a política de privacidade
- Screen: ficha do produtor; download do KML da rota
- Build: antes da correção

Steps
1. Importar rotas e produtores; chamar `hob_erase_producer` para um produtor.
2. Baixar o KML da rota dele; olhar `import_changes`, `import_issues`, `search_log` e a linha do trajeto.

Expected: nome e coordenada do produtor não sobram em lugar nenhum.
Actual: a função do banco só marcava o KML da rota para reescrita (`needs_scrub`) e nada reescrevia; não havia tela nem comando para apagar; a conferência de envios antigos, os avisos e a busca digitada guardavam nome e código; paradas sem ligação (produtor que ainda não existia na importação) mantinham o nome; o trajeto planejado seguia passando pela coordenada da casa, no KML e na coluna `track`.
Evidence: `tests/erase.test.ts` (7 casos, com Postgres): falhava em "KML não tem mais a coordenada" antes da limpeza do trajeto.
Suspected cause: a rotina de reescrita nunca foi escrita; só o marcador existia.
Status: fixed (erase.ts: reescreve KML guardado, tira o vértice do trajeto e da coluna `track`, anonimiza paradas soltas, apaga conferências e buscas; ficha do produtor com card de administrador e confirmação digitando o código; E2E LG-N1/LG-H1). Resta fora do banco: cópias do arquivo original no Storage (apagadas ao aplicar ou em 7 dias) e backups do provedor.

### BUG-007: chat da TLC no painel aceitava callback montado à mão

- Severity: S2 (subida de privilégio de administrador do painel para a TLC)
- Flow / case: segurança, achado na revisão de 2026-12-07
- Screen: conversa com a SmartQuestion (Início)

Steps
1. Como administrador, `POST /api/tlc/chat` com `{"callback": "<id de um botão que altera dado>"}`.

Expected: só botões somente leitura, oferecidos pelo servidor àquela pessoa, são repassados.
Actual: qualquer `callback` com letras, números, `_` e `-` até 48 caracteres era repassado à TLC.
Evidence: `tests/tlc-chat-route.test.ts` (callback sem assinatura, com assinatura de outro usuário ou de outro texto é recusado com 400 e não chama a TLC).
Status: fixed (botões assinados com HMAC ligado ao usuário)

### BUG-008: `/ativar` sem limite de tentativas e sem cabeçalhos de segurança

- Severity: S3
- Flow / case: segurança, achado na revisão de 2026-12-07

Actual: chutes ilimitados do código de ativação enquanto não existe administrador; respostas sem `X-Frame-Options`, CSP de moldura, `nosniff` e política de referência.
Status: fixed (5 erros em 15 min por pessoa; cabeçalhos em `next.config.mjs`). Ver `replica/security-review.md`.

### BUG-009: CPF dos produtores ficava guardado e saía no download do KML de rota

- Severity: S1 (dado pessoal exposto a todo usuário com acesso)
- Flow / case: privacidade; achado ao rodar o importador com o export real de rotas (2026-12-07)
- Screen: download do KML da rota (painel e bot)
- Build: antes da correção

Steps
1. Enviar o export real de rotas (cada parada de produtor traz `CPF: <11 dígitos>` na descrição; 900 ocorrências no arquivo).
2. Aplicar o envio e baixar o KML de uma rota.

Expected: o CPF nunca é guardado nem entregue (política: "CPF nunca é guardado").
Actual: o KML da rota era guardado como veio, para o download fiel; o CPF ia junto e qualquer usuário ativo o recebia. A conferência só avisava ("info") que o arquivo trazia CPF.
Evidence: `tests/cpf.test.ts`; no arquivo real, 0 ocorrências de CPF no KML guardado, nas paradas e nos avisos depois da correção.
Status: fixed (o número depois de "CPF:" vira "removido" ao ler a rota, antes de guardar; o hash é do texto já sem CPF, então mudar só o CPF não cria versão nova; a limpeza diária reescreve KML antigo que ainda tenha CPF). O arquivo original enviado fica no banco só até aplicar ou 7 dias.

## A conferir (não reproduzido)

- Aviso de hidratação sobre `caret-color` nas capturas do Playwright: parece artefato do navegador automatizado, não aparece no console dos casos e2e.
- Os tiles do OpenStreetMap não carregam neste ambiente (sem internet); o fundo ficou cinza nas capturas. Conferir no navegador real.
- O Next devolve status 200 (e não 404) nas páginas de "não encontrado" dentro do painel, porque a página já começou a transmitir. A tela é a certa; só o código HTTP difere. Sem efeito para quem usa; relevante só para robôs.
- Falha intermitente em `tests/producers-import.test.ts` (2 testes esperavam 0 produtor ou 0 arquivo e acharam 1) em 2 de cerca de 15 execuções completas, sem causa achada; 3 repetições seguidas passaram. Suspeita: algo assíncrono de um arquivo de teste anterior escrevendo no mesmo banco. Se voltar, rodar o arquivo isolado e com `--sequence.shuffle=false`.
- Formato real do KML de **produtores** em ZIP (nomes dos arquivos, quantidade): ainda não esteve neste ambiente. O de rotas já foi testado (BUG-009).
- Paradas de rota com código de 4 dígitos e nome de pessoa (3 no export real) viram "apoio" com um aviso de conferência; confirmar com a operação o que são.
- Tipos `TRP` ("TRV- NSG") e `PRBQ` ("ACOST …", "POSTO …") dos apoios ficam como "apoio" genérico; confirmar se `TRP` é travessia (balsa).
