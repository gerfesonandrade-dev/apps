# ROTAS HOB · componentes

Sistema próprio, sem referência a produto de terceiros. Base de acessibilidade: shadcn/ui sobre
Radix (foco, teclado e ARIA prontos). Ícones: **Lucide** (ISC). Fonte: **Inter** (OFL), com
`tabular-nums` nos códigos. Tema claro e escuro (`tokens.json` e `tokens.dark.json`); o escuro
segue o sistema e pode ser forçado com `data-theme`. Cores só por papel (`bg-surface`,
`text-muted`), nunca hex. Alvo de toque mínimo de **44 px** (uso em campo, no celular, ao sol).

Princípios:
1. **Estado nunca só por cor.** Todo status leva ícone e texto além da cor (daltonismo e sol forte).
2. **Código em destaque.** O código do produtor/rota é o dado que a pessoa copia e lê em voz alta:
   fonte mono, `tabular-nums`, botão de copiar.
3. **Idade do dado sempre visível** (F-017) em ficha, lista e início.
4. **Ação destrutiva pede confirmação com o que vai acontecer**, em números ("Aplicar: 12 novos,
   37 alterados, 3 ausentes").

## Fundamentos

| Item | Valor |
| --- | --- |
| Texto | xs 12/16, sm 14/20, base 16/24, lg 20/28, xl 28/34, display 40/44 (só no Início) |
| Espaço | base 4: 0, 4, 8, 12, 16, 24, 32, 48, 64 |
| Raio | sm 6 (chips), md 10 (campos, botões), lg 16 (cartões, diálogos), pill |
| Sombra | `card` em cartões; `pop` em menus e diálogos |
| Movimento | 120 ms (hover/foco), 200 ms (abrir/fechar); respeita `prefers-reduced-motion` |
| Layout | conteúdo até 1200; barra lateral 240 (64 recolhida); cabeçalho 56; quebras 640 / 768 / 1024 / 1280 |

## Componentes do painel

```
AppShell
  variantes   desktop (barra lateral fixa), tablet (recolhida), celular (gaveta + barra inferior)
  itens       Início, Enviar, Envios, Produtores, Rotas, Mapa, Usuários, Auditoria, Config
              (Usuários, Envios, Auditoria e Config só para admin)
  estados     item ativo (accent-subtle + barra de 3px), foco visível, colapsado com tooltip
  tokens      bg surface, borda border, item ativo accent-subtle / on-accent-subtle
  a11y        <nav aria-label="Principal">, aria-current="page", pular para o conteúdo, gaveta com foco preso
  telas       todas

Button
  variantes   primário, secundário, fantasma, perigo
  tamanhos    sm 32 (só em tabelas), md 44, lg 52
  estados     padrão, hover, active, focus-visible (anel 2px focus-ring), disabled, loading
  tokens      primário bg accent / on-accent (hover accent-hover); perigo bg danger / on-danger; raio md
  a11y        <button> real; loading mantém o rótulo e usa aria-busy; disabled explica o porquê em tooltip
  telas       S02–S06

IconButton
  tamanhos    36 visual com área de toque de 44
  a11y        aria-label obrigatório; ícone Lucide de 20px
  telas       S05, S06, S07

TextField / SearchField
  estados     padrão, hover, foco (anel), preenchido, erro (borda danger + ícone + mensagem), disabled
  tokens      borda border-input (3:1), fundo bg, texto text, placeholder text-muted
  a11y        <label> visível (nunca só placeholder); erro ligado por aria-describedby; type="search" com botão limpar
  extra       SearchField aceita código ou nome, mostra "x resultados" em aria-live="polite"
  telas       S07, S08, S06

Select, Tabs, Switch, Checkbox
  base        Radix; mesmos estados do TextField; Tabs com seta esquerda/direita
  telas       S06 (perfil), S13 (tempos do PIN)

FileDrop (enviar ZIP/KML/KMZ)
  estados     vazio, arrastando, enviando (barra e %), enviado, erro (tipo/tamanho), disabled
  regras      aceita .zip .kml .kmz; limite mostrado na tela (ex.: 50 MB); vários arquivos
  tokens      borda tracejada border-input; arrastando bg accent-subtle
  a11y        é um <input type="file"> de verdade; a zona é um <label>; progresso com role="progressbar"
  telas       S03

Badge / StatusChip  (sempre ícone + texto)
  usuário     pendente (warning, relógio), ativo (success, check), revogado (danger, ban)
  envio       enviado (neutro), conferindo (accent, spinner), conferido (accent, check),
              aplicado (success, check-check), arquivado (neutro, archive), falhou (danger, x)
  severidade  erro (danger, x-circle), aviso (warning, alert-triangle), info (accent, info)
  tokens      subtle + on-subtle do papel; raio sm; xs/500
  telas       S04, S05, S06

Alert / Banner
  variantes   info, sucesso, aviso, erro; opcional com ação
  uso fixo    "Dados de dd/mm/aaaa" no Início; passa a aviso após 7 dias (F-040)
  a11y        role="status" (info/sucesso) ou role="alert" (erro); não some sozinho se pedir ação
  telas       S02, S04

StatTile
  conteúdo    rótulo xs, valor xl com tabular-nums, detalhe sm
  usos        produtores ativos, rotas vigentes, último envio, idade dos dados
  telas       S02

DiffSummary (F-051: o que o envio muda)
  conteúdo    três grupos: Novos, Alterados, Ausentes no envio; cada um com contagem e "ver lista"
  regras      "Ausentes" nunca apaga nada; texto explica: "serão mantidos como estão"
  estados     carregando (skeleton), vazio ("Nada muda"), com avisos de coordenada inválida
  tokens      novos success-subtle, alterados accent-subtle, ausentes surface
  telas       S04

IssueList
  linhas      ícone de severidade + código (LAT_INVALIDA…) + mensagem + arquivo/ref
  controles   filtro por severidade, agrupar por código
  telas       S04

DataTable
  desktop     cabeçalho fixo, ordenação por coluna (aria-sort), linhas de 48px
  celular     vira lista de cartões (nome + código + 2 campos); sem rolagem horizontal
  estados     carregando (skeleton 5 linhas), vazio (EmptyState), erro (Alert + tentar de novo)
  paginação   "1–20 de 697", anterior/próxima; 20 por página
  telas       S05, S06, S07, S08, S12

Pagination
  a11y        <nav aria-label="Paginação">, botões com aria-label ("Página anterior")

Dialog (confirmação)
  uso         aplicar, arquivar, restaurar, revogar, resetar PIN, apagar produtor
  conteúdo    título com o verbo, o que muda em números, botões "Cancelar" (padrão) e a ação
  apagar      pede digitar o código do produtor para habilitar o botão
  a11y        Radix Dialog: foco preso, Esc fecha, devolve foco ao gatilho
  telas       S05, S06, S07

Toast
  variantes   sucesso, erro; 6 s; pausa no hover/foco; fila de no máximo 3
  a11y        região aria-live; erro de importação não vira toast, vira Alert na tela

EmptyState
  conteúdo    ícone Lucide, título, uma linha de ajuda, ação opcional
  exemplos    sem envios ("Envie o primeiro arquivo de produtores ou rotas."), sem resultado, sem permissão

Skeleton
  regra       só onde a lista tem 3+ itens; sem shimmer com reduced-motion

KeyValue (ficha)
  conteúdo    rótulo text-muted sm + valor text base; valores numéricos em tnum e com unidade (L)
  vazio       "—" com aria-label="sem informação"
  telas       S07

CodeChip
  conteúdo    código em mono + botão copiar (Lucide copy → check por 1,5 s)
  a11y        botão com aria-label "Copiar código 1200000001"
  telas       S07, S08, S09

StopList (paradas da rota)
  linha       número da ordem em círculo, nome, código, tipo (produtor = círculo, apoio = quadrado)
  inválida    parada com coordenada inválida mostra o aviso "sem mapa" e não aparece no mapa
  a11y        <ol> de verdade; o número é o marcador
  telas       S09

Map (MapLibre + MapTiler)
  camadas     trajeto (map-route, 4px), paradas de produtor (círculo numerado, map-stop),
              apoio (quadrado, map-support)
  regras      sem cor sozinha: forma e número distinguem; coordenadas inválidas NUNCA são desenhadas
  controles   zoom, ajustar à rota, tela cheia; teclado: setas movem, +/- dão zoom
  estados     carregando tiles, sem rede (mensagem + lista de paradas continua), erro de chave
  a11y        o mapa é complemento: tudo que ele mostra existe também na StopList
  telas       S10, S11

ThemeToggle
  opções      sistema (padrão), claro, escuro; guarda a escolha no navegador

Card
  superfície  bg surface, borda sutil, radius xl (24), shadow soft; título opcional com ação à direita
  hero        fundo hero-bg (navy) e texto on-hero nos dois temas; é o único bloco escuro da página

AppShell (painel)
  trilho      96 px fixo à esquerda: logo, itens com ícone e rótulo de 12 px; no celular vira menu
  barra topo  busca rápida de produtor (role=search), botão da conversa SmartQuestion (só admin), usuário e Sair
  a11y        nav com aria-current, foco visível, banner de prévia só em modo prévia

Painéis do Início (components/dashboard)
  Hero            percentual coletado com ProgressRing, "N de M coletados", hora de leitura do SmartQuestion
  StatRow         saídas, atrasadas, volume programado e média por produtor, sem coleta há 48 h
  RoutesTable     rota, placa, saída prevista x real, chip de pontualidade (±30 min); rolagem com foco
  LastCollections, PcNc, Over48, OnRoute, SosActions
  estados         sem conexão (off), erro, demonstração (fixtures), dado velho; skeleton em loading.tsx
  lacuna          PC/NC mostram "Motivo:" assim que a API enviar motivo; hoje a tela avisa que não vem

AuthShell (login e entrar)
  layout      faixa de marca navy (logo, frase, listra do gradiente) + cartão; no celular a faixa vai para cima
  conteúdo    passos numerados em círculos laranja; botão "Abrir o bot no Telegram" se TELEGRAM_BOT_USERNAME existir

PageHeader
  sobretítulo + título Montserrat itálico + ação à direita; usado em todas as páginas do painel

Situação da rota (Início)
  Aguardando  neutro: sem saída e ainda dentro do horário previsto + 30 min
  Sem saída   perigo: passou do horário + tolerância (a linha da tabela não é mais pintada)
  celular     a tabela vira lista de cartões (rota, situação, previsto/saída, placa, pontualidade)

TlcChat
  diálogo         role=dialog, foco no campo, Esc fecha, histórico em role=log
  segurança       só admin, só comandos de leitura (lista fechada), botões que alteram dados são descartados
```

## Telas e os componentes que usam

| Tela | Componentes |
| --- | --- |
| S01 Login | TextField (e-mail, senha), Button, Alert |
| S02 Início | StatTile ×4, Alert (idade dos dados), atalhos |
| S03 Enviar | FileDrop, Button, Alert |
| S04 Conferência | StatusChip, DiffSummary, IssueList, Dialog (aplicar) |
| S05 Envios | DataTable, StatusChip, IconButton, Dialog (arquivar, restaurar) |
| S06 Usuários | DataTable, StatusChip, Select, Dialog |
| S07 Produtores | SearchField, DataTable, KeyValue, CodeChip, Dialog (apagar) |
| S08 Rotas | SearchField, DataTable, CodeChip |
| S09 Rota | KeyValue, StopList, Button (baixar KML) |
| S10 Rota no mapa | Map, StopList |
| S11 Mapa geral | Map, SearchField |
| S12 Auditoria | DataTable, filtros |
| S13 Configurações | TextField numérico, Switch, Button |

## Responsivo e teclado

- Celular primeiro nas telas de consulta (S07–S10); S03–S06 e S12–S13 são de computador, mas
  funcionam no celular (tabela vira cartão).
- Todo fluxo se completa só com teclado. Ordem de tabulação segue a ordem visual.
- Texto pode ampliar até 200% sem quebrar o layout.

## Verificação (feita)

- `python3 contrast.py tokens.json` e `tokens.dark.json`: **31 pares cada, 0 falhas AA** (inclui o número sobre os marcadores do mapa).
- `preview.html` renderiza os primitivos nos dois temas (capturas em `preview-claro.png` e
  `preview-escuro.png`). Os componentes React reais saem no `/replica-build`, a partir destes tokens.

## Como regenerar

```bash
cd replica/design
python3 build_tokens.py                       # tokens.css e tailwind.preset.cjs a partir dos JSON
python3 <replica-design>/contrast.py tokens.json
python3 <replica-design>/contrast.py tokens.dark.json
node shot.js                                  # preview-claro.png e preview-escuro.png
```

O rebrand (`/replica-brand`) troca só os valores de cor em `tokens.json` e `tokens.dark.json`;
os nomes dos papéis ficam. O `teal` atual é um valor provisório.

## Marca (Manual de Identidade ROTAS HOB)

Aplicada nos tokens em vez de por componente. O que mudou em relação ao manual, e por quê:

- **Laranja `#FF6B00` como fundo de botão e destaque.** Texto branco sobre ele dá 2,8:1 (reprova AA). Os botões primários usam texto azul-marinho `#0E1E31` (6,5:1). Texto ou link laranja sobre fundo claro usa `accent-text` `#B34700`; no escuro, `#FF8A3D`.
- **Vermelho da marca `#F01818`.** Com branco dá 4,33:1. O papel `danger` usa `#C81414` no claro e `#FF6B6B` no escuro.
- **Gradiente da marca** (`--gradient-brand`, classe `.brand-bar`): só em faixas e ícones, nunca atrás de texto, porque a ponta vermelha não passa AA.
- **Tipografia.** Títulos e o nome da marca: Montserrat ExtraBold itálico em caixa alta (classe `.font-display`). Texto corrido e tabelas: Inter. Códigos e coordenadas: JetBrains Mono. Nomes de produtor (dado, não título) ficam em Inter negrito.
- **Logo.** `Logo.tsx` usa o ícone (R com a formiga) em PNG transparente mais o nome em texto, para ler bem no tema claro e no escuro. Os arquivos completos ficam em `public/brand/`.
- **Anel de foco:** azul-marinho no claro, amarelo `#F5B700` no escuro.
