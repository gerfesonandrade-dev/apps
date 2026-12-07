# Base de Dados do SmartQuestion → monitor (GS SIS)

`BaseDadosReader.php` lê o relatório **Coleta / NaoColeta / PreColeta - Base de Dados** (`.xlsm`), o mesmo que a extensão TLC v1.2.0 gera e baixa. É um arquivo só, sem dependência do resto do bot (precisa de `zip`, `xmlreader` e `dom`).

Resultado no arquivo real (31 dias): 14.467 atendimentos (13.282 coletas, 765 PC, 420 NC), 9.138.235 L, em 1,3 s e 28 MB de memória. Os 40 atendimentos do Relatório de Não Coleta de 04–05/12 estão todos aqui, com o mesmo número.

## O que sai de cada atendimento
`id` (N° Atendimento), `code` (Cod Produtor; 10 dígitos, ou 4 no caso da coleta agregada), `type` (`coleta`, `pre coleta`, `nao coleta`), `start`, `end`, `route`, `center`, e quando existem: `liters` (só coleta: Volume 1 + Volume 2), `temperature`, `compartment`, `reason` (só PC e NC: Justificativa PC / Justificativa NC), `trip`, `carrier_code`, `alarm`, `x_exec`/`y_exec` (onde a coleta foi feita) e `x_reg`/`y_reg` (ponto cadastrado).

- A coluna **Volume** é fórmula e vem zerada no arquivo salvo: nunca é usada.
- Litros ausentes ou negativos não viram zero: o campo some.
- Observações livres (`OBS:`) **não** são lidas (podem ter nome de pessoa).
- A macro (`vbaProject.bin`) nunca é aberta nem executada.
- Defesas: 15 MB de arquivo, 160 MB de XML descompactado, 250 mil linhas, sem DTD/entidade externa, sem rede.

## O que falta no servidor (precisa do fonte do GS SIS: `Core.php` e o arquivo que atende `?coleta_movimento=1`)
1. Aceitar `kind=base` no endpoint de importação (campo de arquivo `base`, `.xlsm` ou `.xlsx`), com a mesma sessão/CSRF do `kind=movement`.
2. Chamar `BaseDadosReader::read($tmp)` e **mesclar por `id`** no movimento: acrescentar `reason`, `liters` (e `vehicle`/`driver` quando o relatório de não coleta trouxer) ao atendimento que já existe; atendimento que ainda não existe entra como registro novo.
3. Responder `{"ok":true,"count":N,"date_min":"…","date_max":"…","warnings":[…]}`; a extensão só marca sucesso com `ok=true` e `count`.
4. Trocar a senha `5055`+ddmm da extensão por um token do servidor (a senha é previsível).

Depois disso, marque "Enviar a Base de Dados ao monitor" na tela de sincronização da extensão.

## Teste
`php testes/base_dados.php` (dados fictícios: datas serial/ISO/pt-BR, texto inline, litros negativos, tipo desconhecido, sem cabeçalho, sem a aba, XXE, ZIP inválido).

## Lançamento manual

Algumas linhas da planilha são lançamentos manuais, com N° Atendimento curto (ex.: `222`) que se repete
entre dias. O leitor troca esse número por `AAAAMMDD` + número com 6 dígitos (`20261203000222`), para a chave
`id` continuar única no merge.
