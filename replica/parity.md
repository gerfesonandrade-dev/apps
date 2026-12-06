## Parity: 87.9 / 100

features 87.9  (63 counted, must-haves 36 of 41 done)

Not shippable yet: 5 must-have features are not done.

## By area, weakest first
- plataforma                    30.0  (2 features)
- dados                         83.3  (12 features)
- privacidade                   83.3  (3 features)
- busca                         87.8  (15 features)
- acesso                        93.5  (12 features)
- rotas                         94.4  (7 features)
- painel                        94.4  (12 features)

## Missing, in build order
- [must] dados: Aceitar o export combinado do SmartQuestion (várias rotas num KML), partial
- [must] dados: Enviar ZIP ou KML e conferir sem aplicar, partial
- [must] painel: Início com a operação do dia (saídas, % coletado, atrasos, 48h+, PC/NC, SOS, em rota), partial
- [must] plataforma: Testes de referência do importador com os KML reais, partial
- [must] privacidade: Retenção dos arquivos originais no Storage (apagar após N dias e ao apagar o produtor), partial
- [should] busca: Buscar ponto de apoio (laticínio, lavador, balsa), no
- [should] busca: Em quais rotas o produtor está (e em que posição), no
- [should] plataforma: Registro de erros e alerta de falha na importação, no
- [should] acesso: Pedido de acesso com botão Aprovar/Recusar para o admin (substitui o /meuid manual), partial
- [should] rotas: Abrir a rota inteira no mapa (link com as paradas), partial
- [could] acesso: Limitar o usuário a sub-regiões (adiado para depois da v1), no
- [could] busca: Produtores perto de mim (mensagem de localização), no
- [could] dados: Aviso ao admin quando os dados passam de N dias sem atualização, no
- [could] dados: Última coleta em tempo real pela API do SmartQuestion, no

## Layout por tela

Não calculado: não há capturas do original em `replica/screens/` (só as do clone, em `replica/clone-screens/`). O ROTAS HOB substitui um bot e um painel próprios, sem app público para comparar, então a paridade que importa é a de funções. Se houver capturas da versão 1.2.0, ponha-as em `replica/screens/` e rode o `imgdiff.py`.

## Diferenças de comportamento

| Fluxo | Original (1.2.x) | Clone | Decisão |
| --- | --- | --- | --- |
| Pedir acesso | usuário manda `/meuid`, admin digita `/autorizar` | igual; o painel autoriza, revoga e troca perfil | manter; botão Aprovar/Recusar no bot fica para depois |
| Enviar dados | arquivos pela linha de comando | upload no painel com conferência antes de aplicar, arquivar e restaurar | melhoria |
| Apagar produtor (LGPD) | não existia | ficha do produtor, confirma digitando o código, lista de bloqueio | melhoria |
| Ajustes (PIN, limites, página) | no código | tela de Configurações, vale na hora | melhoria |

## Veredito

**Não entregável ainda.** Pontuação de funções 87,9 de 100, mas 5 dos 41 itens "must" seguem parciais, todos por falta do que só o usuário tem:

1. Importar com o KML **real** de rotas e de produtores (F-031, F-036, F-057): testado só com fixtures fictícias.
2. Início com a operação do dia (F-060): sem motivo de PC/NC, nome de motorista nem litros (a API não envia).
3. Retenção no Storage real (F-056): só o banco foi testado.

Nenhum S1 ou S2 aberto (BUG-006, S1, foi corrigido).

## Próximos cinco passos

1. Rodar o importador com os KML reais e ajustar o que o formato real mostrar (fecha F-031, F-036, F-057).
2. Testar com Supabase e Storage reais, incluindo RLS (fecha F-056).
3. "Em quais rotas o produtor está" na ficha e no bot (F-023, should, dados já existem).
4. Botão Aprovar/Recusar no bot (F-009) e buscar ponto de apoio (F-052).
5. Registro de erros e alerta de falha de importação (F-055).
