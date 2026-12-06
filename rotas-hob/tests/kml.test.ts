import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProducerKml, parseCoordinates } from '@/lib/kml/producer';
import { parseBrDateTime, parseDescription, parseNumber } from '@/lib/kml/description';
import { UnsafeXmlError, isSafeEntryName } from '@/lib/kml/safe';
import { FIXTURES, loadFixtureProducers } from './helpers';

const one = () =>
  parseProducerKml(readFileSync(join(FIXTURES, '1200000001_PRODUTOR_1.kml'), 'utf8')).producers[0]!;

describe('descrição do KML', () => {
  it('separa campos com rótulo dos segmentos sem rótulo', () => {
    const d = parseDescription('FAZ. X S/N<br>Código Fornecedor: 128942.0<br>Cidade<br>GRANEL');
    expect(d.fields['Código Fornecedor']).toBe('128942.0');
    expect(d.bare.map((b) => b.text)).toEqual(['FAZ. X S/N', 'Cidade', 'GRANEL']);
    expect(d.firstKeyedIndex).toBe(1);
  });
  it('números com ponto ou vírgula, e datas de Brasília em UTC', () => {
    expect(parseNumber('258.0')).toBe(258);
    expect(parseNumber('1.000,5')).toBe(1000.5);
    expect(parseNumber('')).toBeUndefined();
    expect(parseBrDateTime('09/10/2026 10:27:44')).toBe('2026-10-09T13:27:44.000Z');
    expect(parseBrDateTime('lixo')).toBeUndefined();
  });
});

describe('produtor', () => {
  it('lê código, nome, supervisores, volumes e último atendimento', () => {
    const p = one();
    expect(p.code).toBe('1200000001');
    expect(p.supplierCode).toBe('120000');
    expect(p.name).toBe('MARIA DAS DORES EXEMPLO');
    expect(p.collectionKind).toBe('GRANEL');
    expect(p.city).toBe('Cidade Exemplo');
    expect(p.address).toContain('FAZENDA EXEMPLO 1');
    expect(p.fieldSupervisor?.name).toBe('SUPERVISOR CAMPO EXEMPLO');
    expect(p.tankCapacityL).toBe(1000);
    expect(p.avgVolumeL).toBe(207);
    expect(p.lastServiceKind).toBe('Coleta');
    expect(p.lastServiceLiters).toBe(155);
    expect(p.lastServiceAt).toBe('2026-10-02T13:27:44.000Z');
  });
  it('KML grava lon,lat: a ordem é invertida na leitura', () => {
    expect(one().location).toEqual({ lat: -10.1306733, lon: -37.5840883, valid: true });
  });
  it('nunca guarda o CPF', () => {
    const p = one();
    expect(JSON.stringify(p)).not.toContain('10000000001');
    expect(p.attrs).not.toHaveProperty('CPF');
  });
  it('latitude fora de -90..90 vem marcada inválida e não é corrigida', () => {
    const bad = loadFixtureProducers().find((p) => p.name.includes('COORDENADA INVALIDA'))!;
    expect(bad.location.lat).toBe(-310.5);
    expect(bad.location.valid).toBe(false);
    expect(parseCoordinates('-37.1,-95,0')?.valid).toBe(false);
    expect(parseCoordinates('-181,-10,0')?.valid).toBe(false);
  });
  it('lê os 30 arquivos de exemplo', () => {
    expect(loadFixtureProducers()).toHaveLength(30);
  });
});

describe('segurança do XML', () => {
  const evil = `<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY a "x">]><kml><Document></Document></kml>`;
  it('rejeita DOCTYPE e ENTITY (XXE, billion laughs)', () => {
    expect(() => parseProducerKml(evil)).toThrow(UnsafeXmlError);
  });
  it('rejeita nomes de entrada de ZIP perigosos', () => {
    expect(isSafeEntryName('produtores/a.kml')).toBe(true);
    expect(isSafeEntryName('../a.kml')).toBe(false);
    expect(isSafeEntryName('a/../../b.kml')).toBe(false);
    expect(isSafeEntryName('/etc/passwd')).toBe(false);
    expect(isSafeEntryName('C:\\x.kml')).toBe(false);
  });
});
