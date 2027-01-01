<?php
declare(strict_types=1);
namespace SqApi;

/** Erro com mensagem pronta para mostrar. $tipo: config, rede, bloqueado, credencial, permissao, servico, dados, envio. */
final class Falha extends \RuntimeException
{
    public function __construct(public readonly string $tipo, string $mensagem) { parent::__construct($mensagem); }
}

/** Configuração fora da pasta pública. Variável de ambiente do servidor vale mais que o arquivo. */
final class Config
{
    public const ARQUIVO = 'smartquestion.env';
    public const VERSAO = '1.0.1';
    private array $valores = [];

    public function __construct(public readonly string $dir)
    {
        $arquivo = $this->arquivo();
        if (!is_file($arquivo)) return;
        $texto = (string)preg_replace('/^\xEF\xBB\xBF/', '', (string)file_get_contents($arquivo));
        // Editor antigo do Windows salva acentos fora do UTF-8; sem converter, a senha iria vazia.
        if (!mb_check_encoding($texto, 'UTF-8')) $texto = mb_convert_encoding($texto, 'UTF-8', 'Windows-1252');
        foreach (preg_split('/\r\n|\n|\r/', $texto) as $linha) {
            // Só a primeira "=" separa: senha com "=", "#" ou espaço no meio funciona.
            if (!preg_match('/^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$/', $linha, $m)) continue;
            $valor = trim($m[2]);
            if (strlen($valor) >= 2 && ($valor[0] === '"' || $valor[0] === "'") && $valor[-1] === $valor[0]) $valor = substr($valor, 1, -1);
            $this->valores[$m[1]] = $valor;
        }
    }

    public static function localizar(): self
    {
        $dir = getenv('SQ_PRIVATE_DIR') ?: '';
        if ($dir === '') {
            for ($p = dirname(__DIR__); $p !== dirname($p); $p = dirname($p)) {
                if (basename($p) === 'public_html') { $dir = dirname($p).'/rotas-hob-smartquestion'; break; }
            }
        }
        if ($dir === '') throw new Falha('config', 'Defina SQ_PRIVATE_DIR com uma pasta fora da área pública do site.');
        return new self($dir);
    }

    public function arquivo(): string { return $this->dir.'/'.self::ARQUIVO; }
    public function get(string $nome, string $padrao = ''): string
    {
        $ambiente = getenv($nome);
        if (is_string($ambiente) && $ambiente !== '') return $ambiente;
        return ($this->valores[$nome] ?? '') !== '' ? $this->valores[$nome] : $padrao;
    }
    public function ligado(string $nome): bool { return in_array(strtolower($this->get($nome)), ['1', 'sim', 'true', 'on'], true); }
    public function inteiro(string $nome, int $padrao, int $min, int $max): int
    { $v = $this->get($nome); return preg_match('/^\d{1,6}$/', $v) ? max($min, min($max, (int)$v)) : $padrao; }

    /** Muda quando login, senha ou endereço mudam; libera novas tentativas após uma recusa. Não guarda a senha. */
    public function marcaCredencial(): string
    { return hash_hmac('sha256', $this->get('SMARTQUESTION_LOGIN')."\0".$this->get('SMARTQUESTION_SENHA')."\0".$this->get('SMARTQUESTION_URL')."\0".self::VERSAO, $this->get('API_TOKEN')); }

    /** O que foi lido do arquivo, sem mostrar a senha. */
    public function conferirAcesso(): array
    {
        $s = $this->get('SMARTQUESTION_SENHA'); $avisos = [];
        foreach (['SMARTQUESTION_LOGIN', 'SMARTQUESTION_SENHA'] as $n) {
            $b = $this->valores[$n] ?? ''; $a = getenv($n);
            if (is_string($a) && $a !== '' && $b !== '' && $a !== $b) $avisos[] = $n.' também existe nas variáveis do servidor, e é ela que vale.';
        }
        if (preg_match('/[\x{00A0}\x{200B}-\x{200F}\x{FEFF}]/u', $s)) $avisos[] = 'A senha tem um caractere invisível, comum ao copiar e colar. Digite-a de novo no arquivo.';
        return ['login'=>$this->get('SMARTQUESTION_LOGIN'), 'tamanho_senha'=>mb_strlen($s, 'UTF-8'), 'avisos'=>$avisos];
    }

    /** Cria a pasta e o arquivo modelo na primeira vez. */
    public function preparar(): bool
    {
        if (is_file($this->arquivo())) return false;
        if (!is_dir($this->dir) && !@mkdir($this->dir, 0700, true)) throw new Falha('config', 'Não consegui criar a pasta privada '.$this->dir);
        $modelo = str_replace('{{API_TOKEN}}', bin2hex(random_bytes(32)), (string)require __DIR__.'/modelo.php');
        $f = @fopen($this->arquivo(), 'x');
        if (!$f) { if (is_file($this->arquivo())) return false; throw new Falha('config', 'Não consegui criar '.$this->arquivo()); }
        chmod($this->arquivo(), 0600); fwrite($f, $modelo); fclose($f);
        return true;
    }
}
