// Cadastro de produtores em CSV (exportação do SAP): leitura, privacidade e envio.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv/parse';
import { looksLikeProducerCsv, parseProducerCsv, ProducerCsvError, sanitizeProducerCsv } from '@/lib/import/producer-csv';
import { unpackUpload, UploadError } from '@/lib/import/upload';

const FILE = join(__dirname, 'fixtures', 'producers-csv', 'cadastro_exemplo.csv');
const bytes = readFileSync(FILE);
const text = bytes.toString('utf8').replace(/^﻿/, '');

describe('CSV: leitura genérica', () => {
  it('aspas, vírgula no meio do campo, aspas duplas e quebra de linha dentro do campo', () => {
    const t = parseCsv('a,b,c\r\n"x, y","ele disse ""oi""","linha1\nlinha2"\r\n1,2,3\r\n');
    expect(t.rows).toEqual([['x, y', 'ele disse "oi"', 'linha1\nlinha2'], ['1', '2', '3']]);
  });
  it('separador ponto e vírgula e BOM', () => {
    const t = parseCsv('﻿a;b\n1;2\n');
    expect(t.header).toEqual(['a', 'b']);
    expect(t.delimiter).toBe(';');
  });
});

describe('CSV de produtores', () => {
  const r = parseProducerCsv(text);

  it('reconhece o formato pelo cabeçalho', () => {
    expect(looksLikeProducerCsv(text)).toBe(true);
    expect(looksLikeProducerCsv('nome,idade\nx,3\n')).toBe(false);
  });

  it('lê código, nome, coordenada com vírgula decimal e o resto do cadastro', () => {
    const p = r.producers.find((x) => x.code === '9000010001')!;
    expect(p).toMatchObject({
      name: 'MARIA DE EXEMPLO', supplierCode: '900001', city: 'CIDADE UM', address: 'SITIO UM, S/N, ZONA RURAL',
      regionCode: '901', regionName: 'REGIAO UM', subregionCode: '9011', subregionName: 'SUB UM',
      fieldSupervisor: { code: '91', name: 'SUPERVISOR FICTICIO' }, qualitySupervisor: { code: '92', name: 'QUALIDADE FICTICIA' },
      lgpdFormAnswered: true, active: true, origin: 'csv',
    });
    expect(p.location).toEqual({ lat: -10.500000001, lon: -37.100000002, valid: true });
    expect(p.attrs).toMatchObject({ 'Cód. Tp. Forn.': 'G', Coleta: '1', Status: '1', 'Agrupar volume': 'X', 'Nome da Fazenda': 'SITIO UM', 'Distância (Km)': '12' });
  });

  it('espaços repetidos no nome, aspas e vírgula no nome', () => {
    expect(r.producers.find((x) => x.code === '9000020001')!.name).toBe('JOSE DE EXEMPLO');
    expect(r.producers.find((x) => x.code === '9000030001')!.name).toBe('ANA, "A DA ROÇA" DE EXEMPLO');
  });

  it('Ativo em branco = parou de fornecer', () => {
    expect(r.producers.find((x) => x.code === '9000030001')!.active).toBe(false);
    expect(r.producers.filter((x) => x.active).length).toBe(r.producers.length - 1);
  });

  it('só os centros atendidos; os outros são contados e a linha de total some', () => {
    expect(r.centers).toEqual(['5055', '5059']);
    expect(r.skipped.outrosCentros).toEqual({ '5056': 1 });
    expect(r.producers.map((p) => p.code)).not.toContain('9000040001');
    expect(parseProducerCsv(text, { centers: [] }).producers.map((p) => p.code)).toContain('9000040001');
  });

  it('sem coordenada fica de fora e coordenada fora da faixa entra marcada', () => {
    expect(r.skipped.semCoordenada).toBe(1);
    expect(r.producers.find((x) => x.code === '9000060001')!.location.valid).toBe(false);
  });

  it('CPF, RG, e-mail, telefone, nascimento e observação não aparecem em nada que sai do parser', () => {
    const dump = JSON.stringify(r.producers);
    for (const s of ['11122233344', '55566677788', 'exemplo.invalid', '79999990000', '1970-02-03', '1234567', 'IE-998877', 'LIGAR']) {
      expect(dump).not.toContain(s);
    }
  });

  it('falta de coluna obrigatória é erro claro', () => {
    expect(() => parseProducerCsv('Propriedade,Nome Produtor,Latitude\n1,2,3\n')).toThrow(ProducerCsvError);
    expect(() => parseProducerCsv('Propriedade,Nome Produtor,Latitude\n1,2,3\n')).toThrow(/Longitude/);
  });
});

describe('CSV guardado até a aplicação', () => {
  const kept = sanitizeProducerCsv(text);

  it('sai sem nenhuma coluna ou valor pessoal', () => {
    for (const s of ['11122233344', '55566677788', '99988877766', 'exemplo.invalid', '79999990000', '1970-02-03', '1234567', 'IE-998877', 'LIGAR', 'CPF', 'RG Cooperado', 'E-mail', 'Telefone', 'Nascimento', 'Inscr']) {
      expect(kept).not.toContain(s);
    }
  });
  it('e continua lendo igual (é o que a aplicação relê)', () => {
    const again = parseProducerCsv(kept, { centers: [] });
    expect(again.producers).toEqual(parseProducerCsv(text).producers);
  });
  it('deixa de fora os centros não atendidos', () => {
    expect(kept).not.toContain('PRODUTOR DE OUTRO CENTRO');
  });
});

describe('CSV no envio', () => {
  it('é reconhecido (solto, em gzip e em Windows-1252)', () => {
    expect(unpackUpload('cad.csv', bytes).csv).toBe(text);
    expect(unpackUpload('cad.csv', gzipSync(bytes), { gzip: true }).csv).toBe(text);
    const latin1 = Buffer.from(text.replace('ROÇA', 'ROÇA'), 'latin1');
    expect(parseProducerCsv(unpackUpload('cad.csv', latin1).csv!).producers.find((p) => p.code === '9000030001')!.name).toContain('ROÇA');
  });
  it('texto qualquer não passa', () => {
    expect(() => unpackUpload('x.csv', Buffer.from('a,b\n1,2\n'))).toThrow(UploadError);
    expect(() => unpackUpload('x.csv', Buffer.from('a,b\n1,2\n'))).toThrow(/rotas ou de produtores/);
  });
});
