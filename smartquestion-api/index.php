<?php
declare(strict_types=1);
require __DIR__.'/src/servico.php';
use SqApi\{Config, Falha, Receber, Servico};
ini_set('display_errors', '0'); date_default_timezone_set('America/Bahia');
header('Cache-Control: no-store'); header('X-Content-Type-Options: nosniff'); header('Referrer-Policy: no-referrer'); header('X-Robots-Tag: noindex');

function responder(int $codigo, array $dados): never
{ http_response_code($codigo); header('Content-Type: application/json; charset=utf-8'); echo json_encode($dados, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE); exit; }
function h(mixed $v): string { return htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8'); }

$recurso = $_GET['recurso'] ?? null;
try {
    $config = Config::localizar();
    $token = $config->get('API_TOKEN'); $servico = new Servico($config);
    if ($recurso === 'receber') {
        $chave = (string)($_SERVER['HTTP_X_TLC_SYNC_KEY'] ?? '');
        if (strlen($token) < 32 || !hash_equals($token, $chave)) responder(403, ['ok'=>false, 'error'=>'Chave da API ausente ou inválida.']);
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') responder(405, ['ok'=>false, 'error'=>'Use POST.']);
        ini_set('memory_limit', '512M');
        try { responder(200, $servico->receber(...Receber::pedido())); }
        catch (Falha $e) { responder(in_array($e->tipo, ['dados', 'envio'], true) ? 422 : 503, ['ok'=>false, 'error'=>$e->getMessage()]); }
    }
    if ($recurso !== null) {
        $aut = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
        if (strlen($token) < 32 || !preg_match('/^Bearer (\S+)$/i', $aut, $m) || !hash_equals($token, $m[1])) responder(401, ['ok'=>false, 'erro'=>'Chave da API ausente ou inválida.']);
        if ($_SERVER['REQUEST_METHOD'] !== 'GET') responder(405, ['ok'=>false, 'erro'=>'Somente leitura.']);
        if ($recurso === 'situacao') responder(200, $servico->situacao());
        if (!in_array($recurso, ['atendimentos', 'jornadas'], true)) responder(404, ['ok'=>false, 'erro'=>'Recursos: situacao, atendimentos, jornadas.']);
        responder(200, $servico->consultar($recurso, $_GET));
    }
} catch (Falha $e) { if ($recurso !== null) responder($e->tipo === 'dados' ? 400 : 503, ['ok'=>false, 'erro'=>$e->getMessage()]); http_response_code(503); exit(h($e->getMessage())); }
catch (Throwable) { if ($recurso !== null) responder(500, ['ok'=>false, 'erro'=>'Falha interna.']); http_response_code(500); exit('Falha interna.'); }

// ---- Página de configuração e teste ----
header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
$local = ($_SERVER['REMOTE_ADDR'] ?? '') === '127.0.0.1';
session_name('sqapi'); session_start(['cookie_httponly'=>true, 'cookie_samesite'=>'Strict', 'cookie_secure'=>!$local, 'use_strict_mode'=>true]);
$aviso = null; $resultado = null; $novo = false;
try {
    $novo = $config->preparar();
    if ($novo) { $config = Config::localizar(); $servico = new Servico($config); $token = $config->get('API_TOKEN'); }
    $dentro = strlen($token) >= 32 && hash_equals(hash('sha256', $token), (string)($_SESSION['entrada'] ?? ''));
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        $acao = (string)($_POST['acao'] ?? '');
        if ($acao === 'entrar') {
            if (strlen($token) >= 32 && hash_equals($token, trim((string)($_POST['chave'] ?? '')))) { session_regenerate_id(true); $_SESSION = ['entrada'=>hash('sha256', $token), 'csrf'=>bin2hex(random_bytes(16))]; $dentro = true; }
            else { sleep(1); $aviso = 'Chave incorreta. Copie o valor de API_TOKEN do arquivo.'; }
        } elseif ($dentro && hash_equals((string)($_SESSION['csrf'] ?? ''), (string)($_POST['csrf'] ?? ''))) {
            set_time_limit(600); ini_set('memory_limit', '512M');
            if ($acao === 'sair') { $_SESSION = []; session_destroy(); $dentro = false; }
            if ($acao === 'liberar') { $servico->liberarTentativa(); $aviso = 'Uma nova tentativa foi liberada. Clique em Testar acesso só uma vez.'; }
            if ($acao === 'testar') $resultado = $servico->testar();
            if ($acao === 'ler') $resultado = $servico->sincronizar();
        }
    }
} catch (Falha $e) { $aviso = $e->getMessage(); } catch (Throwable) { $aviso = 'Falha inesperada. Nada foi alterado no ROTAS HOB.'; }
$dentro ??= false; $ws = $config->get('SMARTQUESTION_SENHA') !== ''; $s = $dentro ? $servico->situacao() : []; $csrf = h($_SESSION['csrf'] ?? '');
$quando = static fn(?string $d): string => $d ? (new DateTimeImmutable($d))->setTimezone(new DateTimeZone('America/Bahia'))->format('d/m/Y H:i') : 'ainda não';
?><!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SmartQuestion no ROTAS HOB</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;color:#17241c;background:#f4f7f4}section{background:#fff;border:1px solid #d5dfd7;border-radius:12px;padding:1.25rem;margin:1rem 0}h1{font-size:1.5rem}h2{font-size:1.1rem;margin-top:0}button{font:inherit;padding:.7rem 1.1rem;border:0;border-radius:8px;background:#14663a;color:#fff;cursor:pointer;margin:.25rem .5rem .25rem 0}button.s{background:#e3ebe5;color:#17241c}input{font:inherit;width:100%;padding:.6rem;box-sizing:border-box;border:1px solid #9fb0a5;border-radius:8px;margin:.4rem 0}.a{background:#fff3e0;border-color:#e0a04a}.o{background:#e7f5ec;border-color:#6fb589}code,pre{background:#eef2ef;border-radius:6px;padding:.1rem .35rem;overflow-wrap:anywhere}pre{padding:1rem;white-space:pre-wrap;font-size:.85rem}form{display:inline}dt{font-weight:600}dd{margin:0 0 .6rem}</style>
<h1>SmartQuestion no ROTAS HOB</h1><p>Versão <?=Config::VERSAO?></p>
<?php if ($aviso): ?><section class="a" role="alert"><?=h($aviso)?></section><?php endif; ?>
<?php if ($resultado): ?><section class="o" role="status"><?=isset($resultado['atendimentos']) ? h('Leitura concluída: '.$resultado['atendimentos'].' atendimentos e '.$resultado['jornadas'].' jornadas do centro. '.($resultado['enviado_ao_rotas_hob'] ? 'Enviado ao ROTAS HOB.' : 'Nada foi enviado ao ROTAS HOB (envio desligado).')) : h('Acesso confirmado. O SmartQuestion respondeu com '.$resultado['atendimentos_hoje_todos_os_centros'].' atendimentos hoje, somando todos os centros.')?></section><?php endif; ?>
<?php if (!$dentro): ?>
<section><h2>Entre nesta página</h2><p>No gerenciador de arquivos da hospedagem, na pasta ao lado de <code>public_html</code>, abra <code><?=h(basename($config->dir).'/'.Config::ARQUIVO)?></code> e copie o valor de <code>API_TOKEN</code>.</p><form method="post"><input type="hidden" name="acao" value="entrar"><label for="chave">Chave (API_TOKEN)</label><input id="chave" name="chave" type="password" autocomplete="off" required><button>Entrar</button></form></section>
<?php else: ?>
<section><h2>Extensão do navegador</h2><p>No navegador, abra a extensão TLC e preencha “Atendimentos automáticos” com este endereço e com a chave <code>API_TOKEN</code>:</p><pre>https://<?=h($_SERVER['HTTP_HOST'] ?? 'gssis.com.br')?>/smartquestion-api/index.php?recurso=receber</pre><p>A senha do SmartQuestion não é necessária aqui.</p></section>
<section><h2><?=$ws ? 'Testar WebService' : 'Sessão'?></h2>
<?php foreach ((!$ws ? [] : ($servico->parado() ? ['liberar'=>'Liberar uma tentativa'] : ['testar'=>'Testar acesso', 'ler'=>'Ler dados agora'])) + ['sair'=>'Sair'] as $a=>$rotulo): ?><form method="post"><input type="hidden" name="csrf" value="<?=$csrf?>"><input type="hidden" name="acao" value="<?=$a?>"><button<?=$a === 'sair' ? ' class="s"' : ''?>><?=$rotulo?></button></form><?php endforeach; ?></section>
<?php if ($ws): ?><section><h2>Acesso lido do arquivo</h2><?php $ac = $config->conferirAcesso(); ?><dl><dt>Login</dt><dd><?=h($ac['login'] ?: 'vazio')?></dd><dt>Senha</dt><dd><?=$ac['tamanho_senha'] ? $ac['tamanho_senha'].' caracteres. Confira se é o tamanho da sua senha.' : 'vazia'?></dd></dl><?php foreach ($ac['avisos'] as $x): ?><p><?=h($x)?></p><?php endforeach; ?></section><?php endif; ?>
<section><h2>Situação</h2><dl><dt>Último acesso confirmado</dt><dd><?=h($quando($s['ultimo_teste']))?></dd><dt>Última leitura</dt><dd><?=h($quando($s['ultima_leitura']['leitura'] ?? null))?></dd><dt>Envio ao ROTAS HOB</dt><dd><?=$s['envio_ligado'] ? 'Ligado. Último envio: '.h($quando($s['ultimo_envio'])) : 'Desligado'?></dd><?php if ($s['ultimo_erro']): ?><dt>Último erro</dt><dd><?=h($quando($s['ultimo_erro']['quando']).': '.$s['ultimo_erro']['mensagem'])?></dd><?php endif; ?></dl></section>
<?php if ($s['ultima_leitura']): ?><section><h2>Conferência</h2><p>Só contagens e códigos de campos, sem nomes, placas ou senha. Pode copiar e mandar no chat.</p><pre><?=h(json_encode($s['ultima_leitura'], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE))?></pre></section><?php endif; ?>
<?php endif; ?></html>
