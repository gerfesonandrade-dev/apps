import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { UnsafeXmlError } from '@/lib/kml/safe';
import {
  folderSpans,
  parseDistanceKm,
  parseRouteFolderName,
  parseRoutesKml,
  scrubProducers,
  splitSupportName,
  supportKind,
  wrapRouteKml,
} from '@/lib/kml/routes';

const FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'routes', 'rotas_exemplo.kml'), 'utf8');

describe('nome da pasta da rota', () => {
  it('lê código, sufixo e datas (America/Sao_Paulo → UTC)', () => {
    expect(parseRouteFolderName('55001 D - 55001 D - 04/12/2026 16:42 - Sem dt. fim')).toEqual({
      code: '55001', suffix: 'D', plannedAt: '2026-12-04T19:42:00.000Z',
    });
    const r = parseRouteFolderName('55106 R - 55106 R - 04/12/2026 06:00 - 05/12/2026 03:30');
    expect(r).toMatchObject({ code: '55106', suffix: 'R', endedAt: '2026-12-05T06:30:00.000Z' });
  });
  it('aceita rota sem sufixo e sem data', () => {
    expect(parseRouteFolderName('55001 - Rota')).toEqual({ code: '55001', suffix: '' });
    expect(parseRouteFolderName('55001')).toEqual({ code: '55001', suffix: '' });
  });
  it('não confunde pasta de trajeto, de pontos nem código de produtor com rota', () => {
    expect(parseRouteFolderName('Trajeto Planejado')).toBeNull();
    expect(parseRouteFolderName('Pontos Planejados')).toBeNull();
    expect(parseRouteFolderName('1200000001 - MARIA')).toBeNull();
  });
});

describe('recorte das pastas', () => {
  it('acha pastas aninhadas e ignora <Folder> dentro de CDATA e comentário', () => {
    const xml = '<kml><Document><Folder><name>a</name><![CDATA[<Folder>]]><!-- <Folder> --><Folder><name>b</name></Folder></Folder></Document></kml>';
    const spans = folderSpans(xml);
    expect(spans).toHaveLength(2);
    expect(xml.slice(spans[0]!.start, spans[0]!.end).startsWith('<Folder><name>a')).toBe(true);
  });
  it('recusa pasta sem fechamento', () => {
    expect(() => folderSpans('<kml><Folder><name>a</name></kml>')).toThrow(/sem fechamento/);
    expect(() => folderSpans('<kml></Folder></kml>')).toThrow(/sem abertura/);
  });
});

describe('apoios e distância', () => {
  it('classifica o tipo do apoio', () => {
    expect(supportKind('LAT-TST - LATICINIO TESTE')).toBe('laticinio');
    expect(supportKind('TST001-LVD')).toBe('lavador');
    expect(supportKind('BALSA TESTE')).toBe('balsa');
    expect(supportKind('GARAGEM EXEMPLO')).toBe('garagem');
    expect(supportKind('POSTO EXEMPLO')).toBe('apoio');
    // formato real do export: o código com sufixo -GAR vale mesmo sem a palavra garagem no nome
    expect(supportKind('XYZ014-GAR - GAR COOPERATIVA EXEMPLO')).toBe('garagem');
    expect(supportKind('XYZ013-PRBQ - ACOSTAMENTO EXEMPLO')).toBe('apoio');
    expect(supportKind('XYZ012-TRP - TRV- EXEMPLO')).toBe('balsa'); // TRP = travessia
  });
  it('separa código e nome do apoio só quando o nome traz um código', () => {
    expect(splitSupportName('LAT-TST - LATICINIO TESTE')).toEqual({ code: 'LAT-TST', name: 'LATICINIO TESTE' });
    expect(splitSupportName('TST001-LVD')).toEqual({ code: 'TST001-LVD', name: 'TST001-LVD' });
    expect(splitSupportName('BALSA TESTE')).toEqual({ name: 'BALSA TESTE' });
    expect(splitSupportName('POSTO DO ZE - CENTRO')).toEqual({ name: 'POSTO DO ZE - CENTRO' });
  });
  it('lê a distância em km', () => {
    expect(parseDistanceKm('Distância: 38.5 km')).toBe(38.5);
    expect(parseDistanceKm('<b>Distância</b>: 1.234,56 km')).toBe(1234.6);
    expect(parseDistanceKm('42 km<br>')).toBe(42);
    expect(parseDistanceKm('sem número')).toBeUndefined();
    expect(parseDistanceKm(undefined)).toBeUndefined();
  });
});

