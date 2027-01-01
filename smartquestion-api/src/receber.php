<?php
declare(strict_types=1);
namespace SqApi;

/** Recebe da extensão o Excel de Atendimentos que o próprio SmartQuestion gerou na tela. */
final class Receber
{
    private const MAX = 15 * 1024 * 1024;

    public static function pedido(): array
    {
        if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > self::MAX + 65536) throw new Falha('dados', 'O Excel passa de 15 MB.');
        if (str_starts_with(strtolower($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json')) {
            $j = json_decode((string)file_get_contents('php://input', false, null, 0, 32769), true);
            if (!is_array($j) || ($j['empty'] ?? null) !== true || !is_array($j['meta'] ?? null)) throw new Falha('dados', 'Consulta vazia inválida.');
            return [self::meta($j['meta'], true), null];
        }
        $f = $_FILES['export'] ?? null; $m = json_decode(is_string($_POST['meta'] ?? null) ? $_POST['meta'] : '', true);
        if (!is_array($m) || !is_array($f) || ($f['error'] ?? 1) !== UPLOAD_ERR_OK || !is_string($f['tmp_name'] ?? null) || !is_uploaded_file($f['tmp_name'])) throw new Falha('dados', 'O Excel não chegou completo.');
        return [self::meta($m, false), $f['tmp_name']];
    }

    private static function meta(array $m, bool $vazio): array
    {
        $dia = static fn($d): bool => is_string($d) && ($x = \DateTimeImmutable::createFromFormat('!Y-m-d', $d)) && $x->format('Y-m-d') === $d;
        if (($m['schema'] ?? '') !== 'tlc-smartquestion-export/1' || ($m['kind'] ?? '') !== 'movement' || ($m['center'] ?? '') !== '5055' || ($m['complete'] ?? null) !== true
            || !is_int($m['expectedRows'] ?? null) || $m['expectedRows'] < 0 || ($m['expectedRows'] === 0) !== $vazio || !is_array($m['anchors'] ?? null)
            || !$dia($m['from'] ?? null) || !$dia($m['to'] ?? null) || $m['from'] > $m['to'] || !is_string($m['observedAt'] ?? null)) throw new Falha('dados', 'Os dados da consulta não conferem.');
        try { new \DateTimeImmutable($m['observedAt']); } catch (\Exception) { throw new Falha('dados', 'Data de leitura inválida.'); }
        return $m;
    }

    /** @return array<string,array> atendimentos por número, só depois de conferir total, período e identificadores */
    public static function ler(string $arquivo, array $meta): array
    {
        $linhas = self::planilha($arquivo); $saida = []; $ids = [];
        if (count($linhas) !== $meta['expectedRows']) throw new Falha('dados', 'O Excel tem '.count($linhas).' linhas, mas a consulta mostrava '.$meta['expectedRows'].'.');
        foreach ($linhas as $l) {
            $g = static function (string ...$nomes) use ($l): string { foreach ($nomes as $n) if (($l[$n] ?? '') !== '') return $l[$n]; return ''; };
            $numero = self::numero($g('n atendimento')); $inicio = self::data($g('data inicio'));
            if ($numero === '' || !$inicio || isset($ids[$numero]) || substr($inicio, 0, 10) < $meta['from'] || substr($inicio, 0, 10) > $meta['to']) throw new Falha('dados', 'O Excel tem uma linha com número ou data que não confere.');
            $ids[$numero] = true; $ponto = $g('ponto atendimento');
            preg_match('/^(\d{5,15})\s*(?:[-–—]\s*(.*))?$/u', $ponto, $p);
            $litros = $g('quantidade', 'qtd', 'volume coletado', 'litros', 'volume');
            if (str_contains($litros, ',')) $litros = str_replace(',', '.', str_replace('.', '', $litros));
            $jornada = self::numero($g('n dia de trabalho', 'numero dia de trabalho', 'dia de trabalho'));
            $saida[$numero] = ['numero'=>$numero, 'tipo'=>$g('tipo visita'), 'produtor'=>$p[1] ?? '', 'nome'=>$p ? ($p[2] ?? '') : $ponto, 'inicio'=>$inicio, 'fim'=>self::data($g('data fim')), 'criacao'=>self::data($g('data criacao')),
                'status'=>$g('status'), 'rota'=>$g('rota'), 'placa'=>strtoupper(str_replace([' ', '-'], '', $g('veiculo'))), 'motorista'=>$g('motorista', 'nome motorista', 'nome do motorista'), 'jornada'=>$jornada,
                'litros'=>is_numeric($litros) ? (float)$litros : null, 'motivo'=>$g('justificativa', 'motivo')];
        }
        foreach ($meta['anchors'] as $a) if (!is_string($a) || !isset($ids[$a])) throw new Falha('dados', 'O Excel não é o da consulta feita na tela.');
        return $saida;
    }

    private static function numero(string $s): string
    {
        if (preg_match('/^\d{1,3}(\.\d{3})+$/', $s)) $s = str_replace('.', '', $s);
        if (preg_match('/^\d+(\.\d+)?E\+?\d+$/i', $s)) $s = sprintf('%.0f', (float)$s);
        $s = (string)preg_replace('/\.0+$/', '', $s);
        return preg_match('/^\d{1,24}$/', $s) ? $s : '';
    }
    private static function data(string $s): ?string
    {
        if (is_numeric($s) && (float)$s > 1 && (float)$s < 80000) return (new \DateTimeImmutable('1899-12-30', new \DateTimeZone('UTC')))->modify('+'.(int)round((float)$s * 86400).' seconds')->format('Y-m-d H:i:s');
        foreach (['!d/m/Y H:i:s', '!d/m/Y H:i', '!Y-m-d H:i:s', '!Y-m-d\TH:i:s'] as $f) { $d = \DateTimeImmutable::createFromFormat($f, $s); $e = \DateTimeImmutable::getLastErrors(); if ($d && (!$e || !$e['warning_count'])) return $d->format('Y-m-d H:i:s'); }
        return null;
    }

    private static function planilha(string $arquivo): array
    {
        $z = new \ZipArchive();
        if (filesize($arquivo) > self::MAX || $z->open($arquivo) !== true) throw new Falha('dados', 'O arquivo recebido não é um Excel (.xlsx).');
        $antes = libxml_use_internal_errors(true);
        try {
            $total = 0; $folhas = [];
            for ($i = 0; $i < $z->numFiles; $i++) { $s = $z->statIndex($i); $total += $s['size']; if (preg_match('~^xl/worksheets/sheet\d+\.xml$~', $s['name'])) $folhas[] = $s['name']; }
            if ($total > 64 * 1024 * 1024 || $z->numFiles > 2500) throw new Falha('dados', 'O Excel é grande demais.');
            $xml = static function (string $nome) use ($z): ?\DOMDocument {
                $b = $z->getFromName($nome); if ($b === false) return null; $d = new \DOMDocument();
                if (preg_match('/<!DOCTYPE|<!ENTITY/i', $b) || !$d->loadXML($b, LIBXML_NONET | LIBXML_COMPACT)) throw new Falha('dados', 'O Excel está danificado.'); return $d; };
            $juntar = static function (\DOMElement $e): string { $t = ''; foreach ($e->getElementsByTagName('t') as $x) $t .= $x->textContent; return trim($t); };
            $textos = []; if ($d = $xml('xl/sharedStrings.xml')) foreach ($d->getElementsByTagName('si') as $si) $textos[] = $juntar($si);
            foreach ($folhas as $folha) {
                $cab = null; $linhas = []; $vistas = 0;
                foreach ($xml($folha)->getElementsByTagName('row') as $r) {
                    $v = [];
                    foreach ($r->getElementsByTagName('c') as $c) {
                        $col = (string)preg_replace('/\d+$/', '', $c->getAttribute('r')); $bruto = trim($c->getElementsByTagName('v')->item(0)?->textContent ?? '');
                        $v[$col] = match ($c->getAttribute('t')) { 's' => $textos[(int)$bruto] ?? '', 'inlineStr' => $juntar($c), default => $bruto };
                    }
                    if ($cab === null) {
                        if (++$vistas > 30) break;
                        $k = array_map(static fn($s) => Dados::chave(str_replace('°', ' ', $s)), $v);
                        if (count(array_intersect(['n atendimento', 'ponto atendimento', 'tipo visita', 'data inicio'], $k)) === 4) $cab = $k;
                        continue;
                    }
                    if (!array_filter($v, static fn($s) => $s !== '')) continue;
                    $l = []; foreach ($cab as $col=>$nome) if ($nome !== '') $l[$nome] = $v[$col] ?? ''; $linhas[] = $l;
                }
                if ($cab !== null) return $linhas;
            }
            throw new Falha('dados', 'O Excel não tem a tabela de Atendimentos.');
        } finally { $z->close(); libxml_clear_errors(); libxml_use_internal_errors($antes); }
    }
}
