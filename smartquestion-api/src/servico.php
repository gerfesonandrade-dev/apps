<?php
declare(strict_types=1);
namespace SqApi;

require_once __DIR__.'/config.php';
require_once __DIR__.'/cliente.php';
require_once __DIR__.'/dados.php';
require_once __DIR__.'/rotashob.php';
require_once __DIR__.'/receber.php';

final class Servico
{
    private const GUARDAR_DIAS = 35;
    public function __construct(public readonly Config $config) {}

    public function ler(string $nome): array
    { $f = $this->config->dir.'/'.$nome.'.json'; $d = is_file($f) ? json_decode((string)file_get_contents($f), true) : null; return is_array($d) ? $d : []; }
    private function gravar(string $nome, array $d): void
    {
        $f = $this->config->dir.'/'.$nome.'.json'; $tmp = $f.'.'.bin2hex(random_bytes(4)).'.tmp';
        $b = json_encode($d, JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_THROW_ON_ERROR);
        if (@file_put_contents($tmp, $b) !== strlen($b) || !chmod($tmp, 0600) || !rename($tmp, $f)) { @unlink($tmp); throw new Falha('config', 'Não consegui gravar os dados. Confira o espaço em disco.'); }
    }
    private function anotar(array $novo): void { $this->gravar('estado', array_merge($this->ler('estado'), $novo)); }

    /** Uma execução por vez. Depois de senha recusada, só tenta de novo quando o arquivo mudar, para não bloquear a conta. */
    private function executar(\Closure $fn): array
    {
        $trava = @fopen($this->config->dir.'/execucao.lock', 'c');
        if (!$trava) throw new Falha('config', 'A pasta privada ainda não está pronta.');
        if (!flock($trava, LOCK_EX | LOCK_NB)) throw new Falha('servico', 'Já existe uma leitura em andamento. Aguarde terminar.');
        try {
            $marca = $this->config->marcaCredencial();
            if (hash_equals((string)($this->ler('estado')['credencial_recusada'] ?? ''), $marca))
                throw new Falha('credencial', 'O acesso já foi recusado com este login e senha. As tentativas estão paradas para não bloquear a conta. Corrija o arquivo ou, se o acesso foi liberado pela TI, use o botão Liberar uma tentativa.');
            try { return $fn(); } catch (Falha $e) {
                $this->anotar(['ultimo_erro'=>['quando'=>date('c'), 'tipo'=>$e->tipo, 'mensagem'=>$e->getMessage()]] + ($e->tipo === 'credencial' ? ['credencial_recusada'=>$marca] : []));
                throw $e;
            }
        } finally { flock($trava, LOCK_UN); fclose($trava); }
    }

    /** Só pelo botão da página, nunca pelo cron. Uma nova recusa volta a parar tudo. */
    public function liberarTentativa(): void { $this->anotar(['credencial_recusada'=>null]); }
    public function parado(): bool { return hash_equals((string)($this->ler('estado')['credencial_recusada'] ?? ''), $this->config->marcaCredencial()); }

    /** Consulta mais leve possível: só a quantidade de atendimentos de hoje. */
    public function testar(): array
    {
        return $this->executar(function (): array {
            $hoje = new \DateTimeImmutable('today', Dados::fuso());
            $n = (new Cliente($this->config))->quantidade($hoje, $hoje->setTime(23, 59, 59));
            $this->anotar(['ultimo_teste'=>date('c'), 'ultimo_erro'=>null]);
            return ['ok'=>true, 'atendimentos_hoje_todos_os_centros'=>$n];
        });
    }

