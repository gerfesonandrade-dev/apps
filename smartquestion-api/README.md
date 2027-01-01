# SmartQuestion → API → ROTAS HOB

Recebe os Atendimentos do centro 5055, guarda, oferece uma API JSON e, quando ligado, entrega ao ROTAS HOB (GS SIS). Não precisa de banco. Requer PHP 8.1+ com curl, dom, xmlreader, mbstring e zip.

Há duas origens:
- **Extensão do navegador (padrão):** a pessoa faz o login no SmartQuestion; a extensão TLC 1.2.0 consulta, gera o Excel e envia para `index.php?recurso=receber` (cabeçalho `X-TLC-Sync-Key` com o `API_TOKEN`). A senha não passa por aqui. O login do site tem captcha oculto, por isso não há login automático.
- **WebService oficial (V18, só consulta):** só para contas com essa permissão. Usa `SMARTQUESTION_SENHA` e o `cron.php`.

## Instalar (WebService)
1. Envie a pasta `smartquestion-api` para dentro de `public_html`.
2. Abra `https://SEU-SITE/smartquestion-api/`. Na primeira visita é criado `rotas-hob-smartquestion/smartquestion.env` **ao lado** de `public_html`.
3. Nesse arquivo, preencha `SMARTQUESTION_LOGIN` e `SMARTQUESTION_SENHA`. Variáveis de ambiente do servidor com os mesmos nomes valem mais que o arquivo.
4. Entre na página com o `API_TOKEN` do arquivo, use **Testar acesso** e depois **Ler dados agora**. Confira os números.
5. Para entregar ao ROTAS HOB: no painel, Configurações > Atualização automática do SmartQuestion > Cadastrar computador. Cole a chave em `ROTAS_HOB_CHAVE` e troque `ENVIAR_AO_ROTAS_HOB` para `sim`.
6. Agende a cada 10 minutos: `/usr/bin/php /CAMINHO/public_html/smartquestion-api/cron.php`

Se não houver uma pasta `public_html`, defina `SQ_PRIVATE_DIR` com uma pasta fora da área pública.

## API
Cabeçalho `Authorization: Bearer API_TOKEN`, somente GET.

| Endereço | Retorno |
|---|---|
| `?recurso=situacao` | última leitura, envio e erro |
| `?recurso=atendimentos&de=AAAA-MM-DD&ate=AAAA-MM-DD` | filtros opcionais: `tipo`, `rota`, `produtor`, `placa` |
| `?recurso=jornadas&de=AAAA-MM-DD&ate=AAAA-MM-DD` | filtros opcionais: `rota`, `placa` |

Os dados vêm da última leitura guardada (35 dias), sem consultar o SmartQuestion a cada pedido.

## Proteções
- Senha recusada: as tentativas param até o arquivo mudar, para não bloquear a conta.
- Resposta cortada, vazia ou com tipo de visita desconhecido não é enviada ao ROTAS HOB.
- Fotos, áudios e assinaturas são descartados.

## Testes
`testes/executar.sh [pasta telegram do GS SIS]` usa um SmartQuestion fictício. Com a pasta, testa também a entrega.
