<?php
// SmartQuestion fictício para os testes. Nenhum dado real.
if (getenv('SQ_TESTE_LOCAL') !== '1') { http_response_code(404); exit; }
$b = file_get_contents('php://input'); header('Content-Type: text/xml; charset=utf-8');
file_put_contents(getenv('SQ_FALSO_LOG'), (preg_match('/<v:(\w+)/', $b, $m) ? $m[1] : '?')."\n", FILE_APPEND);
$env = fn(string $x): string => '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>'.$x.'</soap:Body></soap:Envelope>';
$modo = trim((string)@file_get_contents(getenv('SQ_FALSO_MODO')));
if ($modo === 'bloqueio') { http_response_code(401); header('Content-Type: application/json'); exit('{"code":"401","message":"Unauthorized"}'); }
$x = simplexml_load_string($b); $x->registerXPathNamespace('v', 'http://v18.webservice.server.smartquestion.logann.com.br/');
$senha = (string)($x->xpath('//senha')[0] ?? '');
if ($senha !== 'a=b#c &<ç') { http_response_code(500); exit($env('<soap:Fault><faultcode>soap:Server</faultcode><faultstring>Usuário ou senha inválidos</faultstring></soap:Fault>')); }
$de = substr((string)($x->xpath('//dataInicial|//dataInicio')[0]), 0, 10); $tz = '-03:00';
$resp = fn(string $i): string => $env('<ns2:'.$m[1].'Response xmlns:ns2="http://v18.webservice.server.smartquestion.logann.com.br/">'.$i.'</ns2:'.$m[1].'Response>');
if ($m[1] === 'getQuantidadeAtendimentos') exit($resp('<return>7</return>'));
$uni = fn(string $c): string => "<unidadeAtendimento><codigo>$c</codigo><nome>X</nome></unidadeAtendimento>";
$jor = fn(string $c, string $n): string => "<dataHoraInicioDia>{$de}T00:00:01.000$tz</dataHoraInicioDia><cicloVisita><nomeCicloVisita>55001 D</nomeCicloVisita><perfilAtendimento><codigo>9</codigo><nome>10005906 - TESTE</nome></perfilAtendimento>".$uni($c)."</cicloVisita><numero>$n</numero><statusExecucaoDiaTrabalho>Em curso</statusExecucaoDiaTrabalho><veiculoPrimario><placa>ABC-1D23</placa></veiculoPrimario>";
if ($m[1] === 'getExecucaoDiaTrabalhoPeriodo') exit($resp('<return>'.$jor('5055', '900').'</return><return>'.$jor('5001', '901').'</return>'));
$dia = str_replace('-', '', $de);
$at = function (int $n, string $tipo, string $cod, string $c, string $extra = '') use ($de, $tz, $jor, $uni, $dia): string {
    return "<return><assinaturaResponsavel>".str_repeat('QUJD', 50000)."</assinaturaResponsavel><dataCriacao>{$de}T00:00:05$tz</dataCriacao><dataFim>{$de}T00:00:04$tz</dataFim><dataInicio>{$de}T00:00:0$n$tz</dataInicio><execucaoDiaTrabalho>".$jor($c, '900')."</execucaoDiaTrabalho><latitude>-10.2</latitude>$extra<longitude>-37.4</longitude><numeroAtendimento>$dia$n</numeroAtendimento><pontoAtendimento><codigo>$cod</codigo><nome>PRODUTOR FICTICIO $n</nome>".$uni($c)."</pontoAtendimento><statusAtendimento>Finalizado</statusAtendimento><tipoVisita><codigo>$tipo</codigo></tipoVisita><usuario><nome>MOTORISTA FICTICIO</nome></usuario></return>";
};
$campo = fn(string $t, string $c, string $v): string => '<listaResposta><listaCampoResposta xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="ns2:wsDtoCampoResposta'.$t.'"><campoFormulario><codigo>'.$c.'</codigo></campoFormulario>'.$v.'</listaCampoResposta></listaResposta>';
$t = $modo === 'codigos' ? ['11', '12', '13'] : ['Coleta', 'Não Coleta', 'Saída'];
$xml = $resp($at(1, $t[0], '1200000001', '5055', $campo('Numerico', 'VOL', '<valorRespostaNumerico>850.5</valorRespostaNumerico>')).$at(2, $t[1], '1200010001', '5055', $campo('Enumeracao', 'JUST', '<valorRespostaEnumeracao><codigo>3</codigo><nome>Tanque vazio / não tem leite</nome></valorRespostaEnumeracao>')).$at(3, $t[2], 'NSG01', '5055').$at(4, $t[0], '1300000001', '5001'));
echo $modo === 'cortado' ? substr($xml, 0, (int)(strlen($xml) * .6)) : $xml;
