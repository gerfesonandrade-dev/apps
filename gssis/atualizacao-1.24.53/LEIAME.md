# GS SIS / SmartQuestion · atualização 1.24.53

Faz a API do SmartQuestion devolver o que o painel ROTAS HOB já sabe mostrar e hoje não recebe:

| Onde na API | Campo novo | De onde vem |
| --- | --- | --- |
| `pre_coletas`, `nao_coletas` | `reason` | coluna **Motivo** do `movimento.xlsx` (aceita também "Motivo Visita", "Motivo Não Coleta", "Motivo Pré Coleta", "Justificativa") |
| `coletas` | `liters` | coluna **Quantidade** (aceita "Qtd", "Volume Coletado", "Litros", "Volume") |
| `coletas`, `pre_coletas`, `nao_coletas` | `vehicle`, `driver` | placa do atendimento e motorista (nome explícito do atendimento; senão o cadastro de placas já existente) |
| `movimento_rotas` | `motorista` em cada viagem | mesma regra do `driver` |

Nada muda se o export não tiver essas colunas: os campos simplesmente não aparecem (nunca viram zero). `reason` só é guardado para Pré Coleta e Não Coleta; `liters` só para Coleta e Coleta Agregado.

**Importante:** `reason` e `liters` são lidos **na importação** do `movimento.xlsx`. Depois de instalar, importe o movimento de novo (o do dia basta) para os campos aparecerem.

## Arquivos alterados
`telegram/src/Core.php`, `telegram/src/Admin.php`, `telegram/src/AdminView.php` (só a versão e o texto). Todos já estão na lista de arquivos permitidos do pacote assinado, então a instalação usa o fluxo normal de atualização de sistema.

## Como instalar (você assina com a sua chave)
O pacote precisa da assinatura da instalação, e a chave de assinatura fica só com você.

1. No seu computador, abra a pasta do pacote do GS SIS (a que tem `telegram/`, `manutencao/` e `release.json`).
2. Troque `telegram/src/Core.php`, `Admin.php` e `AdminView.php` pelos arquivos do ZIP `gssis-1.24.53-arquivos.zip` (ou aplique `1.24.53.patch`: `patch -p1 < 1.24.53.patch`, a partir dessa pasta).
3. Gere o pacote assinado. O script pede a chave da instalação pela entrada padrão e nunca a mostra:
   ```bash
   python3 manutencao/gerar_atualizacao.py --version 1.24.53 --output gssis-1.24.53.zip
   ```
4. No painel do GS SIS, envie `gssis-1.24.53.zip` na tela de atualização do sistema. O rodapé deve passar a mostrar v1.24.53 (a restauração da versão anterior continua disponível).
5. Importe o `movimento.xlsx` do dia.
6. Confira (com o token no cabeçalho, sem colar o token em lugar nenhum):
   `…/admin.php?bridge_api=1&resource=pre_coletas` → os registros devem ter `reason`;
   `…&resource=coletas` → `liters`, `vehicle`, `driver`;
   `…&resource=movimento_rotas` → `motorista`.

## O que eu não consegui confirmar
Não tenho um `movimento.xlsx` real, então os nomes das colunas acima são os mais prováveis. Se o seu export usa outro título para motivo ou quantidade, mande **só a linha de cabeçalho** (sem dados) e eu acrescento o nome na lista. Os litros também podem vir de outra coluna (por exemplo "Qtd Coletada").

## Testes
- `testes/movimento_motivo.php` (dados fictícios): `php testes/movimento_motivo.php` a partir da pasta do pacote. Cobre motivo só em PC/NC, litros em formatos pt-BR e do XLSX, quantidade inválida ignorada, export sem as colunas e motorista na viagem. Falha na 1.24.52 e passa na 1.24.53.
- `testes/pin.php` e a consulta SmartQuestion continuam passando. `testes/admin.php` já falhava na 1.24.52 (ele espera a versão 1.2.0), sem relação com esta mudança.

## Privacidade
O nome do motorista é dado pessoal. Ele já era guardado no movimento e agora sai pela API, que exige o token com escopo `bridge_read`. No ROTAS HOB ele só aparece para quem tem sessão no painel, e o token do TLC fica só no servidor.
