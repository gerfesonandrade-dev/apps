<?php
return <<<'ENV'
# ROTAS HOB - acesso ao SmartQuestion
# Este arquivo fica fora do site. Nunca envie por chat, e-mail ou GitHub.

# 1) Só para contas com WebService liberado. Com a extensão do navegador, deixe a senha vazia.
SMARTQUESTION_LOGIN=
SMARTQUESTION_SENHA=

# 2) Chave para abrir a página e usar a API (criada sozinha).
API_TOKEN={{API_TOKEN}}

# 3) Envio ao ROTAS HOB. Troque "nao" por "sim" só depois de conferir os números.
ENVIAR_AO_ROTAS_HOB=nao
ROTAS_HOB_URL=https://gssis.com.br/kml/telegram/webhook.php?tlc_auto_sync=1
# Chave criada no painel: Configurações > Atualização automática do SmartQuestion > Cadastrar computador
ROTAS_HOB_CHAVE=

# 4) Ajustes (normalmente não precisa mexer)
CENTRO=5055
DIAS=2
SMARTQUESTION_URL=https://piracanjuba.smartquestion.com.br/ws/WsSmartQuestionV18NoMtom
# Se os tipos de visita vierem como código. Exemplo: 1=Coleta;2=Pré Coleta;3=Não Coleta
TIPOS_VISITA=
# Códigos dos campos do formulário, separados por vírgula (a página de teste mostra a lista)
CAMPO_LITROS=
CAMPO_MOTIVO=
ENV;
