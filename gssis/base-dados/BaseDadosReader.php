<?php
declare(strict_types=1);

/**
 * Leitor da planilha "Coleta / NaoColeta / PreColeta - Base de Dados" do SmartQuestion (.xlsm ou .xlsx).
 *
 * - Autônomo: só precisa das extensões zip, xmlreader e dom. Não depende do resto do bot.
 * - Nunca executa macro: lê só o XML das planilhas (xl/vbaProject.bin nem é aberto).
 * - Lê em fluxo (XMLReader): a aba tem ~27 MB de XML para 31 dias e não cabe inteira na memória do PHP.
 * - Defesas: tamanho do arquivo, tamanho descompactado, número de linhas, sem DTD/entidades, sem rede.
 *
 * Devolve uma lista de atendimentos com a mesma forma do movimento do bot (id, code, route, type, start,
 * end, reason, liters) mais alguns campos que a Base de Dados traz. Volume = "Volume 1" + "Volume 2": a
 * coluna "Volume" é fórmula e vem zerada no arquivo salvo, por isso nunca é usada.
 */
final class BaseDadosReader
{
    public const MAX_BYTES = 15 * 1024 * 1024;
    public const MAX_SHEET_BYTES = 160 * 1024 * 1024;
    public const MAX_ROWS = 250000;
    public const SHEET = 'base de dados';

    /** Tipo da planilha → tipo do movimento do bot. */
    private const TYPES = ['CL' => 'coleta', 'PC' => 'pre coleta', 'NC' => 'nao coleta'];

    /**
     * @return array{records: list<array<string,mixed>>, rows: int, skipped: int, date_min: string, date_max: string, warnings: list<string>}
     */
    public static function read(string $path): array
    {
        if (!is_file($path) || !is_readable($path)) throw new RuntimeException('Arquivo não encontrado.');
        $size = (int) filesize($path);
        if ($size < 100 || $size > self::MAX_BYTES) throw new RuntimeException('Envie uma planilha de até 15 MB.');
        $zip = new ZipArchive();
        if ($zip->open($path, ZipArchive::RDONLY) !== true) throw new RuntimeException('O arquivo não é uma planilha válida.');
        try {
            if ($zip->locateName('xl/workbook.xml') === false) throw new RuntimeException('O arquivo não é uma planilha do Excel.');
            $sheetPath = self::sheetPath($zip);
            $stat = $zip->statName($sheetPath);
            if ($stat === false) throw new RuntimeException('A aba Base de Dados não foi encontrada.');
            if ($stat['size'] > self::MAX_SHEET_BYTES) throw new RuntimeException('A aba Base de Dados é grande demais.');
            $strings = self::sharedStrings($zip);
            $date1904 = self::date1904($zip);
            return self::readSheet($path, $sheetPath, $strings, $date1904);
        } finally {
            $zip->close();
        }
    }

    /** Caminho da aba "Base de Dados" dentro do ZIP (pelo nome, não pela posição). */
    private static function sheetPath(ZipArchive $zip): string
    {
        $wb = self::xml((string) $zip->getFromName('xl/workbook.xml'));
        $rels = self::xml((string) $zip->getFromName('xl/_rels/workbook.xml.rels'));
        $rid = null;
        foreach ($wb->getElementsByTagName('sheet') as $sheet) {
            if (self::norm($sheet->getAttribute('name')) === self::SHEET) {
                $rid = $sheet->getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
                break;
            }
        }
        if (!$rid) throw new RuntimeException('A planilha não tem a aba "Base de Dados". Gere o relatório Coleta / NaoColeta / PreColeta - Base de Dados.');
        foreach ($rels->getElementsByTagName('Relationship') as $rel) {
            if ($rel->getAttribute('Id') === $rid) {
                $target = $rel->getAttribute('Target');
                $target = ltrim($target, '/');
                return str_starts_with($target, 'xl/') ? $target : 'xl/' . $target;
            }
        }
        throw new RuntimeException('A aba Base de Dados não foi encontrada.');
    }

