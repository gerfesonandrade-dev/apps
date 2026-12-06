# Plano de testes: ROTAS HOB

Build: dd8be70 + correção do 404 (ver git log)  Data: 2026-12-06  Env: local, Postgres 16 + PostGIS, dados fictícios

Como rodar: `npm test` (vitest; com `TEST_DATABASE_URL` roda também os testes de banco) e `npm run e2e` (Playwright no painel real, precisa de
servidor em pé e do banco semeado; ver o cabeçalho de `rotas-hob/e2e/painel.e2e.cjs`). **Resultado atual: 231 vitest + 27 e2e, todos passando.**

Tipos: H = caminho feliz, E = borda, N = negativo. "auto" diz onde o caso é automatizado: `e2e` (Playwright), `vitest` (arquivo), `manual`.

## F01 Instalar (bot, webhook, /ativar)

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F01-H1 | H | `/ativar CÓDIGO` com o código de instalação | vira administrador e o bot pede para criar o PIN | vitest bot | passou |
| F01-N1 | N | `/ativar` depois que já existe admin, ou sem código de instalação configurado | recusa; só funciona uma vez | vitest bot | passou |
| F01-N2 | N | webhook sem segredo, com segredo errado ou de outro tamanho; servidor sem segredo | 401 (ou 503 sem segredo configurado) antes de iniciar o bot; GET 405 | vitest webhook (escrito neste QA: era um furo no plano) | passou |
| F01-E1 | E | o Telegram reentrega o mesmo update | tratado uma vez só | vitest bot + contrato | passou |
| F01-M1 | manual | BotFather, domínio HTTPS e webhook reais | bot responde no Telegram | manual | **não testado** (precisa do Telegram real) |

## F02 Entrar no bot (PIN, sessão)

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F02-H1 | H | `/start`, criar PIN, confirmar, consultar | sessão abre e a consulta vale | vitest bot | passou |
| F02-N1 | N | 5 PINs errados | bloqueia por 15 min; depois libera | vitest bot | passou |
| F02-E1 | E | PIN digitado como busca antes da sessão | retoma a busca depois do PIN | vitest bot | passou |
| F02-E2 | E | sessão vence por inatividade | pede o PIN de novo | vitest bot | passou |
| F02-E3 | E | ajuste do painel (página, erros, tempo) | vale na próxima mensagem, sem reiniciar | vitest bot (configurações) | passou |
| F02-N2 | N | usuário revogado manda mensagem | "acesso encerrado", sem dado | vitest bot | passou |
| F02-N3 | N | conversa em grupo | ignora | vitest bot | passou |

## F03 Consultar produtor

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F03-H1 | H | código, prefixo, nome sem acento, código curto | lista com botões, ficha completa, mapa e KML | vitest bot + contrato | passou |
| F03-E1 | E | duas coordenadas do mesmo código | as duas listadas, sem escolher | vitest contrato | passou |
| F03-E2 | E | coordenada fora da faixa | marcada, nunca corrigida, fora do mapa | vitest contrato; e2e MP-H1 | passou |
| F03-E3 | E | texto curto, vazio, emoji, 5.000 letras, `%`, `_`, `' OR 1=1 --` | sem erro; curinga não vira curinga | vitest contrato; e2e BS-E1 | passou |
| F03-E4 | E | botão de outra pessoa / vencido | recusado | vitest bot | passou |
| F03-E5 | E | mais de 30 buscas por minuto | limite avisa | vitest bot | passou |
| F03-N1 | N | produtor apagado a pedido (LGPD) | some da busca; não volta por reimportação | vitest contrato + routes-import + producers-import | passou |
| F03-N2 | N | nome com `<img onerror>` | aparece como texto na lista, ficha e mapa; script não roda | e2e SG-N1 | passou |

## F04 Consultar rota

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F04-H1 | H | `rota 55001` e `rota 55106 R` | resumo, paradas em ordem, KML | vitest bot (rotas no bot) | passou |
| F04-E1 | E | código sem sufixo com mais de uma rota | pede para escolher | vitest bot | passou |
| F04-E2 | E | rota com mais de 3.500 caracteres de paradas | mensagens divididas, HTML escapado | vitest bot | passou |
| F04-H2 | H | painel: lista, ficha, mapa da rota, mapa geral com rota destacada | abre, pinos corretos, KML baixa | e2e F06-H2, MP-H1 | passou |
| F04-E3 | E | rota com ponto fora da faixa | sem linha no mapa, aviso com a contagem | vitest contrato; e2e | passou |

