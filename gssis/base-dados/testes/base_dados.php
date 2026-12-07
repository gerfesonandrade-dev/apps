<?php
// php testes/base_dados.php   (a partir de gssis/base-dados). Dados fictícios.
declare(strict_types=1);
require __DIR__ . '/../BaseDadosReader.php';

$fail = 0; $n = 0;
function check(string $name, bool $ok, string $detail = ''): void { global $fail, $n; $n++; if (!$ok) { $fail++; echo "FALHOU: $name $detail\n"; } else echo "ok: $name\n"; }
function throws(callable $f, string $re): bool { try { $f(); } catch (Throwable $e) { return (bool) preg_match($re, $e->getMessage()); } return false; }

const HEAD = ['Centro', 'Rota', 'Data Fim', 'Viagem', 'Cod Transp', 'Transportador', 'Data Coleta', 'N° Atendimento', 'Cod Produtor', 'Produtor', 'Tipo', 'Justificativa PC', 'Justificativa NC', 'Volume 1', 'Volume 2', 'Volume', 'Compartimento', 'Temperatura', 'ALARME', '1', '1'];

function col(int $i): string { $s = ''; for ($i++; $i > 0; $i = intdiv($i - 1, 26)) $s = chr(65 + ($i - 1) % 26) . $s; return $s; }

/** Monta um .xlsm mínimo: abas "Leia-me" e "Base de Dados"; $rows = lista de linhas (valores string|int|float|null; "=ser:46000.5" vira número de data). */
function make(array $rows, array $opts = []): string {
    $path = tempnam(sys_get_temp_dir(), 'bd') . '.xlsm';
    $z = new ZipArchive(); $z->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE);
    $strings = []; $sidx = static function (string $s) use (&$strings): int { $i = array_search($s, $strings, true); if ($i === false) { $strings[] = $s; $i = count($strings) - 1; } return $i; };
    $xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    foreach ($rows as $ri => $row) {
        $xml .= '<row r="' . ($ri + 1) . '">';
        foreach ($row as $ci => $v) {
            if ($v === null) continue;
            $ref = col($ci) . ($ri + 1);
            if (is_string($v) && str_starts_with($v, '=inline:')) $xml .= "<c r=\"$ref\" t=\"inlineStr\"><is><t>" . htmlspecialchars(substr($v, 8)) . '</t></is></c>';
            elseif (is_string($v)) $xml .= "<c r=\"$ref\" t=\"s\"><v>" . $sidx($v) . '</v></c>';
            else $xml .= "<c r=\"$ref\"><v>$v</v></c>";
        }
        $xml .= '</row>';
    }
    $xml .= '</sheetData></worksheet>';
    $ss = '<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' . implode('', array_map(static fn ($s) => '<si><t>' . htmlspecialchars($s) . '</t></si>', $strings)) . '</sst>';
    $sheetName = $opts['sheet'] ?? 'Base de Dados';
    $z->addFromString('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
    $z->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr/><sheets><sheet name="Leia-me" sheetId="1" r:id="rId1"/><sheet name="' . $sheetName . '" sheetId="2" r:id="rId2"/></sheets></workbook>');
    $z->addFromString('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>');
    $z->addFromString('xl/worksheets/sheet1.xml', '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>N° Atendimento Tipo</t></is></c></row></sheetData></worksheet>');
    $z->addFromString('xl/worksheets/sheet2.xml', $opts['sheetXml'] ?? $xml);
    $z->addFromString('xl/sharedStrings.xml', $ss);
    $z->addFromString('xl/vbaProject.bin', str_repeat("\0", 200)); // macro: nunca é lida
    $z->close();
    return $path;
}
$hdr = HEAD;
function line(array $f): array { // $f por nome de coluna
    $row = array_fill(0, count(HEAD), null);
    foreach ($f as $name => $v) { $i = array_search($name, HEAD, true); if ($i !== false) $row[$i] = $v; }
    return $row;
}
$rows = [
    [null, null, null, 'Coleta de Amostras'],        // linhas de título antes do cabeçalho
    HEAD,
    line(['Centro' => '5055', 'Rota' => '55001 D', 'Data Coleta' => 46000.5, 'Data Fim' => 46000.52, 'N° Atendimento' => 3571001545, 'Cod Produtor' => 9000010001, 'Produtor' => 'PRODUTOR FICTICIO UM', 'Tipo' => 'CL', 'Volume 1' => 294, 'Volume 2' => 100.5, 'Volume' => 0, 'Compartimento' => 'B1 / B2', 'Temperatura' => 3.5, 'ALARME' => 'ATRASADO_PLANEJAMENTO_FIXO', 'Viagem' => 357100071, 'Cod Transp' => 10027508]),
    line(['Centro' => '5055', 'Rota' => '55001 D', 'Data Coleta' => '2026-12-05 08:10:00', 'N° Atendimento' => '3571001546', 'Cod Produtor' => '9000010002', 'Tipo' => 'PC', 'Justificativa PC' => 'Caminhão cheio', 'Volume 1' => 50]),
    line(['Centro' => '5055', 'Data Coleta' => '05/12/2026 09:11:12', 'N° Atendimento' => '=inline:3571001547', 'Cod Produtor' => 9000010003, 'Tipo' => 'NC', 'Justificativa NC' => 'Leite quente  <b>x</b>', 'Justificativa PC' => 'não deve ser usada']),
    line(['Centro' => '5055', 'Data Coleta' => 46001.1, 'N° Atendimento' => 3571001548, 'Cod Produtor' => 1992, 'Tipo' => 'CL', 'Volume 1' => -5]),   // código curto (agregada); litros negativos
    line(['Centro' => '5055', 'Data Coleta' => 46001.2, 'N° Atendimento' => 3571001549, 'Cod Produtor' => 9000010004, 'Tipo' => 'XX']),   // tipo desconhecido
    line(['Centro' => '5055', 'Data Coleta' => 46001.3, 'N° Atendimento' => null, 'Cod Produtor' => 9000010005, 'Tipo' => 'CL']),        // sem número de atendimento
    line(['Centro' => '5055', 'Data Coleta' => 46001.4, 'N° Atendimento' => 3571001550, 'Cod Produtor' => 9000010006, 'Tipo' => 'CL']),  // sem litros: nunca vira zero
];
$file = make($rows);
$r = BaseDadosReader::read($file);
$by = []; foreach ($r['records'] as $x) $by[$x['id']] = $x;