    private static function xml(string $text): DOMDocument
    {
        if ($text === '' || stripos(substr($text, 0, 4096), '<!DOCTYPE') !== false) throw new RuntimeException('XML inválido na planilha.');
        $dom = new DOMDocument();
        $prev = libxml_use_internal_errors(true);
        $ok = $dom->loadXML($text, LIBXML_NONET | LIBXML_NOBLANKS);
        libxml_clear_errors();
        libxml_use_internal_errors($prev);
        if (!$ok) throw new RuntimeException('XML inválido na planilha.');
        return $dom;
    }

    private static function date1904(ZipArchive $zip): bool
    {
        $wb = self::xml((string) $zip->getFromName('xl/workbook.xml'));
        foreach ($wb->getElementsByTagName('workbookPr') as $pr) return in_array($pr->getAttribute('date1904'), ['1', 'true'], true);
        return false;
    }

    /** @return list<string> */
    private static function sharedStrings(ZipArchive $zip): array
    {
        $stat = $zip->statName('xl/sharedStrings.xml');
        if ($stat === false) return [];
        if ($stat['size'] > 40 * 1024 * 1024) throw new RuntimeException('Tabela de textos da planilha grande demais.');
        $dom = self::xml((string) $zip->getFromName('xl/sharedStrings.xml'));
        $out = [];
        foreach ($dom->getElementsByTagName('si') as $si) {
            $text = '';
            foreach ($si->getElementsByTagName('t') as $t) {
                if ($t->parentNode && $t->parentNode->nodeName === 'rPh') continue; // furigana
                $text .= $t->textContent;
            }
            $out[] = $text;
        }
        return $out;
    }

    /** @param list<string> $strings */
    private static function readSheet(string $zipPath, string $sheetPath, array $strings, bool $date1904): array
    {
        $reader = new XMLReader();
        $prev = libxml_use_internal_errors(true);
        if (!$reader->open('zip://' . $zipPath . '#' . $sheetPath, null, LIBXML_NONET | LIBXML_NOBLANKS)) {
            libxml_use_internal_errors($prev);
            throw new RuntimeException('Não foi possível ler a aba Base de Dados.');
        }
        $cols = null; $records = []; $rows = 0; $skipped = 0; $warnings = [];
        $min = ''; $max = '';
        try {
            while ($reader->read()) {
                if ($reader->nodeType !== XMLReader::ELEMENT || $reader->localName !== 'row') continue;
                if (++$rows > self::MAX_ROWS) throw new RuntimeException('Linhas demais na planilha.');
                $node = $reader->expand();
                if (!$node instanceof DOMElement) continue;
                $cells = self::rowCells($node, $strings);
                if ($cols === null) {
                    $cols = self::headerMap($cells);
                    continue;
                }
                $rec = self::record($cells, $cols, $date1904);
                if ($rec === null) { $skipped++; continue; }
                $records[] = $rec;
                if ($min === '' || $rec['start'] < $min) $min = $rec['start'];
                if ($max === '' || $rec['start'] > $max) $max = $rec['start'];
            }
        } finally {
            $reader->close();
            libxml_clear_errors();
            libxml_use_internal_errors($prev);
        }
        if ($cols === null) throw new RuntimeException('Não achei o cabeçalho da Base de Dados (N° Atendimento, Tipo…).');
        foreach (['liters' => 'Volume 1', 'reason_pc' => 'Justificativa PC', 'reason_nc' => 'Justificativa NC'] as $key => $label) {
            if (!isset($cols[$key])) $warnings[] = "Coluna \"$label\" ausente: esse dado não foi importado.";
        }
        if (!$records) throw new RuntimeException('A Base de Dados não tem nenhum atendimento.');
        return ['records' => $records, 'rows' => $rows, 'skipped' => $skipped, 'date_min' => $min, 'date_max' => $max, 'warnings' => $warnings];
    }

