<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') exit;
require __DIR__.'/../src/servico.php';
use SqApi\{Config, Servico, Falha};
date_default_timezone_set('America/Bahia');
$n = 0; function ok(bool $c, string $nome): void { global $n; if (!$c) { echo "FALHOU: $nome\n"; exit(1); } $n++; echo "ok  $nome\n"; }
$priv = getenv('SQ_PRIVATE_DIR'); $modo = fn(string $m) => file_put_contents(getenv('SQ_FALSO_MODO'), $m);
$chamadas = fn(): int => substr_count((string)file_get_contents(getenv('SQ_FALSO_LOG')), "\n");
$erro = function (Closure $f): string { try { $f(); return ''; } catch (Falha $e) { return $e->tipo; } };
function http(string $url, array $h = [], ?array $post = null): array
{ global $jar; $c = curl_init($url); curl_setopt_array($c, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_HTTPHEADER=>$h, CURLOPT_COOKIEFILE=>'', CURLOPT_COOKIE=>$jar ?? '', CURLOPT_HEADERFUNCTION=>function ($c, $l) { global $jar; if (preg_match('/^Set-Cookie: (sqapi=[^;]+)/i', $l, $m)) $jar = $m[1]; return strlen($l); }] + ($post ? [CURLOPT_POSTFIELDS=>http_build_query($post)] : []));
  $b = (string)curl_exec($c); return [(int)curl_getinfo($c, CURLINFO_RESPONSE_CODE), $b]; }
$B = 'http://127.0.0.1:8902/index.php';

[$c, $p] = http($B); $env = $priv.'/smartquestion.env';
ok($c === 200 && is_file($env) && (fileperms($env) & 0777) === 0600, 'primeira visita cria o arquivo privado');
$orig = file_get_contents($env); preg_match('/API_TOKEN=(\w{64})/', $orig, $m); $token = $m[1];
ok(!str_contains($p, $token), 'página não mostra a chave');
ok($erro(fn() => (new Servico(new Config($priv)))->testar()) === 'config', 'sem senha avisa e não chama');
$por = fn(array $v) => file_put_contents($env, preg_replace_callback('/^(\w+)=.*$/m', fn($m) => $m[1].'='.($v[$m[1]] ?? substr($m[0], strlen($m[1]) + 1)), $orig));
$base = ['SMARTQUESTION_LOGIN'=>'teste', 'SMARTQUESTION_SENHA'=>'errada', 'SMARTQUESTION_URL'=>'http://127.0.0.1:8901/', 'CAMPO_LITROS'=>'VOL'];
$por($base); $s = fn() => new Servico(new Config($priv));
ok($erro(fn() => $s()->testar()) === 'credencial', 'senha errada é identificada');
$q = $chamadas(); ok($erro(fn() => $s()->sincronizar()) === 'credencial' && $chamadas() === $q, 'não insiste com a mesma senha recusada');
ok(str_contains($s()->situacao()['ultimo_erro']['mensagem'], '"Usuário ou senha inválidos"'), 'mostra a resposta do SmartQuestion');
$s()->liberarTentativa(); ok($erro(fn() => $s()->testar()) === 'credencial' && $chamadas() === $q + 1 && $s()->parado(), 'liberar permite uma tentativa só');
$base['SMARTQUESTION_SENHA'] = 'a=b#c &<ç'; $por($base);
ok($s()->testar()['atendimentos_hoje_todos_os_centros'] === 7, 'senha corrigida libera; símbolos na senha funcionam');
file_put_contents($env, mb_convert_encoding(file_get_contents($env), 'Windows-1252', 'UTF-8')); ok($s()->testar()['ok'] && $s()->config->conferirAcesso()['tamanho_senha'] === 9, 'senha com acento funciona em arquivo salvo pelo Windows'); $por($base);
$modo('bloqueio'); ok($erro(fn() => $s()->testar()) === 'bloqueado', 'bloqueio do servidor é diferente de senha errada');
$modo('cortado'); ok($erro(fn() => $s()->sincronizar()) === 'servico' && !is_file($priv.'/atendimentos.json'), 'resposta cortada não é gravada');
$modo(''); $r = $s()->sincronizar();
ok($r['recebidos_todos_os_centros'] === 8 && $r['atendimentos'] === 6 && $r['jornadas'] === 1 && !$r['enviado_ao_rotas_hob'], 'lê dois dias só do centro 5055, sem enviar');
ok(!str_contains(json_encode($r, JSON_UNESCAPED_UNICODE), 'FICTICIO') && !str_contains(json_encode($r), 'ABC1D23'), 'conferência sem dados pessoais');
ok(!str_contains(implode('', array_map('file_get_contents', glob($priv.'/*.json'))), 'a=b#c'), 'senha não vai para os arquivos de dados');
ok(http($B.'?recurso=atendimentos')[0] === 401 && http($B.'?recurso=atendimentos', ['Authorization: Bearer x'])[0] === 401, 'API exige a chave');
[$c, $b] = http($B.'?recurso=atendimentos&tipo=coleta&rota=55001D', ['Authorization: Bearer '.$token]); $d = json_decode($b, true);
ok($c === 200 && $d['total'] === 1 && $d['itens'][0]['litros'] === 850.5 && $d['itens'][0]['placa'] === 'ABC1D23', 'API filtra por tipo e rota e traz litros');
ok(http($B.'?recurso=atendimentos&de=2026-99-99', ['Authorization: Bearer '.$token])[0] === 400, 'data inválida é recusada');
http($B, [], ['acao'=>'entrar', 'chave'=>$token]); [, $p] = http($B);
ok(str_contains($p, 'Ler dados agora') && !str_contains($p, 'a=b#c'), 'entra na página com a chave');
preg_match('/name="csrf" value="(\w+)"/', $p, $m); [, $p] = http($B, [], ['acao'=>'testar', 'csrf'=>$m[1]]); ok(str_contains($p, 'Acesso confirmado'), 'botão Testar acesso');
if (getenv('SQ_PAGINA')) file_put_contents(getenv('SQ_PAGINA'), http($B)[1]);