check('lê só atendimentos válidos (3 + agregada + sem litros = 5; 2 linhas ignoradas)', count($r['records']) === 5 && $r['skipped'] === 2, json_encode([count($r['records']), $r['skipped']]));
$a = $by['3571001545'] ?? [];
check('coleta: litros = Volume 1 + Volume 2 (a coluna Volume zerada é ignorada)', ($a['liters'] ?? null) === 394.5);
check('coleta: tipo, produtor, rota, temperatura, compartimento, viagem', ($a['type'] ?? '') === 'coleta' && $a['code'] === '9000010001' && $a['route'] === '55001 D' && $a['temperature'] === 3.5 && $a['compartment'] === 'B1 / B2' && $a['trip'] === '357100071' && $a['carrier_code'] === '10027508');
check('data serial do Excel vira data e hora (46000,5 = 09/12/2025 12:00)', ($a['start'] ?? '') === '2025-12-09 12:00:00', $a['start'] ?? '');
check('datas em texto ISO e pt-BR', ($by['3571001546']['start'] ?? '') === '2026-12-05 08:10:00' && ($by['3571001547']['start'] ?? '') === '2026-12-05 09:11:12');
check('PC: motivo de Justificativa PC, sem litros', ($by['3571001546']['reason'] ?? '') === 'Caminhão cheio' && !isset($by['3571001546']['liters']));
check('NC: motivo de Justificativa NC (não a de PC) e sem HTML; id em texto inline', ($by['3571001547']['reason'] ?? '') === 'Leite quente x' && ($by['3571001547']['type'] ?? '') === 'nao coleta', json_encode($by['3571001547'] ?? null));
check('código curto de coleta agregada é mantido', ($by['3571001548']['code'] ?? '') === '1992');
check('litros negativos não viram valor', !isset($by['3571001548']['liters']));
check('coleta sem litros fica sem o campo (nunca zero)', isset($by['3571001550']) && !array_key_exists('liters', $by['3571001550']));
check('período = menor e maior data lidas', $r['date_min'] === '2025-12-09 12:00:00' && $r['date_max'] === '2026-12-05 09:11:12', $r['date_min'] . ' .. ' . $r['date_max']);
check('aba achada pelo nome, mesmo sendo a segunda', true);

// entradas ruins
$bad = tempnam(sys_get_temp_dir(), 'bd'); file_put_contents($bad, str_repeat('x', 500));
check('arquivo que não é ZIP', throws(fn () => BaseDadosReader::read($bad), '/não é uma planilha/'));
check('arquivo ausente', throws(fn () => BaseDadosReader::read('/nao/existe.xlsm'), '/não encontrado/'));
check('sem a aba Base de Dados', throws(fn () => BaseDadosReader::read(make($rows, ['sheet' => 'Outra'])), '/não tem a aba/'));
check('sem cabeçalho reconhecível', throws(fn () => BaseDadosReader::read(make([['a', 'b'], ['1', '2']])), '/cabeçalho/'));
check('sem nenhum atendimento', throws(fn () => BaseDadosReader::read(make([HEAD])), '/nenhum atendimento/'));
$xxe = '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>&a;</t></is></c></row></sheetData></worksheet>';
$xr = null; try { $xr = BaseDadosReader::read(make($rows, ['sheetXml' => $xxe])); } catch (Throwable $e) { $xr = $e; }
check('entidade externa (XXE) não é lida', $xr instanceof Throwable && !str_contains(json_encode($xr instanceof Throwable ? $xr->getMessage() : $xr), 'root:'));
$noVol = array_map(static fn ($row) => $row, $rows); $h = HEAD; $h = array_values(array_filter($h, static fn ($x) => $x !== 'Volume 1'));
// cabeçalho sem Volume 1 e sem Justificativa NC: avisos
$short = [[...array_slice(HEAD, 0, 11)], line(['Data Coleta' => 46000.5, 'N° Atendimento' => 1234567890, 'Cod Produtor' => 9000010001, 'Tipo' => 'CL'])];
$short[1] = array_slice($short[1], 0, 11);
$w = BaseDadosReader::read(make($short));
check('aviso quando faltam as colunas de litros e motivo', count($w['warnings']) === 3, json_encode($w['warnings']));
check('norm()', BaseDadosReader::norm('N° Atendimento') === 'n atendimento' && BaseDadosReader::norm('Justificativa  NC') === 'justificativa nc' && BaseDadosReader::norm('REGIÃO') === 'regiao');

echo "\n$n verificações, $fail falhas\n";
exit($fail ? 1 : 0);