    /** @param list<string> $strings  @return array<int,string> índice da coluna → texto bruto */
    private static function rowCells(DOMElement $row, array $strings): array
    {
        $out = [];
        foreach ($row->childNodes as $c) {
            if (!$c instanceof DOMElement || $c->localName !== 'c') continue;
            $ref = $c->getAttribute('r');
            if (!preg_match('/^([A-Z]{1,3})\d+$/', $ref, $m)) continue;
            $idx = 0;
            foreach (str_split($m[1]) as $ch) $idx = $idx * 26 + (ord($ch) - 64);
            $type = $c->getAttribute('t');
            $value = null;
            foreach ($c->childNodes as $child) {
                if (!$child instanceof DOMElement) continue;
                if ($child->localName === 'v') $value = $child->textContent;
                elseif ($child->localName === 'is') $value = $child->textContent;
            }
            if ($value === null) continue;
            if ($type === 's') $value = $strings[(int) $value] ?? '';
            elseif ($type === 'e') continue;
            $out[$idx - 1] = $value;
        }
        return $out;
    }

    /** Remove acentos, caixa e pontuação: "N° Atendimento" → "n atendimento". */
    public static function norm(string $s): string
    {
        $s = strtr($s, [
            'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i', 'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o',
            'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u', 'ç' => 'c', 'ñ' => 'n',
            'Á' => 'a', 'À' => 'a', 'Â' => 'a', 'Ã' => 'a', 'É' => 'e', 'Ê' => 'e', 'Í' => 'i', 'Ó' => 'o', 'Ô' => 'o', 'Õ' => 'o', 'Ú' => 'u', 'Ç' => 'c',
        ]);
        return trim((string) preg_replace('/[^a-z0-9]+/', ' ', strtolower($s)));
    }

    /** @param array<int,string> $cells  @return array<string,int>|null */
    private static function headerMap(array $cells): ?array
    {
        $by = [];
        foreach ($cells as $i => $text) {
            $k = self::norm((string) $text);
            if ($k !== '' && !isset($by[$k])) $by[$k] = $i; // repetidos (há duas colunas "1"): vale a primeira
        }
        if (!isset($by['n atendimento'], $by['tipo'], $by['cod produtor'])) return null;
        $map = [
            'id' => 'n atendimento', 'type' => 'tipo', 'code' => 'cod produtor', 'name' => 'produtor', 'route' => 'rota',
            'start' => 'data coleta', 'end' => 'data fim', 'trip' => 'viagem', 'carrier_code' => 'cod transp', 'carrier' => 'transportador',
            'center' => 'centro', 'liters' => 'volume 1', 'liters2' => 'volume 2', 'temperature' => 'temperatura', 'compartment' => 'compartimento',
            'reason_pc' => 'justificativa pc', 'reason_nc' => 'justificativa nc', 'alarm' => 'alarme',
            'x_exec' => 'x executado', 'y_exec' => 'y executado', 'x_reg' => 'x cadastro', 'y_reg' => 'y cadastro', 'region' => 'regiao',
        ];
        $out = [];
        foreach ($map as $key => $label) if (isset($by[$label])) $out[$key] = $by[$label];
        return $out;
    }

    private static function num(?string $v): ?float
    {
        if ($v === null) return null;
        $v = trim($v);
        if ($v === '') return null;
        if (str_contains($v, ',')) $v = str_replace(['.', ','], ['', '.'], $v); // 1.234,5 (texto pt-BR)
        return is_numeric($v) ? (float) $v : null;
    }

    private static function text(?string $v, int $max = 200): string
    {
        return $v === null ? '' : mb_substr(trim((string) preg_replace('/\s+/u', ' ', strip_tags($v))), 0, $max);
    }