    public function sincronizar(?int $dias = null): array
    {
        return $this->executar(function () use ($dias): array {
            $dias ??= $this->config->inteiro('DIAS', 2, 1, 15);
            $leitura = new \DateTimeImmutable('now', Dados::fuso()); $hoje = $leitura->setTime(0, 0);
            $de = $hoje->modify('-'.($dias - 1).' days'); $cliente = new Cliente($this->config); $tipos = Dados::tipos($this->config);
            $atendimentos = []; $jornadas = []; $recebidos = 0;
            for ($d = $de; $d <= $hoje; $d = $d->modify('+1 day')) {
                foreach ($cliente->atendimentos($d, $d->setTime(23, 59, 59)) as $a) { $recebidos++; if (is_array($a) && ($r = Dados::atendimento($a, $this->config, $tipos))) $atendimentos[$r['numero']] = $r; }
            }
            foreach ($cliente->jornadas($de, $hoje->setTime(23, 59, 59)) as $j) if (is_array($j) && ($r = Dados::jornada($j, $this->config))) $jornadas[$r['numero']] = $r;
            // Quando o atendimento não traz a jornada completa, aproveita a da lista de jornadas.
            foreach ($atendimentos as &$a) if ($j = $jornadas[$a['jornada']] ?? null) foreach (['rota', 'placa'] as $k) if ($a[$k] === '') $a[$k] = $j[$k];
            unset($a);
            foreach (['atendimentos'=>$atendimentos, 'jornadas'=>$jornadas] as $nome=>$novos) {
                $corte = $hoje->modify('-'.self::GUARDAR_DIAS.' days')->format('Y-m-d');
                // O período lido é substituído por inteiro; o que foi excluído no SmartQuestion sai daqui também.
                $antigos = array_filter($this->ler($nome), static fn(array $r): bool => $r['inicio'] >= $corte && $r['inicio'] < $de->format('Y-m-d'));
                $this->gravar($nome, $antigos + $novos);
            }
            $resumo = ['ok'=>true, 'leitura'=>$leitura->format('c'), 'de'=>$de->format('Y-m-d'), 'ate'=>$hoje->format('Y-m-d'), 'recebidos_todos_os_centros'=>$recebidos,
                'atendimentos'=>count($atendimentos), 'jornadas'=>count($jornadas), 'conferencia'=>self::conferencia($atendimentos, $jornadas), 'enviado_ao_rotas_hob'=>false];
            $this->anotar(['ultima_leitura'=>$resumo, 'ultimo_erro'=>null]);
            if ($this->config->ligado('ENVIAR_AO_ROTAS_HOB')) {
                $resumo['rotas_hob'] = (new RotasHob($this->config))->enviar($atendimentos, $jornadas, $resumo['de'], $resumo['ate'], $leitura);
                $resumo['enviado_ao_rotas_hob'] = true;
                $this->anotar(['ultima_leitura'=>$resumo, 'ultimo_envio'=>date('c')]);
            }
            return $resumo;
        });
    }

    /** Entrada da extensão: confere o Excel, repassa ao ROTAS HOB (se ligado) e guarda para a API. */
    public function receber(array $meta, ?string $arquivo): array
    {
        $trava = @fopen($this->config->dir.'/recebimento.lock', 'c');
        if (!$trava || !flock($trava, LOCK_EX)) throw new Falha('rede', 'A pasta privada não está pronta.');
        try {
            $novos = $arquivo ? Receber::ler($arquivo, $meta) : [];
            $hob = $this->config->ligado('ENVIAR_AO_ROTAS_HOB') ? (new RotasHob($this->config))->repassar($meta, $arquivo) : null;
            $anterior = (string)($this->ler('estado')['recebimento_lido_em'] ?? '');
            $velho = $anterior !== '' && new \DateTimeImmutable($meta['observedAt']) <= new \DateTimeImmutable($anterior);
            if (!$velho) {
                $corte = (new \DateTimeImmutable('now', Dados::fuso()))->modify('-'.self::GUARDAR_DIAS.' days')->format('Y-m-d');
                $fica = array_filter($this->ler('atendimentos'), static fn(array $r): bool => $r['inicio'] >= $corte && (substr($r['inicio'], 0, 10) < $meta['from'] || substr($r['inicio'], 0, 10) > $meta['to']));
                $this->gravar('atendimentos', $fica + $novos);
            }
            $tipos = array_count_values(array_map(static fn($r) => $r['tipo'] ?: '(vazio)', array_values($novos)));
            $this->anotar(['ultima_leitura'=>['origem'=>'extensão', 'leitura'=>(new \DateTimeImmutable($meta['observedAt']))->setTimezone(Dados::fuso())->format('c'), 'de'=>$meta['from'], 'ate'=>$meta['to'],
                'atendimentos'=>count($novos), 'tipos'=>$tipos, 'enviado_ao_rotas_hob'=>$hob !== null], 'ultimo_erro'=>null] + ($velho ? [] : ['recebimento_lido_em'=>$meta['observedAt']]) + ($hob ? ['ultimo_envio'=>date('c')] : []));
            return ['ok'=>true, 'rows'=>$meta['expectedRows'], 'accepted'=>count($novos), 'stale'=>$velho, 'rotas_hob'=>$hob];
        } catch (Falha $e) {
            $this->anotar(['ultimo_erro'=>['quando'=>date('c'), 'tipo'=>$e->tipo, 'mensagem'=>$e->getMessage()]]); throw $e;
        } finally { flock($trava, LOCK_UN); fclose($trava); }
    }

