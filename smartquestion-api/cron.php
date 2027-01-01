<?php
declare(strict_types=1);
// Tarefa agendada (cron). Só roda pelo servidor, nunca pelo navegador.
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/src/servico.php';
ini_set('display_errors', '0'); ini_set('memory_limit', '512M'); date_default_timezone_set('America/Bahia');
try {
    $r = (new SqApi\Servico(SqApi\Config::localizar()))->sincronizar();
    echo date('d/m/Y H:i').' OK: '.$r['atendimentos'].' atendimentos, '.$r['jornadas'].' jornadas, '.($r['enviado_ao_rotas_hob'] ? 'enviado ao ROTAS HOB' : 'envio desligado').PHP_EOL;
} catch (SqApi\Falha $e) { echo date('d/m/Y H:i').' FALHA: '.$e->getMessage().PHP_EOL; exit(1); }
catch (Throwable $e) { echo date('d/m/Y H:i').' FALHA inesperada ('.get_class($e).')'.PHP_EOL; exit(1); }
