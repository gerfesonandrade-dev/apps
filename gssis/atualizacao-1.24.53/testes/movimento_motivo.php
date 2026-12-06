<?php
declare(strict_types=1);
// Testa a 1.24.53: motivo (PC/NC), litros e motorista vindos do movimento.xlsx. Dados fictícios.
$src = $argv[1] ?? dirname(__DIR__) . '/telegram';
require $src . '/src/bootstrap.php';

use Gssis\{MovementStore, TripMovement, VehicleDrivers};

function check(bool $ok, string $label): void
{
    if (!$ok) { fwrite(STDERR, "FALHOU: $label\n"); exit(1); }
    echo "OK: $label\n";
}
function xlsx(array $header, array $rows): string
{
    $path = tempnam(sys_get_temp_dir(), 'mov') . '.xlsx';
    $cell = fn(string $c, string $v) => '<c r="' . $c . '" t="inlineStr"><is><t>' . htmlspecialchars($v, ENT_XML1) . '</t></is></c>';
    $sheet = '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>';
    foreach (array_merge([$header], $rows) as $r => $row) {
        $sheet .= '<row r="' . ($r + 1) . '">';
        foreach (array_values($row) as $i => $v) $sheet .= $cell(chr(65 + $i) . ($r + 1), (string)$v);
        $sheet .= '</row>';
    }
    $sheet .= '</sheetData></worksheet>';
    $z = new ZipArchive(); $z->open($path, ZipArchive::CREATE);
    $z->addFromString('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="a" sheetId="1" r:id="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/></sheets></workbook>');
    $z->addFromString('xl/worksheets/sheet1.xml', $sheet);
    $z->close();
    return $path;
}

$header = ['N Atendimento', 'Ponto Atendimento', 'Tipo Visita', 'Data Inicio', 'Data Fim', 'Data Criacao', 'Veiculo', 'Motorista', 'Rota', 'Motivo', 'Quantidade', 'Status'];
$rows = [
    ['1001', '9900000001 - PRODUTOR FICTICIO A', 'Coleta', '06/12/2026 10:00:00', '06/12/2026 10:05:00', '06/12/2026 10:06:00', 'AAA1A11', 'JOAO FICTICIO', '55001 D', '', '1.234,5', 'Concluido'],
    ['1002', '9900000002 - PRODUTOR FICTICIO B', 'Pré Coleta', '06/12/2026 10:10:00', '06/12/2026 10:12:00', '06/12/2026 10:13:00', 'AAA1A11', '', '55001 D', 'Tanque com alizarol positivo', '', 'Concluido'],
    ['1003', '9900000003 - PRODUTOR FICTICIO C', 'Não Coleta', '06/12/2026 10:20:00', '06/12/2026 10:22:00', '06/12/2026 10:23:00', 'AAA1A11', '', '55001 D', 'Acesso bloqueado', '', 'Concluido'],
    ['1004', '9900000004 - PRODUTOR FICTICIO D', 'Coleta', '06/12/2026 10:30:00', '06/12/2026 10:35:00', '06/12/2026 10:36:00', 'AAA1A11', '', '55001 D', 'texto que NAO deve virar motivo de coleta', '800', 'Concluido'],
    ['1005', '9900000005 - PRODUTOR FICTICIO E', 'Coleta', '06/12/2026 10:40:00', '06/12/2026 10:45:00', '06/12/2026 10:46:00', 'AAA1A11', '', '55001 D', '', 'abc', 'Concluido'],
    ['1000', 'LAT-NSG - LBV NOSSA SENHORA', 'Saida', '06/12/2026 09:00:00', '', '06/12/2026 09:01:00', 'AAA1A11', 'JOAO FICTICIO', '55001 D', '', '', 'Concluido'],
];
$p = MovementStore::parse(xlsx($header, $rows));
$r = $p['records'];
check(($r['1001']['liters'] ?? null) === 1234.5, 'litros "1.234,5" viram 1234.5');
check(!isset($r['1001']['reason']), 'coleta não recebe motivo');
check(($r['1002']['reason'] ?? '') === 'Tanque com alizarol positivo', 'motivo da pré coleta');
check(($r['1003']['reason'] ?? '') === 'Acesso bloqueado', 'motivo da não coleta');
check(!isset($r['1002']['liters']) && !isset($r['1003']['liters']), 'PC/NC não recebem litros');
check(($r['1004']['liters'] ?? null) === 800.0 && !isset($r['1004']['reason']), 'coleta com coluna Motivo preenchida não vira motivo');
check(!isset($r['1005']['liters']), 'quantidade inválida é ignorada');
check(($r['1001']['driver'] ?? '') === 'JOAO FICTICIO', 'motorista explícito continua guardado');

check(MovementStore::liters('1234.5') === 1234.5, 'liters: número do XLSX com ponto');
check(MovementStore::liters('1.234') === 1234.0, 'liters: "1.234" (milhar pt-BR) vira 1234');
check(MovementStore::liters('12.5') === 12.5, 'liters: "12.5" continua decimal');
check(MovementStore::liters('1.234.567,8') === null, 'liters: acima de 100000 rejeitado');
check(MovementStore::liters('-5') === null, 'liters: negativo rejeitado');
check(MovementStore::liters('') === null, 'liters: vazio é nulo, não zero');

// export sem as colunas novas: nada quebra e nada aparece
$p2 = MovementStore::parse(xlsx(array_slice($header, 0, 8), array_map(fn($x) => array_slice($x, 0, 8), $rows)));
check(!isset($p2['records']['1002']['reason']) && !isset($p2['records']['1001']['liters']), 'sem as colunas, os campos não existem');

// movimento_rotas: motorista da saída/atendimento e da placa cadastrada
$mov = ['records' => $r, 'departure_events' => $p['departure_events'], 'trip_events' => $p['trip_events'], 'source' => ['observed_until' => '2026-12-06 12:00:00']];
$day = TripMovement::day($mov, [], '2026-12-06', strtotime('2026-12-06 12:00:00'), []);
check(count($day['viagens']) >= 1, 'há viagem no dia');
check(array_key_exists('motorista', $day['viagens'][0]), 'viagem tem a chave motorista');
check($day['viagens'][0]['motorista'] === 'JOAO FICTICIO', 'motorista explícito aparece na viagem');
check(VehicleDrivers::resolve('AAA1A11', '')['name'] === '', 'placa fora do cadastro não inventa motorista');
echo "Todos os testes passaram.\n";
