<?php
declare(strict_types=1);
namespace SqApi;

/** Entrega ao ROTAS HOB pela mesma entrada que a extensão do navegador já usa. */
final class RotasHob
{
    public function __construct(private Config $config)
    {
        if (!preg_match('/^[a-f0-9]{64}$/', $config->get('ROTAS_HOB_CHAVE'))) throw new Falha('config', 'Falta preencher ROTAS_HOB_CHAVE com a chave criada no painel.');
        $u = $config->get('ROTAS_HOB_URL', 'https://gssis.com.br/kml/telegram/webhook.php?tlc_auto_sync=1');
        if (!str_starts_with($u, 'https://') && !(getenv('SQ_TESTE_LOCAL') === '1' && str_starts_with($u, 'http://127.0.0.1:'))) throw new Falha('config', 'ROTAS_HOB_URL precisa começar com https://');
    }

    public function enviar(array $atendimentos, array $jornadas, string $de, string $ate, \DateTimeImmutable $leitura): array
    {
        $lido = $leitura->setTimezone(Dados::fuso())->format('Y-m-d H:i:s'); $ate = min($ate, substr($lido, 0, 10));
        $noPeriodo = static fn(array $r): bool => substr($r['inicio'], 0, 10) >= $de && substr($r['inicio'], 0, 10) <= $ate && $r['inicio'] <= $lido;
        $fim = static fn(array $r): string => $r['fim'] && $r['fim'] >= $r['inicio'] && $r['fim'] <= $lido ? $r['fim'] : '';
        $atendimentos = array_values(array_filter($atendimentos, $noPeriodo)); $tiposOk = 0;
        $linhas = []; $motivos = [];
        foreach ($atendimentos as $a) {
            $t = Dados::chave($a['tipo']); if (in_array($t, Dados::PRODUTOR, true)) $tiposOk++;
            $ponto = trim($a['produtor'].' - '.$a['nome'], ' -');
            $linhas[] = [$a['numero'], $ponto, $a['tipo'], $a['inicio'], $fim($a), $a['criacao'] && $a['criacao'] <= $lido ? $a['criacao'] : '', $a['status'], $a['placa'], $a['rota'], $a['jornada'], $a['motorista']];
            if ($a['motivo'] !== '' && preg_match('/^\d{8,15}$/', $a['produtor'])) {
                $pc = $t === 'pre coleta';
                $motivos[] = ['5055', $a['rota'], $a['inicio'], $a['numero'], $a['produtor'], $pc ? 'PC' : 'NC', $pc ? $a['motivo'] : '', $pc ? '' : $a['motivo'], $a['longitude'], $a['latitude']];
            }
        }
        // Uma leitura vazia ou com tipos desconhecidos apagaria o quadro do dia: melhor não enviar.
        if (!$linhas) throw new Falha('dados', 'Nenhum atendimento do centro no período. Nada foi enviado.');
        if (!$tiposOk) throw new Falha('dados', 'Os tipos de visita vieram com códigos desconhecidos. Preencha TIPOS_VISITA. Nada foi enviado.');
        $r = ['atendimentos'=>$this->mandar('movement', 'atendimentos', $de, $ate, $leitura, $linhas,
            ['N Atendimento','Ponto Atendimento','Tipo Visita','Data Início','Data Fim','Data Criação','Status','Veículo','Rota','N Dia de Trabalho','Motorista'])];
        $linhas = []; $ignoradas = 0;
        foreach (array_filter($jornadas, $noPeriodo) as $j) {
            if ($j['rota'] === '' || !preg_match('/valida|finaliz|encerrad|enviad|cancel|em curso|abert/', Dados::chave($j['status']))) { $ignoradas++; continue; }
            $linhas[] = [$j['numero'], $j['rota'], $j['inicio'], $fim($j), $j['status'], $j['placa'], $j['perfil']];
        }
        if ($linhas) $r['jornadas'] = $this->mandar('workdays', null, $de, $ate, $leitura, $linhas, ['N Dia Trabalho','Ciclo de Visita','Data Inicial','Data Final','Status','Veículo','Perfil de Atendimento']);
        $r['jornadas_ignoradas'] = $ignoradas;
        if ($motivos) $r['motivos'] = $this->mandar('occurrences', 'ocorrencias', $de, $ate, $leitura, $motivos, ['Centro','Rota','Data Coleta','N Atendimento','Cod Produtor','Tipo','Justificativa PC','Justificativa NC','X Executado','Y Executado']);
        return $r;
    }

