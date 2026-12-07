# Política de privacidade do ROTAS HOB — MINUTA

> **Isto é uma minuta técnica, não texto jurídico.** Descreve o que o sistema faz hoje, conferido no código e nos testes (data: 2026-12-06). Antes de publicar, quem responde pela empresa e o jurídico precisam: preencher os campos entre `[colchetes]`, confirmar a base legal de cada tratamento e decidir os prazos de retenção marcados "a confirmar". Nada aqui foi testado com Supabase, Telegram ou Storage reais.

## 1. Quem trata os dados

- **Controlador:** `[razão social, CNPJ e endereço]`.
- **Encarregado (DPO) e canal do titular:** `[nome e e-mail]`.
- **Operadores/subprocessadores previstos:** provedor do banco e do Storage (Supabase) `[região]`, hospedagem do painel `[provedor]`, Telegram (o bot roda dentro do aplicativo dele). `[confirmar contratos e transferência internacional]`

## 2. Para que serve

O ROTAS HOB ajuda a operação de coleta de leite do centro 5055 a consultar produtores, rotas e paradas pelo Telegram e por um painel web. Não há venda de dados, publicidade nem decisão automatizada sobre pessoas.

## 3. Quais dados, de quem, e por quê

| Titular | Dado | Origem | Finalidade |
| --- | --- | --- | --- |
| **Usuário do sistema** (equipe) | ID do Telegram, nome exibido, @usuário, perfil (administrador ou consulta), situação, datas de aprovação e de último uso | Telegram, ao pedir acesso | Controlar quem pode consultar |
| Usuário | PIN, guardado **somente como hash** (argon2id sobre HMAC com segredo do servidor); nunca em texto | Digitado pelo usuário | Proteger o uso do bot |
| Usuário | Sessão do PIN (inatividade padrão de 30 min) e sessão do painel (8 h; no banco só o hash do token) | Gerada pelo sistema | Autenticação |
| Usuário | Registro de auditoria: quem fez o quê e quando (autorizar, revogar, importar, alterar configuração, apagar) | Sistema | Segurança e prestação de contas |
| Usuário | Texto das buscas feitas (pode conter nome de produtor) | Digitado | Medir uso e melhorar a busca |
| **Produtor de leite** | Código, código do fornecedor, nome, endereço, cidade, tipo de coleta, região, supervisores, volumes e capacidade do tanque, último atendimento, se tem chave, resposta ao formulário LGPD, laticínio concorrente e preço, demais atributos do KML | Arquivo KML enviado por administrador | Localizar e atender o produtor na rota |
| Produtor | **Coordenada geográfica** da propriedade (equivale ao local de residência/trabalho) | KML de produtores e de rotas | Montar rota, mapa e busca por proximidade |
| Produtor | Movimento por atendimento (código do produtor, data e hora, tipo coleta/pré coleta/não coleta, litros, temperatura, compartimento, motivo de pré coleta ou não coleta, rota, viagem, código da transportadora e posição do veículo no atendimento) | Planilha "Base de Dados" do SmartQuestion, enviada por administrador | Mostrar o movimento recente na ficha e no bot. Observação livre, nome do produtor e do motorista da planilha **não** são lidos |
| Produtor | Nome e coordenada dentro dos KML de rota guardados e das conferências de envio | KML | Histórico de versões da rota e conferência |

**O CPF vem nos KML de produtores e nos de rotas, mas o sistema nunca o importa nem o guarda:** nos de rotas o número é trocado por "removido" antes de guardar o KML. O arquivo de rotas ou de KMLs enviado fica guardado só até ser aplicado (ou 7 dias, se ninguém aplicar) e pode ter o CPF nesse intervalo; o CSV de produtores é guardado já sem CPF, RG, e-mail, telefone e nascimento. `[confirmar a mesma garantia no Storage real, ver item 6]`

## 4. Base legal (a confirmar pelo jurídico)

- Usuários: execução do contrato de trabalho/prestação de serviço e legítimo interesse na segurança do acesso. `[confirmar]`
- Produtores: execução do contrato de fornecimento de leite e legítimo interesse operacional. `[confirmar; avaliar se o formulário LGPD respondido, campo `lgpd_form_answered`, é consentimento e para quê]`