    /** Só contagens e códigos de campos: pode ser compartilhado sem expor produtor, motorista ou placa. */
    private static function conferencia(array $atendimentos, array $jornadas): array
    {
        $conta = static fn(array $l, string $k): array => array_count_values(array_map(static fn($r) => $r[$k] === '' ? '(vazio)' : $r[$k], array_values($l)));
        $cheios = static fn(array $l, string $k): int => count(array_filter($l, static fn($r) => !in_array($r[$k], ['', null], true)));
        $campos = [];
        foreach ($atendimentos as $a) foreach ($a['respostas'] as $codigo=>$v) $campos[$codigo] = ($campos[$codigo] ?? 0) + 1;
        arsort($campos); $c = ['tipos'=>$conta($atendimentos, 'tipo'), 'status'=>$conta($atendimentos, 'status'), 'status_jornadas'=>$conta($jornadas, 'status'), 'campos_do_formulario'=>array_slice($campos, 0, 80, true), 'preenchidos'=>[]];
        foreach (['produtor','rota','placa','motorista','jornada','fim','litros','motivo'] as $k) $c['preenchidos'][$k] = $cheios($atendimentos, $k);
        return $c;
    }

    public function situacao(): array
    {
        $e = $this->ler('estado');
        return ['ok'=>true, 'agora'=>date('c'), 'envio_ligado'=>$this->config->ligado('ENVIAR_AO_ROTAS_HOB'), 'ultimo_teste'=>$e['ultimo_teste'] ?? null,
            'ultima_leitura'=>$e['ultima_leitura'] ?? null, 'ultimo_envio'=>$e['ultimo_envio'] ?? null, 'ultimo_erro'=>$e['ultimo_erro'] ?? null];
    }

    public function consultar(string $recurso, array $q): array
    {
        $texto = static fn(string $k): string => is_string($q[$k] ?? null) ? trim($q[$k]) : '';
        $hoje = (new \DateTimeImmutable('now', Dados::fuso()))->format('Y-m-d'); $de = $texto('de') ?: $hoje; $ate = $texto('ate') ?: max($de, $hoje);
        foreach ([$de, $ate] as $d) { $x = \DateTimeImmutable::createFromFormat('!Y-m-d', $d); if (!$x || $x->format('Y-m-d') !== $d) throw new Falha('dados', 'Use datas no formato AAAA-MM-DD.'); }
        $limpar = static fn(string $s): string => str_replace(' ', '', strtoupper($s));
        $itens = array_values(array_filter($this->ler($recurso), static function (array $r) use ($de, $ate, $texto, $limpar): bool {
            if (substr($r['inicio'], 0, 10) < $de || substr($r['inicio'], 0, 10) > $ate) return false;
            foreach (['rota', 'placa', 'produtor'] as $k) if ($texto($k) !== '' && $limpar($r[$k] ?? '') !== $limpar($texto($k))) return false;
            return $texto('tipo') === '' || Dados::chave($r['tipo'] ?? '') === Dados::chave($texto('tipo'));
        }));
        usort($itens, static fn($a, $b) => $a['inicio'] <=> $b['inicio']);
        return ['ok'=>true, 'de'=>$de, 'ate'=>$ate, 'atualizado_em'=>$this->ler('estado')['ultima_leitura']['leitura'] ?? null, 'total'=>count($itens), 'itens'=>$itens];
    }
}
