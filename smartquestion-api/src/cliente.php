<?php
declare(strict_types=1);
namespace SqApi;

/** Cliente SOAP somente leitura. Não usa a extensão SOAP do PHP; só cURL e XML. */
final class Cliente
{
    private const NS = 'http://v18.webservice.server.smartquestion.logann.com.br/';
    /** Lista fechada: nenhum método que cria ou altera dados pode ser chamado daqui. */
    private const METODOS = ['getQuantidadeAtendimentos', 'getAtendimentosPeriodo', 'getExecucaoDiaTrabalhoPeriodo'];
    private const MAX_BYTES = 400 * 1024 * 1024;
    private string $url;

    public function __construct(private Config $config)
    {
        $this->url = $config->get('SMARTQUESTION_URL', 'https://piracanjuba.smartquestion.com.br/ws/WsSmartQuestionV18NoMtom');
        $u = parse_url($this->url);
        $local = getenv('SQ_TESTE_LOCAL') === '1' && ($u['host'] ?? '') === '127.0.0.1';
        if (!$local && (($u['scheme'] ?? '') !== 'https' || !preg_match('/(^|\.)smartquestion\.com\.br$/D', $u['host'] ?? '')))
            throw new Falha('config', 'SMARTQUESTION_URL precisa ser um endereço https do smartquestion.com.br.');
        if ($config->get('SMARTQUESTION_LOGIN') === '') throw new Falha('config', 'Falta preencher SMARTQUESTION_LOGIN.');
        if ($config->get('SMARTQUESTION_SENHA') === '') throw new Falha('config', 'Falta preencher SMARTQUESTION_SENHA.');
    }

    public static function data(\DateTimeImmutable $d): string { return $d->format('Y-m-d\TH:i:sP'); }

    public function quantidade(\DateTimeImmutable $de, \DateTimeImmutable $ate): int
    {
        $n = null;
        foreach ($this->chamar('getQuantidadeAtendimentos', ['dataInicial'=>self::data($de), 'dataFinal'=>self::data($ate), 'utilizarDataCriacaoServidor'=>'false']) as $item) $n = $item;
        if (!is_string($n) || !preg_match('/^\d+$/', $n)) throw new Falha('servico', 'O SmartQuestion respondeu em um formato inesperado.');
        return (int)$n;
    }
    public function atendimentos(\DateTimeImmutable $de, \DateTimeImmutable $ate): \Generator
    { return $this->chamar('getAtendimentosPeriodo', ['dataInicial'=>self::data($de), 'dataFinal'=>self::data($ate)]); }
    public function jornadas(\DateTimeImmutable $de, \DateTimeImmutable $ate): \Generator
    { return $this->chamar('getExecucaoDiaTrabalhoPeriodo', ['dataInicio'=>self::data($de), 'dataFim'=>self::data($ate), 'carregarAtendimentos'=>'false']); }

    private function chamar(string $metodo, array $parametros): \Generator
    {
        if (!in_array($metodo, self::METODOS, true)) throw new \LogicException('Método não permitido.');
        $x = static fn(string $s): string => htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
        $corpo = '<login>'.$x($this->config->get('SMARTQUESTION_LOGIN')).'</login><senha>'.$x($this->config->get('SMARTQUESTION_SENHA')).'</senha>';
        foreach ($parametros as $k=>$v) $corpo .= "<$k>".$x($v)."</$k>";
        $pedido = '<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><v:'.$metodo.' xmlns:v="'.self::NS.'">'.$corpo.'</v:'.$metodo.'></s:Body></s:Envelope>';
        $tmp = tempnam($this->config->dir, 'sq-');
        if ($tmp === false) throw new Falha('config', 'Sem permissão para gravar na pasta privada.');
        try {
            $f = fopen($tmp, 'wb'); $c = curl_init($this->url);
            curl_setopt_array($c, [CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>$pedido, CURLOPT_FILE=>$f, CURLOPT_FOLLOWLOCATION=>false,
                CURLOPT_CONNECTTIMEOUT=>15, CURLOPT_TIMEOUT=>300, CURLOPT_ENCODING=>'', CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
                CURLOPT_HTTPHEADER=>['Content-Type: text/xml; charset=utf-8', 'SOAPAction: ""', 'Expect:'],
                CURLOPT_NOPROGRESS=>false, CURLOPT_XFERINFOFUNCTION=>static fn($h, $t, $baixado)=>$baixado > self::MAX_BYTES ? 1 : 0]);
            $ok = curl_exec($c); $http = (int)curl_getinfo($c, CURLINFO_RESPONSE_CODE); $erro = curl_errno($c); curl_close($c); fclose($f); unset($pedido, $corpo);
            if ($ok === false) throw new Falha('rede', match ($erro) {
                28 => 'O SmartQuestion demorou demais para responder.', 42 => 'A resposta do SmartQuestion passou do tamanho máximo.',
                default => 'Este servidor não conseguiu se conectar ao SmartQuestion (erro '.$erro.').' });
            $inicio = (string)file_get_contents($tmp, false, null, 0, 65536);
            if (!preg_match('/<(?:[\w.-]+:)?Envelope\b/', $inicio)) {
                if (in_array($http, [401, 403], true)) throw new Falha('bloqueado', 'O SmartQuestion recusou este servidor antes mesmo de olhar o login (código '.$http.'). É preciso usar um servidor no Brasil ou pedir à TI a liberação do endereço dele.');
                throw new Falha('servico', 'O SmartQuestion respondeu com o código '.$http.' e sem dados.');
            }
            if (stripos($inicio, '<!DOCTYPE') !== false) throw new Falha('servico', 'Resposta recusada por segurança.');
            yield from $this->ler($tmp);
        } finally { @unlink($tmp); }
    }

