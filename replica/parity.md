## Parity: 96.7 / 100

features 96.7  (65 counted, must-haves 40 of 42 done)

Not shippable yet: 2 must-have features are not done.

## By area, weakest first
- privacidade                   83.3  (3 features)
- rotas                         94.4  (7 features)
- painel                        94.4  (12 features)
- acesso                        96.8  (12 features)
- dados                         98.6  (14 features)
- busca                        100.0  (15 features)
- plataforma                   100.0  (2 features)

## Missing, in build order
- [must] painel: Início com a operação do dia (saídas, % coletado, atrasos, 48h+, PC/NC, SOS, em rota), partial
- [must] privacidade: Retenção dos arquivos originais no Storage (apagar após N dias e ao apagar o produtor), partial
- [should] rotas: Abrir a rota inteira no mapa (link com as paradas), partial
- [could] acesso: Limitar o usuário a sub-regiões (adiado para depois da v1), no
- [could] dados: Última coleta em tempo real pela API do SmartQuestion, partial

## Layout por tela

Não calculado: não há capturas do original em `replica/screens/` (só as do clone, em `replica/clone-screens/`). O ROTAS HOB substitui um bot e um painel próprios, sem app público para comparar, então a paridade que importa é a de funções. Se houver capturas da versão 1.2.0, ponha-as em `replica/screens/` e rode o `imgdiff.py`.

## Diferenças de comportamento

| Fluxo | Original (1.2.x) | Clone | Decisão |
| --- | --- | --- | --- |
| Pedir acesso | usuário manda `/meuid`, admin digita `/autorizar` | igual; o painel autoriza, revoga e troca perfil | melhoria: botões Aprovar/Recusar no aviso do bot |
| Enviar dados | arquivos pela linha de comando | upload no painel com conferência antes de aplicar, arquivar e restaurar | melhoria |
| Apagar produtor (LGPD) | não existia | ficha do produtor, confirma digitando o código, lista de bloqueio | melhoria |
| Ajustes (PIN, limites, página) | no código | tela de Configurações, vale na hora | melhoria |

## Veredito

**Não entregável ainda.** Pontuação de funções 96,7 de 100, mas 2 dos 42 itens "must" seguem parciais, por falta do que só o usuário tem:

1. Início com a operação do dia (F-060): sem nome de motorista (a API não envia). O motivo de PC/NC e os litros já chegam pela Base de Dados (F-066); falta ligá-los ao Início.
2. Retenção no Storage real (F-056): só o banco foi testado.

Importação validada com os arquivos reais: KML de rotas, CSV de produtores e planilha Base de Dados do movimento (F-031, F-036, F-057, F-066).

Nenhum S1 ou S2 aberto (BUG-006 e BUG-009, S1, foram corrigidos).

## Próximos cinco passos

1. Ligar as paradas de Coleta Agregada ao produtor responsável (falta a regra do código curto).
2. RLS conferida no Supabase real (27/27, 2026-12-07). Falta rodar o app contra ele (DATABASE_URL do pooler) e testar a API REST com a chave anon.
3. Limitar usuário a sub-regiões (F-058), só se a operação pedir.
4. Usar o movimento (litros e motivo de PC/NC) no Início do painel (fecha F-060).
5. Testar o fluxo de movimento com o SmartQuestion real: extensão v1.2.0 gerando a Base de Dados e o envio no painel.