    private static function digits(?string $v): string
    {
        $v = trim((string) $v);
        if ($v === '') return '';
        if (is_numeric($v) && str_contains($v, '.') && (float) $v == floor((float) $v)) $v = (string) (int) (float) $v; // 3571001545.0
        if (is_numeric($v) && stripos($v, 'e') !== false) $v = sprintf('%.0f', (float) $v);
        return preg_replace('/\D+/', '', $v) ?? '';
    }

    private static function date(?string $v, bool $date1904): string
    {
        $v = trim((string) $v);
        if ($v === '') return '';
        if (is_numeric($v)) {
            $serial = (float) $v + ($date1904 ? 1462 : 0);
            if ($serial < 20000 || $serial > 80000) return '';
            return gmdate('Y-m-d H:i:s', (int) round(($serial - 25569) * 86400));
        }
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})/', $v, $m)) return "$m[1]-$m[2]-$m[3] $m[4]:$m[5]:$m[6]";
        if (preg_match('#^(\d{2})/(\d{2})/(\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?#', $v, $m)) return sprintf('%s-%s-%s %02d:%02d:%02d', $m[3], $m[2], $m[1], (int) ($m[4] ?? 0), (int) ($m[5] ?? 0), (int) ($m[6] ?? 0));
        return '';
    }

    /**
     * @param array<int,string> $cells  @param array<string,int> $c
     * @return array<string,mixed>|null  null = linha sem atendimento reconhecível
     */
    private static function record(array $cells, array $c, bool $date1904): ?array
    {
        $get = static fn (string $k): ?string => isset($c[$k]) ? ($cells[$c[$k]] ?? null) : null;
        $kind = strtoupper(trim((string) $get('type')));
        if (!isset(self::TYPES[$kind])) return null;
        $id = self::digits($get('id'));
        $code = self::digits($get('code'));
        $start = self::date($get('start'), $date1904);
        if ($id === '' || $code === '' || $start === '') return null;
        // lançamento manual: número curto que se repete entre dias; a chave passa a ser AAAAMMDD + número com 6 dígitos
        if (strlen($id) < 6) $id = str_replace('-', '', substr($start, 0, 10)) . str_pad($id, 6, '0', STR_PAD_LEFT);
        $type = self::TYPES[$kind];
        $rec = [
            'id' => $id, 'code' => $code, 'type' => $type, 'start' => $start,
            'end' => self::date($get('end'), $date1904) ?: $start,
            'route' => self::text($get('route'), 40),
            'center' => self::text($get('center'), 10),
        ];
        // litros só de coleta: soma dos compartimentos; vazio ou negativo não vira zero
        if ($type === 'coleta') {
            $l1 = self::num($get('liters')); $l2 = self::num($get('liters2'));
            if ($l1 !== null || $l2 !== null) {
                $total = ($l1 ?? 0) + ($l2 ?? 0);
                if ($total >= 0 && $total <= 100000) $rec['liters'] = $total;
            }
            $t = self::num($get('temperature'));
            if ($t !== null && $t > -30 && $t < 80) $rec['temperature'] = $t;
            $comp = self::text($get('compartment'), 20);
            if ($comp !== '') $rec['compartment'] = $comp;
        } else {
            $reason = self::text($get($kind === 'PC' ? 'reason_pc' : 'reason_nc'), 200);
            if ($reason !== '') $rec['reason'] = $reason;
        }
        foreach (['trip' => 'trip', 'carrier_code' => 'carrier_code'] as $k => $out) {
            $d = self::digits($get($k));
            if ($d !== '') $rec[$out] = $d;
        }
        $alarm = self::text($get('alarm'), 200);
        if ($alarm !== '') $rec['alarm'] = $alarm;
        foreach (['x_exec', 'y_exec', 'x_reg', 'y_reg'] as $k) {
            $n = self::num($get($k));
            if ($n !== null && $n != 0.0) $rec[$k] = $n;
        }
        return $rec;
    }
}