## 5. Com quem os dados são compartilhados

Só com os operadores do item 1. Dado de produtor aparece para usuários **ativos** do bot e do painel; o perfil "consulta" não vê telas de administração, usuários, auditoria, configurações nem envios. Não há compartilhamento com terceiros para fins próprios deles.

## 6. Por quanto tempo guardamos

| O quê | Prazo hoje | Observação |
| --- | --- | --- |
| Texto de buscas (`search_log`) | até 90 dias | limpeza diária automática |
| Eventos do Telegram e códigos de botão | até 7 dias / até vencerem | limpeza diária |
| Movimento por atendimento (`movimento_atendimentos`) | até 120 dias | limpeza diária; apagar o produtor (LGPD) apaga o movimento dele na hora |
| Envio parado (não aplicado) e o arquivo dele | apagado após 7 dias | registrado na auditoria como "expirar" |
| Arquivo original do envio aplicado | removido ao aplicar | `[confirmar no Storage real; a arquitetura prevê 90 dias após substituição]` |
| Cadastro de produtor, rotas e versões | enquanto o produtor for atendido | `[definir prazo após o fim da relação]` |
| Auditoria | `[definir]` (hoje sem prazo) | contém IDs internos, nunca nome ou código de produtor apagado |
| Usuário revogado | registro mantido, acesso encerrado na hora | `[definir quando anonimizar]` |
| Backups do provedor | `[prazo do provedor]` | **o apagamento no sistema não alcança backups** |

## 7. Direitos do titular e como atendemos

Pedido ao encarregado (item 1). O que o sistema faz:

- **Apagar produtor** (administrador, na ficha do produtor, confirmando o código): remove cadastro, coordenadas e histórico de versões do produtor; anonimiza as paradas dele nas rotas ("REMOVIDO"); reescreve os KML de rota guardados sem o ponto dele **e sem o vértice do trajeto que passa pela casa**; apaga das conferências de envio e dos avisos o que mostrava nome e coordenada; apaga as buscas digitadas que tinham o código ou o nome; e põe o código numa lista de bloqueio, para ele não voltar na próxima importação. A auditoria guarda só um hash curto do código. Tudo numa transação, com teste automatizado.
- **Apagar ou revogar usuário:** revogar encerra as sessões na hora; remoção completa do registro `[definir procedimento]`.
- **Acesso, correção, portabilidade, informação sobre compartilhamento, revogação de consentimento:** `[definir fluxo manual com o encarregado; o sistema ainda não tem tela para exportar os dados de um titular]`.

**Limites que precisam ficar claros ao titular:** cópias em backup do provedor e arquivos fora do sistema (planilhas, e-mails, KML que alguém guardou localmente) não são alcançados pelo apagamento. O desenho da rota perde o trecho do ponto apagado: a linha passa a ligar direto os vizinhos.

## 8. Segurança

- PIN só como hash com segredo do servidor; bloqueio após 5 erros por 15 min (ajustável pelo administrador); sessão do PIN expira por inatividade.
- Painel: link de entrada de uso único válido por 5 minutos; cookie `httpOnly`, `Secure`, `SameSite=Lax`; verificação de origem em envios; permissão por perfil no servidor.
- Acesso ao banco com regras por perfil (RLS) `[a validar no Supabase real]`; chaves e segredos fora do repositório e dos logs.
- Dado pessoal fora de URL e de log, exceto o link de uso único.
- Incidente: `[definir procedimento e prazo de comunicação à ANPD e aos titulares]`.

## 9. Mudanças nesta política

`[data da versão e histórico]`

---

### Para o jurídico decidir (resumo)

1. Base legal de produtores e de usuários.
2. Prazos: cadastro após fim da relação, auditoria, usuário revogado, backups.
3. Se o campo "respondeu ao formulário LGPD" do KML é consentimento, e para quê.
4. Transferência internacional (região do Supabase e do provedor de hospedagem).
5. Como o titular pede acesso, correção e portabilidade (hoje só há o apagamento).
6. Comunicação de incidente.