## F05 Liberar a equipe (usuários)

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F05-H1 | H | `/meuid` → `/autorizar ID` → `/revogar ID` | acesso liberado e derrubado; fica na auditoria | vitest bot | passou |
| F05-H2 | H | painel: autorizar, perfil, zerar PIN, revogar | cada passo na auditoria com nome de quem fez | e2e US-H1 | passou |
| F05-N1 | N | revogar a si mesmo; deixar o painel sem administrador | recusado | vitest admin; e2e US-N1 (botão ausente) | passou |
| F05-N2 | N | perfil consulta tenta telas de administrador | redireciona; nada vaza na resposta bruta | e2e AC-N4, AC-N7, AC-N8 | passou |
| F05-N3 | N | sem sessão, sessão vencida, usuário revogado, cookie com lixo | login; nunca 500 | e2e AC-N1, AC-N2, AC-N3 | passou |
| F05-N4 | N | POST de envio sem Origin, de outro site, como consulta | 403 | e2e AC-N4, AC-N5 | passou |

## F06 Atualizar dados (enviar → conferir → aplicar)

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F06-H1 | H | produtores: ZIP, conferir, aplicar | nada muda até aplicar; depois a busca enxerga | e2e F06-H1; vitest producers-import | passou |
| F06-H2 | H | rotas: KML, conferir, aplicar | rotas vigentes, trajeto, apoios | e2e F06-H2; vitest routes-import | passou |
| F06-N1 | N | mesmo arquivo de novo | recusa e aponta o envio existente | e2e F06-N1; vitest | passou |
| F06-N2 | N | texto, XML sem rota/produtor, ZIP sem KML, XML com entidade externa | 400 com explicação; entidade externa recusada | e2e F06-N2; vitest upload | passou |
| F06-N3 | N | arquivo acima de 4 MB | 413 antes de ler | e2e F06-N3 | passou |
| F06-N4 | N | data dos dados no futuro | 400 | e2e F06-N4 | passou |
| F06-E1 | E | duas abas aplicam o mesmo envio | uma aplica, a outra recebe "estado" | e2e F06-E1 | passou |
| F06-E2 | E | duplo clique em Aplicar | aplica uma vez | e2e F06-E2 | passou |
| F06-E3 | E | ZIP com 1.500, 2.000, 5.000 e 5.001 KMLs | aceita até 5.000; recusa o 5.001º | vitest upload | passou |
| F06-E4 | E | envio esquecido há mais de 7 dias | limpeza diária apaga, com o arquivo; aplicado fica | vitest producers-import | passou |
| F06-E5 | E | arquivo com CPF | CPF não chega a nenhuma tabela | vitest producers-import | passou |
| F06-E6 | E | rede lenta ou offline no envio | mensagem de falha de conexão, nada aplicado | manual | **não testado** |

## F07 Corrigir erro (arquivar / restaurar)

| caso | tipo | passos | esperado | auto | resultado |
| --- | --- | --- | --- | --- | --- |
| F07-H1 | H | arquivar o envio de produtores e restaurar | some da busca e volta | e2e F07-H1; vitest | passou |
| F07-H2 | H | segundo envio da rota, histórico, arquivar | duas versões; a anterior volta; versão do envio arquivado fica marcada | e2e F07-H2; vitest routes-import | passou |
| F07-N1 | N | arquivar duas vezes / restaurar o que não está arquivado | recusa com erro de estado | vitest routes-import | passou |

## Transversais

| caso | tipo | esperado | auto | resultado |
| --- | --- | --- | --- | --- |
| TX-H1 | acessibilidade: axe em todas as telas (1280 px) e nas de mapa | 0 violações | e2e TL-H1, MP-H1 | passou |
| TX-E1 | celular 390 px: nenhuma tela rola na horizontal | e2e TL-E1 | passou |
| TX-E2 | só teclado: salvar Configurações | e2e CF-H1 | passou |
| TX-N1 | configuração fora da faixa: nada é salvo, diz o campo | e2e CF-N1; vitest settings | passou |
| TX-N2 | 404 em português dentro e fora do painel | e2e AC-N6 | passou (depois de BUG-001) |
| TX-N3 | sem erro de console nem resposta 5xx nas telas | e2e (todas as telas) | passou |
| TX-M1 | leitor de tela (rótulos reais) | manual | **não testado** (axe cobre só a parte automática) |
| TX-M2 | fuso horário e horário de verão | vitest (`fmtDateTime` fixo em horário de Brasília) | parcial: não há teste de virada de horário de verão |
| TX-M3 | tiles do OpenStreetMap no mapa | manual | **não testado** (o sandbox não tem internet) |

## Fora do que dá para testar aqui

Telegram real (webhook, mensagens, botões), Supabase real e RLS no serviço gerenciado, e o KML real de rotas e de produtores (nunca esteve neste
ambiente). Estão em `replica/CONTEXTO.md` como pendências do usuário.
