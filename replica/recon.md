# Recon · GS SIS (bot de rotas e produtores) → ROTAS HOB

Fonte: o pacote que você enviou (`e182d39e-kml.zip`): `INSTALACAO.html`, `VALIDACAO.md`,
25 KML de produtores e 1 KML de rotas (export do SmartQuestion de 05/12/2026).

**Limite deste recon.** O ZIP não contém o código PHP do bot (a pasta `telegram/`). Os
comportamentos abaixo vêm da documentação e do relatório de validação, não de leitura do
código. Onde a documentação não diz, está marcado como *(inferido)*. Antes de desligar o
bot antigo, vale conferir os comandos e as telas reais da versão 1.2.0 contra esta lista.

## 1. O que o sistema é

Bot de Telegram (PHP 8.1+ em hospedagem compartilhada, sem banco: lê arquivos KML de pastas)
para consultar produtores de leite e rotas de coleta: busca, ficha, mapa, "como chegar" e
download de KML. Acesso restrito a usuários autorizados, com PIN. A versão 1.2.0 acrescenta
um painel web para enviar KML e gerenciar usuários.

Os dados **não são em tempo real**: refletem o último KML enviado. A busca relê as pastas
5 minutos após a última indexação, ou na hora com `/atualizar`.

## 2. Telas e interações

### Bot (Telegram)

| ID | Tela / interação | Fonte |
| --- | --- | --- |
| B01 | `/start` e ativação do administrador com `/ativar <chave>` | INSTALACAO |
| B02 | PIN: pedido no 1º acesso, confirmação, mensagem do PIN apagada, `/pin`, `/sair`, sessão de 30 min com renovação por uso, bloqueio de 15 min após 5 erros | VALIDACAO 1.1 |
| B03 | Busca em texto livre: código, código curto, nome sem diferenciar acento; "sem correspondência" | VALIDACAO |
| B04 | Lista de resultados paginada, com botões; paginação presa ao usuário que pediu | VALIDACAO |
| B05 | Ficha do produtor com botões **Abrir mapa** e **Baixar KML** | INSTALACAO |
| B06 | Rota: `rota 55001`, `rota 55106 R`; resumo, **Ver produtores** (sequência), arquivo KML completo | INSTALACAO |
| B07 | Como chegar *(inferido: link de navegação)* | INSTALACAO ("como chegar") |
| B08 | Admin: `/meuid`, `/autorizar ID`, `/revogar ID`, `/usuarios`, `/atualizar`, `/painel` | INSTALACAO |

### Painel web da versão 1.2.0 (telas originais, IDs O01–O08; as telas novas são S01–S13 em `architecture.md`)

| ID | Tela | Fonte |
| --- | --- | --- |
| O01 | Login com senha criada na instalação; bloqueio após erros; sessão por cookie; CSRF | VALIDACAO |
| O02 | Painel inicial / estado dos dados *(inferido)* | VALIDACAO ("todas as telas HTML") |
| O03 | Enviar arquivos (ZIP ou KML, multipart) e **conferir sem aplicar** | VALIDACAO |
| O04 | Resultado da conferência: contagens e avisos (coordenadas inválidas, duplicados) | VALIDACAO |
| O05 | Aplicar, arquivar, restaurar envios; arquivos ausentes do novo envio são preservados | VALIDACAO |
| O06 | Usuários: autorizar, revogar, permissões por usuário, alterar PIN | VALIDACAO |
| O07 | Consulta e reconexão à API do Telegram | VALIDACAO |
| O08 | Atualização de código com pacote assinado (RSA/SHA-256) | VALIDACAO |

## 3. Fluxos

| ID | Fluxo |
| --- | --- |
| F01 | Instalar: criar bot no BotFather → subir arquivos → instalador HTTPS → `/ativar` → vira admin |
| F02 | Entrar no bot: `/start` → PIN → sessão de 30 min |
| F03 | Consultar produtor: texto → lista → ficha → mapa / KML |
| F04 | Consultar rota: `rota X` → resumo → produtores em sequência → KML |
| F05 | Liberar a equipe: pessoa envia `/meuid` → admin envia `/autorizar ID` |
| F06 | Atualizar dados: enviar KML (painel) → conferir → aplicar → busca já enxerga |
| F07 | Corrigir erro: arquivar o envio ruim / restaurar o anterior |

## 4. Modelo de dados inferido (dos arquivos)

**Produtor** (KML individual, 1 Placemark): nome `CÓDIGO - NOME`; ponto `lon,lat`; atributos em
HTML no `description`: endereço, Código da Região / Descrição, sub-região (código/descrição),
Código Fornecedor (curto), Capacidade do tanque, Volume médio / planejado / SAP, supervisor de
campo e de qualidade (código, usuário, nome), Data e texto do último atendimento, análises
1–3 (atual e antigo), período da amostra de qualidade, formulário LGPD, concorrente
(laticínio, litros/dia, R$/L), última visita comercial, tipo (GRANEL, COOP. GRANEL INDIV.,
AJUNTADOR, COLETIVO). **Contém CPF**, que o ROTAS HOB não vai importar.

**Rota** (export combinado do SmartQuestion): um `Folder` por rota, nome
`55001 D - 55001 D - 04/12/2026 16:42 - Sem dt. fim`, com `Trajeto Planejado` (LineString,
distância em km no `description`) e `Pontos Planejados` (Placemarks em ordem de visita).
Sufixo da rota: `D` ou `R`. Neste export: **59 rotas** (56 D e 3 R), **900 paradas de produtor**
e **257 paradas de apoio**.

**Ponto de apoio**: laticínio (`LAT-NSG - LBV NOSSA SENHORA`), lavador (`NSG001-LVD`), balsa,
garagem. Aparecem como primeira e última parada da rota.

### Regras e armadilhas observadas

- KML grava **`lon,lat`** (longitude primeiro).
- Um mesmo produtor aparece em várias rotas (há produtor presente em 55106 R e 55107 R) e, às vezes,
  com **coordenadas diferentes** para o mesmo código. A regra do bot é manter todas, sem escolher.
- 46 ocorrências de 4 apoios (BALSA, CORDEIRO TRANSP, LBV MONTEIROPOLIS, EM FRENT POSTO CAMIL)
  têm latitude fora de −90..+90. Regra: não corrigir, ignorar no mapa e na busca, avisar na
  conferência. GARAGEM JOSEMARIO (−89,862938) é válida na faixa, mas suspeita.
- "697 locais de produtores" é contagem de código + coordenadas, não de pessoas.
- O download da rota entrega os **bytes originais** do KML.

## 5. Matriz de funcionalidades

`features.csv`. Prioridade: must / should / could.