    /** Lê um item por vez, para não carregar o dia inteiro na memória. */
    private function ler(string $arquivo): \Generator
    {
        $anterior = libxml_use_internal_errors(true); $r = new \XMLReader(); $fim = false;
        try {
            if (!$r->open($arquivo, null, LIBXML_NONET | LIBXML_PARSEHUGE | LIBXML_COMPACT)) throw new Falha('servico', 'Resposta ilegível.');
            $segue = $r->read();
            while ($segue) {
                if ($r->nodeType === \XMLReader::END_ELEMENT && $r->localName === 'Envelope') $fim = true;
                if ($r->nodeType === \XMLReader::ELEMENT && $r->localName === 'Fault') throw $this->recusa((string)$r->readInnerXml());
                if ($r->nodeType === \XMLReader::ELEMENT && $r->localName === 'return') {
                    $no = @$r->expand();
                    if ($no === false) throw new Falha('servico', 'A resposta do SmartQuestion veio incompleta.');
                    yield self::valor($no); $segue = $r->next(); continue;
                }
                $segue = $r->read();
            }
            // Resposta cortada não pode virar "consulta completa".
            if (!$fim) throw new Falha('servico', 'A resposta do SmartQuestion veio incompleta.');
        } finally { $r->close(); libxml_clear_errors(); libxml_use_internal_errors($anterior); }
    }

    private const LISTAS = ['customField', 'perfilAtendimento', 'unidadeAtendimento', 'usuario'];
    private static function valor(\DOMNode $no): mixed
    {
        $filhos = [];
        foreach ($no->childNodes as $f) {
            if ($f->nodeType !== XML_ELEMENT_NODE) continue;
            // Fotos, áudios e assinaturas não são usados nem guardados.
            if (preg_match('/^(assinatura|valorResposta(Anexo|Audio|Assinatura|Fotografia)$|coordenadasShape$)/', $f->localName)) continue;
            $filhos[$f->localName][] = self::valor($f);
        }
        if (!$filhos) return $no->getElementsByTagName('*')->length ? [] : trim($no->textContent);
        foreach ($filhos as $k=>$v) if (count($v) === 1 && !str_starts_with($k, 'lista')) $filhos[$k] = $v[0];
        return $filhos;
    }

    private function recusa(string $xml): Falha
    {
        $m = preg_match('~<(?:[\w.-]+:)?faultstring[^>]*>(.*?)</~s', $xml, $a) ? html_entity_decode(strip_tags($a[1]), ENT_QUOTES | ENT_XML1, 'UTF-8') : '';
        $texto = str_replace(array_filter([$this->config->get('SMARTQUESTION_SENHA'), $this->config->get('SMARTQUESTION_LOGIN')]), '[removido]', $m);
        $texto = trim((string)preg_replace(['~https?://\S+~i', '/[\x00-\x1f\x7f]+|\s+/u'], ['[endereço]', ' '], $texto));
        $texto = $texto === '' ? '' : ' Resposta do SmartQuestion: "'.mb_substr($texto, 0, 200, 'UTF-8').'"';
        if (preg_match('/permiss|autoriza[cç]|acesso negado|access denied|forbidden/iu', $m)) return new Falha('permissao', 'O login foi aceito, mas não tem permissão para o WebService. Peça à TI ou ao suporte do SmartQuestion a liberação de consulta por WebService.'.$texto);
        if (preg_match('/senha|password|credenc|autentic|login|usu[aá]rio/iu', $m)) return new Falha('credencial', 'O SmartQuestion recusou o acesso. Pode ser o login, a senha ou a conta sem liberação para WebService.'.$texto);
        return new Falha('servico', 'O SmartQuestion recusou a consulta por um motivo não identificado.'.$texto);
    }
}
