<?php
declare(strict_types=1);
namespace SqApi;

/** Transforma a resposta do SmartQuestion nos campos que o ROTAS HOB usa. */
final class Dados
{
    public const MOTIVOS = ['Tanque vazio / não tem leite','Alizarol positivo','Abrigo trancado','Leite quente','Produtor solicitou a não coleta','Parou de fornecer',
        'Segundo tanque vazio','Sem medida de régua','Sem tabela ou sem condição da leitura','Suspeita de antibiótico','Atoleiro no abrigo','Produtor ordenhando',
        'Coleta suspensa - pegar amostra','Coloração e/ou odor estranho','Leite congelado','Caminhão cheio','Coletado em outra rota','Caminhão quebrado','Porteira trancada',
        'Motorista sem chave','Solicitação transporte Piracanjuba','Coleta suspensa','Rota cancelada','Estrada interditada','Atoleiro','Troca de titularidade','Leite fora do padrão'];
    public const PRODUTOR = ['coleta', 'coleta agregado', 'pre coleta', 'nao coleta'];
    public const VIAGEM = ['saida','chegada','regresso','pausa','trevo','ocorrencia na viagem','engate','desengate','transvase'];

    public static function fuso(): \DateTimeZone { return new \DateTimeZone('America/Bahia'); }
    public static function chave(string $s): string
    {
        $s = strtr(mb_strtolower($s, 'UTF-8'), ['á'=>'a','à'=>'a','â'=>'a','ã'=>'a','é'=>'e','ê'=>'e','í'=>'i','ó'=>'o','ô'=>'o','õ'=>'o','ú'=>'u','ü'=>'u','ç'=>'c','º'=>' ','ª'=>' ']);
        return trim((string)preg_replace('/[^a-z0-9]+/', ' ', $s));
    }
    public static function pegar(mixed $no, string ...$caminho): string
    {
        foreach ($caminho as $p) {
            if (is_array($no) && array_is_list($no)) $no = $no[0] ?? null;
            $no = is_array($no) ? ($no[$p] ?? null) : null;
        }
        return is_string($no) ? trim((string)preg_replace('/[\x00-\x1f\x7f]+|\s+/u', ' ', $no)) : '';
    }
    private static function lista(mixed $v): array { return is_array($v) ? (array_is_list($v) ? $v : [$v]) : []; }
    private static function primeiro(string ...$v): string { foreach ($v as $s) if ($s !== '') return $s; return ''; }

    public static function hora(string $v): ?string
    {
        if (!preg_match('/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d+)?(Z|[+-]\d\d:\d\d)?$/', $v, $m)) return null;
        try { return (new \DateTimeImmutable($m[1].($m[2] ?? ''), self::fuso()))->setTimezone(self::fuso())->format('Y-m-d H:i:s'); } catch (\Exception) { return null; }
    }
    private static function rota(string ...$nomes): string
    {
        foreach ($nomes as $n) {
            if (preg_match('/\b(55\d{3})(?:\s*([DR])\b)?/i', $n, $m)) return $m[1].(isset($m[2]) ? ' '.strtoupper($m[2]) : '');
            if (preg_match('/\b(?:SOCORRO|SOS)\b/i', $n)) return 'ROTA SOCORRO';
        }
        return '';
    }
    private static function placa(string $p): string { $p = strtoupper(str_replace([' ', '-'], '', $p)); return preg_match('/^[A-Z]{3}\d[A-Z0-9]\d{2}$/', $p) ? $p : ''; }

    /** true/false quando o centro é conhecido; sem centro, decide pela numeração 55xxx da rota. */
    private static function doCentro(string $centro, string $rota, mixed ...$unidades): bool
    {
        $codigos = [];
        foreach ($unidades as $u) foreach (self::lista($u) as $x) if (($c = self::pegar($x, 'codigo')) !== '') $codigos[] = $c;
        return $codigos ? in_array($centro, $codigos, true) : ($centro === '5055' && str_starts_with($rota, '55'));
    }

    /** Respostas do formulário em pares código => valor, sem fotos nem assinaturas. */
    private static function respostas(mixed $listas): array
    {
        $saida = [];
        foreach (self::lista($listas) as $r) {
            if (!is_array($r)) continue;
            foreach (self::lista($r['listaCampoResposta'] ?? []) as $c) {
                if (!is_array($c)) continue;
                $codigo = self::pegar($c, 'campoFormulario', 'codigo'); $valor = '';
                foreach (['valorRespostaNumerico','valorRespostaTexto','valorRespostaBooleano','valorRespostaData','valorRespostaHora'] as $k) $valor = self::primeiro($valor, self::pegar($c, $k));
                $valor = self::primeiro($valor, self::pegar($c, 'valorRespostaEnumeracao', 'nome'), self::pegar($c, 'valorRespostaEnumeracao', 'codigo'));
                if ($codigo !== '' && $valor !== '') $saida[$codigo] = mb_substr($valor, 0, 300);
                if (isset($c['respostaFormulario'])) $saida += self::respostas($c['respostaFormulario']);
            }
            $saida += self::respostas($r['listaRespostasFilhas'] ?? []);
        }
        return $saida;
    }