    /** Repassa o mesmo Excel que veio do SmartQuestion, sem alterar. */
    public function repassar(array $meta, ?string $arquivo): array
    {
        $json = json_encode($arquivo ? $meta : ['empty'=>true, 'meta'=>$meta], JSON_THROW_ON_ERROR);
        $c = curl_init($this->config->get('ROTAS_HOB_URL', 'https://gssis.com.br/kml/telegram/webhook.php?tlc_auto_sync=1'));
        $h = ['X-TLC-Sync-Key: '.$this->config->get('ROTAS_HOB_CHAVE'), 'Expect:']; if (!$arquivo) $h[] = 'Content-Type: application/json';
        curl_setopt_array($c, [CURLOPT_POST=>true, CURLOPT_RETURNTRANSFER=>true, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_CONNECTTIMEOUT=>10, CURLOPT_TIMEOUT=>20, CURLOPT_HTTPHEADER=>$h,
            CURLOPT_POSTFIELDS=>$arquivo ? ['meta'=>$json, 'export'=>new \CURLFile($arquivo, 'application/octet-stream', 'movement.xlsx')] : $json]);
        $b = curl_exec($c); $http = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); curl_close($c); $j = is_string($b) ? json_decode($b, true) : null;
        if ($http === 200 && is_array($j) && ($j['ok'] ?? null) === true) return array_intersect_key($j, array_flip(['accepted', 'changed', 'ignored', 'rows', 'stale']));
        $motivo = is_string($j['error'] ?? null) ? $j['error'] : 'sem detalhe (código '.$http.')';
        // 5xx ou falta de resposta: a extensão tenta de novo; os outros precisam de correção.
        throw new Falha($http === 0 || $http >= 500 ? 'rede' : 'envio', 'O ROTAS HOB não aceitou: '.$motivo);
    }

    private function mandar(string $tipo, ?string $entrada, string $de, string $ate, \DateTimeImmutable $leitura, array $linhas, array $cabecalho): array
    {
        $tmp = tempnam($this->config->dir, 'hob-');
        if ($tmp === false) throw new Falha('config', 'Sem permissão para gravar na pasta privada.');
        try {
            self::planilha($tmp, $cabecalho, $linhas);
            $meta = ['schema'=>$tipo === 'occurrences' ? 'tlc-smartquestion-occurrences/1' : 'tlc-smartquestion-export/1', 'kind'=>$tipo, 'center'=>'5055', 'complete'=>true, 'from'=>$de, 'to'=>$ate,
                'expectedRows'=>count($linhas), 'anchors'=>array_slice(array_map(strval(...), array_column($linhas, 0)), 0, 5), 'observedAt'=>$leitura->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.u\Z')];
            $url = $this->config->get('ROTAS_HOB_URL', 'https://gssis.com.br/kml/telegram/webhook.php?tlc_auto_sync=1').($entrada ? '&tlc_feed='.$entrada : '');
            $c = curl_init($url);
            curl_setopt_array($c, [CURLOPT_POST=>true, CURLOPT_RETURNTRANSFER=>true, CURLOPT_FOLLOWLOCATION=>false, CURLOPT_CONNECTTIMEOUT=>15, CURLOPT_TIMEOUT=>120,
                CURLOPT_HTTPHEADER=>['X-TLC-Sync-Key: '.$this->config->get('ROTAS_HOB_CHAVE'), 'Expect:'],
                CURLOPT_POSTFIELDS=>['meta'=>json_encode($meta, JSON_THROW_ON_ERROR), 'export'=>new \CURLFile($tmp, 'application/octet-stream', $tipo === 'occurrences' ? 'ocorrencias.xlsm' : 'smartquestion.xlsx')]]);
            $resposta = curl_exec($c); $http = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); curl_close($c);
            $j = is_string($resposta) ? json_decode($resposta, true) : null;
            if ($http !== 200 || !is_array($j) || ($j['ok'] ?? null) !== true) throw new Falha('envio', 'O ROTAS HOB não aceitou '.$tipo.' (código '.$http.'): '.(is_string($j['error'] ?? null) ? $j['error'] : 'sem detalhe'));
            return array_intersect_key($j, array_flip(['accepted','changed','ignored','rows','count','stale']));
        } finally { @unlink($tmp); }
    }

    private static function planilha(string $arquivo, array $cabecalho, array $linhas): void
    {
        $x = static fn(string $s): string => htmlspecialchars((string)preg_replace('/[^\x{9}\x{20}-\x{D7FF}\x{E000}-\x{FFFD}]/u', '', $s), ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $coluna = range('A', 'Z'); $xml = '';
        foreach ([$cabecalho, ...$linhas] as $n=>$linha) {
            $xml .= '<row r="'.($n + 1).'">';
            foreach (array_values($linha) as $i=>$v) if ((string)$v !== '') $xml .= '<c r="'.$coluna[$i].($n + 1).'" t="inlineStr"><is><t xml:space="preserve">'.$x((string)$v).'</t></is></c>';
            $xml .= '</row>';
        }
        $h = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'; $r = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'; $m = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
        $z = new \ZipArchive();
        if ($z->open($arquivo, \ZipArchive::CREATE | \ZipArchive::OVERWRITE) !== true) throw new Falha('config', 'Não consegui montar o arquivo de envio.');
        $z->addFromString('[Content_Types].xml', $h.'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
        $z->addFromString('_rels/.rels', $h.'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'.$r.'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
        $z->addFromString('xl/workbook.xml', $h.'<workbook xmlns="'.$m.'" xmlns:r="'.$r.'"><sheets><sheet name="Dados" sheetId="1" r:id="rId1"/></sheets></workbook>');
        $z->addFromString('xl/_rels/workbook.xml.rels', $h.'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'.$r.'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
        $z->addFromString('xl/worksheets/sheet1.xml', $h.'<worksheet xmlns="'.$m.'"><sheetData>'.$xml.'</sheetData></worksheet>');
        if (!$z->close()) throw new Falha('config', 'Não consegui montar o arquivo de envio.');
    }
}
