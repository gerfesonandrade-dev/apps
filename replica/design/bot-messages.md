# ROTAS HOB · design das mensagens do bot

O bot é a interface principal: quem está na estrada o usa com uma mão, no sol, com sinal fraco.
Toda mensagem segue as regras abaixo. Os exemplos usam **dados fictícios**.

## Regras

- **Idioma e tom:** português do Brasil, "você", frases curtas, verbo no começo da ação. Sem gíria.
- **Formato:** `parse_mode = HTML`, sempre com escape do texto vindo do banco (`&`, `<`, `>`).
  Negrito só no que identifica (nome, código da rota). Nunca Markdown, que quebra com `_` e `.`.
- **Tamanho:** até 4096 caracteres; a ficha cabe em ~700. Listas passam de 8 itens para outra página.
- **Números:** número e unidade juntos com espaço sem quebra (U+00A0), para `268 L` não virar `268` e `L` em linhas diferentes. Ex.: `1.000 L`, `258 L/dia`, `09/10/2026`, hora de 24 h em `America/Sao_Paulo`.
  Valor ausente vira `—`, nunca "null" nem "0" inventado.
- **Emoji:** só 4, sempre com texto ao lado, nunca sozinho: ⚠️ aviso, ✅ feito, 🔒 acesso, 📍 mapa.
  Leitor de tela e quem não vê cor entendem pelo texto.
- **Nome do produto:** "ROTAS HOB" só na boas-vindas, no `/ajuda` e na descrição do bot.
- **Botões:** até 2 por linha, rótulo de até 16 caracteres, verbo ou substantivo claro.
  Botão de outra pessoa não funciona (`callback_tokens` preso ao usuário): resposta curta
  "Esse botão é de outra conversa. Faça a busca de novo."
- **Idade do dado** em toda ficha e rota. Passou de 7 dias: ⚠️ no lugar do texto neutro.
- **Mensagem de erro** diz o que aconteceu e o que fazer, em uma frase.
- **Conversa privada apenas.** Em grupo: "Use o ROTAS HOB em conversa privada com o bot." e nada mais.

## Ficha do produtor

```
<b>MARIA DAS DORES SOUZA</b>
Código <code>1200000001</code> · Fornecedor <code>120000</code>

Fazenda Exemplo, zona rural
Cidade Exemplo · NSG

Tanque 1.000 L · Média 258 L/dia · Plano 268 L
Último atendimento: 09/10/2026, coleta de 201 L
Supervisor de campo: JOÃO EXEMPLO

Rotas: <b>55001 D</b> (6ª parada), <b>55106 R</b> (3ª parada)
Dados de 05/12/2026
```

Botões (2 colunas):

| Mapa | Como chegar |
| --- | --- |
| **Baixar KML** | **Rotas (2)** |

- O código vai em `<code>` para tocar e copiar.
- Dois ou mais pontos: o texto acrescenta "2 localizações no arquivo" e os botões viram
  "Mapa 1", "Mapa 2", sem escolher por ela (regra herdada).
- Sem rota vigente: a linha "Rotas" vira "Fora de rota no último envio".
- Coordenada inválida: no lugar dos botões de mapa, a linha
  `⚠️ Localização inválida no arquivo. O mapa não está disponível.` e **Baixar KML** some
  (não há ponto válido para exportar).
- Dado velho: `⚠️ Dados de 20/11/2026 (16 dias). Confirme com a equipe.`

## Resultados da busca

```
Achei 3 produtores para "silva exemplo":
```

Um botão por linha, **código · nome** cortado em 32 caracteres com `…`:

| 1200000011 · JOSE EXEMPLO SILVA… |
| --- |
| 1200000012 · JOSE EXEMPLO SILVA… |
| 1200000013 · ANA EXEMPLO SILVA |
| ‹ Anterior · 1/2 · Próxima › |