// ---- Entrada da extensão ----
function xlsx(array $linhas): string
{ $f = tempnam(sys_get_temp_dir(), 'x'); $z = new ZipArchive(); $z->open($f, ZipArchive::OVERWRITE); $s = []; $x = '';
  foreach ($linhas as $i=>$l) { $x .= '<row r="'.($i+1).'">'; foreach ($l as $c=>$v) { $r = chr(65+$c).($i+1); if (is_float($v)) $x .= "<c r=\"$r\"><v>$v</v></c>"; else { $s[] = $v; $x .= "<c r=\"$r\" t=\"s\"><v>".(count($s)-1).'</v></c>'; } } $x .= '</row>'; }
  $n = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'; $z->addFromString('xl/workbook.xml', "<workbook $n/>"); $z->addFromString('xl/worksheets/sheet1.xml', "<worksheet $n><sheetData>$x</sheetData></worksheet>");
  $z->addFromString('xl/sharedStrings.xml', "<sst $n>".implode('', array_map(fn($t) => '<si><t>'.htmlspecialchars($t).'</t></si>', $s)).'</sst>'); $z->close(); return $f; }
function enviar(string $chave, array $meta, string $f): array
{ $c = curl_init('http://127.0.0.1:8902/index.php?recurso=receber'); curl_setopt_array($c, [CURLOPT_RETURNTRANSFER=>true, CURLOPT_HTTPHEADER=>['X-TLC-Sync-Key: '.$chave], CURLOPT_POSTFIELDS=>['meta'=>json_encode($meta), 'export'=>new CURLFile($f, '', 'movement.xlsx')]]);
  $b = curl_exec($c); return [(int)curl_getinfo($c, CURLINFO_RESPONSE_CODE), json_decode($b, true)]; }
$hoje = date('Y-m-d'); $br = date('d/m/Y'); $serie = (float)(new DateTime('1899-12-30'))->diff(new DateTime($hoje))->days;
$tab = [['N° Atendimento','Ponto Atendimento','Tipo Visita','Data Início','Data Fim','Veículo','Rota','Quantidade','Motorista'],
  ['5.001','1200000001 - PRODUTOR FICTICIO','Coleta',"$br 00:00:01","$br 00:00:02",'ABC-1D23','55001 D','1.250,5','MOTORISTA FICTICIO'], ['5002','1200010001 - PRODUTOR DOIS','Não Coleta',$serie,$serie,'ABC-1D23','55001 D','','MOTORISTA FICTICIO']];