    public static function tipos(Config $c): array
    {
        $mapa = [];
        foreach (explode(';', $c->get('TIPOS_VISITA')) as $par) { $p = explode('=', $par, 2); if (count($p) === 2) $mapa[self::chave($p[0])] = trim($p[1]); }
        return $mapa;
    }

    public static function atendimento(array $a, Config $c, array $tipos): ?array
    {
        $numero = self::pegar($a, 'numeroAtendimento'); $inicio = self::hora(self::pegar($a, 'dataInicio'));
        if (!preg_match('/^\d{1,19}$/', $numero) || !$inicio) return null;
        $j = is_array($a['execucaoDiaTrabalho'] ?? null) ? $a['execucaoDiaTrabalho'] : []; $p = is_array($a['pontoAtendimento'] ?? null) ? $a['pontoAtendimento'] : [];
        $ciclo = $j['cicloVisita'] ?? $j['planejamentoCicloVisita']['cicloVisita'] ?? [];
        $rota = self::rota(self::pegar($ciclo, 'nomeCicloVisita'), self::pegar($ciclo, 'codigo'));
        if (!self::doCentro($c->get('CENTRO', '5055'), $rota, $p['unidadeAtendimento'] ?? [], is_array($ciclo) ? ($ciclo['unidadeAtendimento'] ?? []) : [])) return null;
        $tipo = self::pegar($a, 'tipoVisita', 'codigo'); $tipo = $tipos[self::chave($tipo)] ?? $tipo;
        $respostas = self::respostas($a['listaResposta'] ?? []);
        $campo = static function (string $nome) use ($c, $respostas): string { foreach (explode(',', $c->get($nome)) as $k) if (($respostas[trim($k)] ?? '') !== '') return $respostas[trim($k)]; return ''; };
        $motivo = '';
        if (in_array(self::chave($tipo), ['pre coleta', 'nao coleta'], true)) {
            static $conhecidos = null; $conhecidos ??= array_combine(array_map(self::chave(...), self::MOTIVOS), self::MOTIVOS);
            $motivo = $campo('CAMPO_MOTIVO');
            if ($motivo === '') foreach ($respostas as $v) if (isset($conhecidos[self::chave($v)])) { $motivo = $conhecidos[self::chave($v)]; break; }
        }
        $litros = str_replace(',', '.', $campo('CAMPO_LITROS'));
        return ['numero'=>$numero, 'tipo'=>$tipo, 'produtor'=>self::pegar($p, 'codigo'), 'nome'=>self::pegar($p, 'nome'), 'inicio'=>$inicio,
            'fim'=>self::hora(self::pegar($a, 'dataFim')), 'criacao'=>self::hora(self::pegar($a, 'dataCriacao')), 'status'=>self::pegar($a, 'statusAtendimento'),
            'rota'=>$rota, 'placa'=>self::placa(self::pegar($j, 'veiculoPrimario', 'placa')), 'motorista'=>self::pegar($a, 'usuario', 'nome'),
            'jornada'=>self::pegar($j, 'numero'), 'litros'=>is_numeric($litros) ? (float)$litros : null, 'motivo'=>$motivo,
            'latitude'=>self::pegar($a, 'latitude'), 'longitude'=>self::pegar($a, 'longitude'), 'respostas'=>$respostas];
    }

    public static function jornada(array $j, Config $c): ?array
    {
        $numero = self::pegar($j, 'numero'); $inicio = self::hora(self::pegar($j, 'dataHoraInicioDia'));
        if (!preg_match('/^\d{1,19}$/', $numero) || !$inicio) return null;
        $plano = is_array($j['planejamentoCicloVisita'] ?? null) ? $j['planejamentoCicloVisita'] : []; $ciclo = $j['cicloVisita'] ?? $plano['cicloVisita'] ?? [];
        $rota = self::rota(self::pegar($ciclo, 'nomeCicloVisita'), self::pegar($ciclo, 'codigo'));
        if (!self::doCentro($c->get('CENTRO', '5055'), $rota, is_array($ciclo) ? ($ciclo['unidadeAtendimento'] ?? []) : [], $plano['unidadeAtendimento'] ?? [])) return null;
        $perfil = self::primeiro(self::pegar($j, 'usuario', 'perfilAtendimento', 'nome'), self::pegar($ciclo, 'perfilAtendimento', 'nome'));
        return ['numero'=>$numero, 'rota'=>$rota, 'inicio'=>$inicio, 'fim'=>self::hora(self::pegar($j, 'dataHoraFimDia')), 'status'=>self::pegar($j, 'statusExecucaoDiaTrabalho'),
            'placa'=>self::placa(self::pegar($j, 'veiculoPrimario', 'placa')), 'motorista'=>self::pegar($j, 'usuario', 'nome'),
            'perfil'=>preg_match('/\d{5,12}/', $perfil) ? mb_substr($perfil, 0, 200) : ''];
    }
}