describe('arquivo de rotas de exemplo', () => {
  const r = parseRoutesKml(FIXTURE);
  const by = (label: string) => r.routes.find((x) => x.label === label)!;

  it('lê as 3 rotas com código, sufixo, datas e distância', () => {
    expect(r.routes.map((x) => x.label)).toEqual(['55901 D', '55902 D', '55903 R']);
    expect(by('55901 D')).toMatchObject({ code: '55901', suffix: 'D', plannedAt: '2026-12-04T19:42:00.000Z', distanceKm: 38.5 });
    expect(by('55901 D').endedAt).toBeUndefined();
    expect(by('55902 D').endedAt).toBe('2026-12-05T06:30:00.000Z');
  });
  it('mantém as paradas na ordem do arquivo, apoio na ponta', () => {
    const s = by('55901 D').stops;
    expect(s.map((x) => x.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.map((x) => x.kind)).toEqual(['apoio', 'produtor', 'produtor', 'produtor', 'produtor', 'produtor', 'apoio']);
    expect(s[0]).toMatchObject({ code: 'LAT-TST', name: 'LATICINIO TESTE', supportKind: 'laticinio' });
    expect(s[1]).toMatchObject({ code: '1200000001', name: 'MARIA DAS DORES EXEMPLO' });
  });
  it('lê o trajeto em lat/lon (o KML grava lon,lat)', () => {
    const t = by('55901 D').track!;
    expect(t[0]).toEqual({ lat: -10.2, lon: -37.5, valid: true });
    expect(t).toHaveLength(7);
  });
  it('guarda o trecho da rota como veio e o hash dele', () => {
    const route = by('55902 D');
    expect(FIXTURE).toContain(route.kmlXml);
    expect(route.kmlXml.startsWith('<Folder><name>55902 D')).toBe(true);
    expect(route.kmlXml.endsWith('</Folder>')).toBe(true);
    expect(route.kmlSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(by('55901 D').kmlSha256).not.toBe(route.kmlSha256);
  });
  it('não corrige coordenada fora da faixa: marca inválida e avisa uma vez por apoio', () => {
    const balsa = by('55902 D').stops.find((x) => x.name === 'BALSA TESTE')!;
    expect(balsa.coord).toEqual({ lat: -310.5, lon: -37.52, valid: false });
    const warns = r.issues.filter((i) => i.code === 'LAT_INVALIDA');
    expect(warns).toHaveLength(1);
    expect(warns[0]).toMatchObject({ severity: 'aviso', ref: 'BALSA TESTE' });
  });
  it('mantém o mesmo produtor em outra coordenada, sem escolher', () => {
    const a = by('55901 D').stops[1]!.coord!;
    const b = by('55903 R').stops.find((x) => x.code === '1200000001')!.coord!;
    expect(a).not.toEqual(b);
  });
  it('o download embrulha o trecho num KML válido sem mexer no conteúdo', () => {
    const wrapped = wrapRouteKml(by('55901 D').kmlXml);
    expect(wrapped).toContain(by('55901 D').kmlXml);
    expect(parseRoutesKml(wrapped).routes.map((x) => x.kmlSha256)).toEqual([by('55901 D').kmlSha256]);
  });
});

describe('casos de borda', () => {
  const folder = (name: string, body: string) => `<Folder><name>${name}</name>${body}</Folder>`;
  const kml = (inner: string) => `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>${inner}</Document></kml>`;
  const pt = (n: string, c: string) => `<Placemark><name>${n}</name><Point><coordinates>${c}</coordinates></Point></Placemark>`;

  it('pasta-embrulho em volta das rotas não atrapalha', () => {
    const inner = folder('55001 D - 55001 D - 04/12/2026 16:42 - Sem dt. fim', folder('Pontos Planejados', pt('LAT-X - LAT', '-37,-10,0')));
    const r = parseRoutesKml(kml(folder('Rotas do dia', inner)));
    expect(r.routes.map((x) => x.label)).toEqual(['55001 D']);
  });
  it('usa só os pontos "planejados" quando o arquivo também traz o realizado', () => {
    const body =
      folder('Pontos Planejados', pt('1200000001 - A', '-37,-10,0') + pt('1200010001 - B', '-37,-10.1,0')) +
      folder('Pontos Realizados', pt('1200000001 - A', '-37,-10,0'));
    const r = parseRoutesKml(kml(folder('55001 D - x - 04/12/2026 16:42 - Sem dt. fim', body)));
    expect(r.routes[0]!.stops.map((s) => s.code)).toEqual(['1200000001', '1200010001']);
  });
  it('rota sem pontos e sem trajeto gera avisos, não erro', () => {
    const r = parseRoutesKml(kml(folder('55001 D', '')));
    expect(r.routes).toHaveLength(1);
    expect(r.issues.map((i) => i.code).sort()).toEqual(['ROTA_SEM_PARADAS', 'TRAJETO_AUSENTE']);
  });
  it('parada sem coordenada legível fica sem localização e avisa', () => {
    const r = parseRoutesKml(kml(folder('55001 D', folder('Pontos Planejados', pt('1200000001 - A', 'lixo')))));
    expect(r.routes[0]!.stops[0]).toMatchObject({ kind: 'produtor', coord: null });
    expect(r.issues.some((i) => i.code === 'COORD_ILEGIVEL')).toBe(true);
  });
  it('rota repetida no envio: fica a de planejamento mais recente, com aviso', () => {
    const a = folder('55001 D - x - 01/12/2026 10:00 - Sem dt. fim', folder('Pontos Planejados', pt('LAT-X - L', '-37,-10,0')));
    const b = folder('55001 D - x - 04/12/2026 10:00 - Sem dt. fim', folder('Pontos Planejados', pt('LAT-X - L', '-37,-10,0') + pt('1200000001 - A', '-37,-10,0')));
    const r = parseRoutesKml(kml(a + b));
    expect(r.routes).toHaveLength(1);
    expect(r.routes[0]!.stops).toHaveLength(2);
    expect(r.issues.find((i) => i.code === 'ROTA_DUPLICADA')?.ref).toBe('55001 D');
  });
  it('junta rotas de vários arquivos', () => {
    const one = kml(folder('55001 D', folder('Pontos Planejados', pt('LAT-X - L', '-37,-10,0'))));
    const two = kml(folder('55002 D', folder('Pontos Planejados', pt('LAT-X - L', '-37,-10,0'))));
    expect(parseRoutesKml([one, two]).routes.map((x) => x.label)).toEqual(['55001 D', '55002 D']);
  });
  it('nome em CDATA e com entidades', () => {
    const r = parseRoutesKml(kml(`<Folder><name><![CDATA[55001 D - x]]></name></Folder><Folder><name>55002 D - A &amp; B</name></Folder>`));
    expect(r.routes.map((x) => x.label)).toEqual(['55001 D', '55002 D']);
    expect(r.routes[1]!.folderName).toBe('55002 D - A & B');
  });
  it('rejeita DOCTYPE e ENTITY (XXE)', () => {
    expect(() => parseRoutesKml('<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY x SYSTEM "file:///etc/passwd">]><kml><Document/></kml>')).toThrow(UnsafeXmlError);
  });
  it('arquivo sem nenhuma rota devolve lista vazia', () => {
    expect(parseRoutesKml(kml('<Placemark><name>1200000001 - A</name><Point><coordinates>-37,-10,0</coordinates></Point></Placemark>')).routes).toEqual([]);
  });
});

describe('limpeza de produtor apagado (LGPD)', () => {
  it('tira só os Placemarks dos códigos apagados', () => {
    const route = parseRoutesKml(FIXTURE).routes[0]!;
    const out = scrubProducers(route.kmlXml, new Set(['1200010001']));
    expect(out.removed).toBe(1);
    expect(out.xml).not.toContain('1200010001');
    expect(out.xml).toContain('1200000001');
    expect(parseRoutesKml(wrapRouteKml(out.xml)).routes[0]!.stops).toHaveLength(6);
  });
  it('sem códigos, devolve o texto igual', () => {
    const route = parseRoutesKml(FIXTURE).routes[0]!;
    expect(scrubProducers(route.kmlXml, new Set())).toEqual({ xml: route.kmlXml, removed: 0 });
  });
});

describe('coleta agregada: parada com código curto de números (formato real do export)', () => {
  const kml = FIXTURE.replace(/(<Placemark><name>)LAT-TST - LATICINIO TESTE(<\/name>)/, '$11993 - PESSOA EXEMPLO$2');
  it('é uma parada de coleta agregada, não um laticínio nem um apoio comum, e a conferência registra', () => {
    expect(supportKind('1993 - PESSOA EXEMPLO')).toBe('agregada');
    const { routes, issues } = parseRoutesKml(kml);
    const st = routes.flatMap((r) => r.stops).find((x) => x.nameRaw === '1993 - PESSOA EXEMPLO')!;
    expect(st).toMatchObject({ kind: 'apoio', supportKind: 'agregada', code: '1993' });
    const i = issues.filter((x) => x.code === 'COLETA_AGREGADA');
    expect(i.length).toBeGreaterThan(0);
    expect(i[0]).toMatchObject({ severity: 'info' });
    expect(i[0]!.message).toContain('1993');
    expect(i[0]!.message).not.toContain('PESSOA');
  });
  it('nome de apoio comum não gera esse registro, e código de produtor de 10 dígitos continua produtor', () => {
    expect(parseRoutesKml(FIXTURE).issues.filter((x) => x.code === 'COLETA_AGREGADA')).toEqual([]);
    expect(supportKind('1200000001 - FULANO')).not.toBe('agregada');
  });
});