$lido = fn(): string => (new DateTime('now', new DateTimeZone('UTC')))->format('Y-m-d\TH:i:s.v\Z');
$meta = ['schema'=>'tlc-smartquestion-export/1','kind'=>'movement','center'=>'5055','from'=>$hoje,'to'=>$hoje,'expectedRows'=>2,'anchors'=>['5001','5002'],'complete'=>true,'observedAt'=>$lido()];
$semSenha = ['SMARTQUESTION_SENHA'=>'']; $por($semSenha); $f = xlsx($tab);
ok(enviar('x', $meta, $f)[0] === 403, 'recebimento exige a chave');
ok(enviar($token, ['expectedRows'=>3] + $meta, $f)[0] === 422 && enviar($token, ['anchors'=>['9']] + $meta, $f)[0] === 422, 'recusa Excel diferente da consulta');
[$c, $r] = enviar($token, $meta, $f); ok($c === 200 && $r['ok'] && $r['rows'] === 2 && $r['rotas_hob'] === null, 'recebe o Excel da extensão sem senha do SmartQuestion');
$d = json_decode(http($B.'?recurso=atendimentos&produtor=1200000001', ['Authorization: Bearer '.$token])[1], true); ok($d['total'] === 1 && $d['itens'][0]['litros'] === 1250.5 && $d['itens'][0]['placa'] === 'ABC1D23' && $d['itens'][0]['numero'] === '5001', 'API devolve o que veio no Excel');
[, $p] = http($B); ok(str_contains($p, 'recurso=receber') && !str_contains($p, 'Testar acesso'), 'página mostra o endereço da extensão'); if (getenv('SQ_PAGINA')) file_put_contents(getenv('SQ_PAGINA'), $p);

if ($argv[1] ?? '') {
    $_SERVER['DOCUMENT_ROOT'] = $argv[1]; require $argv[1].'/src/bootstrap.php';
    $dir = getenv('GSSIS_BOT_PRIVATE_DIR'); $chave = (new Gssis\SmartQuestionSync($dir))->addComputer('API');
    $base += ['ENVIAR_AO_ROTAS_HOB'=>'sim', 'ROTAS_HOB_URL'=>'http://127.0.0.1:8903/webhook.php?tlc_auto_sync=1', 'ROTAS_HOB_CHAVE'=>$chave];
    $modo('codigos'); $por($base); ok($erro(fn() => $s()->sincronizar()) === 'dados' && !is_file($dir.'/operational/movement.json'), 'tipo desconhecido não é enviado');
    $por($base + ['TIPOS_VISITA'=>'11=Coleta;12=Não Coleta;13=Saída']); $r = $s()->sincronizar();
    ok($r['rotas_hob']['atendimentos']['accepted'] === 4 && $r['rotas_hob']['jornadas']['accepted'] === 1 && $r['rotas_hob']['motivos']['count'] === 2, 'GS SIS aceita atendimentos, jornadas e motivos');
    $mov = json_decode(file_get_contents($dir.'/operational/movement.json'), true); $oc = json_decode(file_get_contents($dir.'/operational/occurrences.json'), true);
    $x = array_values($mov['records'])[0]; ok($x['code'] === '1200000001' && $x['route'] === '55001 D' && $x['vehicle'] === 'ABC1D23' && $x['driver'] === 'MOTORISTA FICTICIO' && count($mov['departure_events']) === 2, 'GS SIS guarda produtor, rota, placa, motorista e saídas');
    ok(array_values($oc['records'])[0]['reason'] === 'Tanque vazio / não tem leite', 'GS SIS guarda o motivo');
    $por($semSenha + $base); sleep(1); [$c, $r] = enviar($token, ['observedAt'=>$lido()] + $meta, $f);
    $mov = json_decode(file_get_contents($dir.'/operational/movement.json'), true);
    ok($c === 200 && $r['rotas_hob']['accepted'] === 2 && isset($mov['records']['5001']), 'repassa o Excel ao GS SIS');
    $por(['ROTAS_HOB_CHAVE'=>str_repeat('0', 64)] + $base + ['TIPOS_VISITA'=>'11=Coleta']); ok($erro(fn() => $s()->sincronizar()) === 'envio', 'chave do painel errada é avisada');
}
echo "$n verificações passaram\n";