- Um único resultado: a ficha abre direto, sem lista.
- Mais de 40: "Muitos resultados. Digite mais do nome ou o código."
- Sem resultado: `Nada encontrado para "xyz". Tente o código ou parte do nome.`
- Texto com menos de 2 caracteres: "Digite pelo menos 2 letras ou o código."

## Rota

```
<b>Rota 55001 D</b> · 87 km
Planejada em 04/12/2026 16:42
17 produtores, 2 apoios
Dados de 05/12/2026
```

Botões: **Ver produtores** · **Abrir no mapa** · **Baixar KML**.

Lista de produtores (paginada de 8 em 8):

```
<b>Rota 55001 D</b> · paradas 1 a 8 de 19
1. Apoio · LATICÍNIO EXEMPLO
2. <code>1200000001</code> PRODUTOR EXEMPLO UM
3. <code>1200000002</code> PRODUTOR EXEMPLO DOIS
...
```

- **Abrir no mapa**: link do Google Maps com até 9 paradas; rota maior abre em partes
  ("Parte 1 de 2") e a mensagem diz isso.
- Paradas com coordenada inválida entram na lista com "(sem mapa)" e ficam fora do link.
- Rota sem versão vigente: `Essa rota não está no último envio. Fale com o administrador.`

## Acesso e PIN

| Situação | Mensagem |
| --- | --- |
| Não autorizado | `🔒 Seu acesso ainda não foi liberado. Pedi ao administrador; você recebe um aviso aqui.` |
| Primeiro PIN | `Crie um PIN de 4 a 6 números. Eu apago a sua mensagem em seguida.` |
| Confirmar PIN | `Digite o PIN de novo para confirmar.` |
| PIN criado | `✅ PIN criado. Pode buscar um produtor ou uma rota.` |
| Pedir PIN | `🔒 Digite o seu PIN.` |
| PIN errado | `PIN incorreto. Restam 3 tentativas.` |
| Bloqueado | `🔒 Acesso bloqueado até 14:32. Tente depois dessa hora.` |
| Sessão expirou | `🔒 Sua sessão expirou. Digite o PIN para continuar a busca por "silva exemplo".` (guarda a busca e retoma) |
| Não deu para apagar o PIN | `⚠️ Não consegui apagar a sua mensagem com o PIN. Apague você mesmo, por segurança.` |
| `/sair` | `✅ Sessão encerrada.` |
| Muitas buscas | `Muitas buscas seguidas. Espere um minuto.` |
| Grupo | `Use o ROTAS HOB em conversa privada com o bot.` |
| Erro interno | `Algo deu errado. Tente de novo; se repetir, avise o administrador (código 7F3A).` |

O código de erro é o `id` do registro de erro (F-055), para o admin achar o caso.

## Para o administrador

| Situação | Mensagem |
| --- | --- |
| Pedido de acesso | `Novo pedido de acesso: <b>Nome</b> (@usuario). [Aprovar] [Recusar]` |
| Aprovado (para o usuário) | `✅ Acesso liberado. Envie /start.` |
| Envio falhou | `⚠️ O envio "rotas.zip" falhou na conferência: 2 erros. Veja no painel.` |
| Dados velhos | `⚠️ Os dados têm 8 dias. Envie um novo export do SmartQuestion.` |
| `/painel` | Só admin recebe o link; o painel pede a senha. |
| `/atualizar` | `Último envio aplicado em 05/12/2026 13:27. Os dados já estão atualizados.` |

## Boas-vindas e ajuda

```
<b>ROTAS HOB</b>
Busque produtores e rotas de coleta.

Envie o código ou parte do nome do produtor.
Para uma rota, envie "rota 55001" ou "rota 55106 R".
/pin troca o PIN · /sair encerra a sessão
```

## Acessibilidade das mensagens

- Nenhuma informação só por emoji ou só por posição de botão.
- Botões com rótulo textual curto; o bot responde ao `callback_query` sempre (sem ficar "carregando").
- Código copiável (`<code>`) e números sem espaços internos, para o leitor de tela dizer o número inteiro.
- Pedir PIN nunca mostra o PIN em resposta.
