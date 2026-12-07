import { describe, expect, it } from 'vitest';
import { BaseDadosError, cleanRecord, norm, parseBaseDados } from '@/lib/import/base-dados';
import { buildXlsm, HEADER, row, serial } from './movimento-xlsx';

describe('leitor da planilha Base de Dados', () => {
  it('coleta: litros = Volume 1 + Volume 2 (a coluna Volume é fórmula e vem zerada)', () => {
    const r = parseBaseDados(buildXlsm([row({})]));
    expect(r.records).toHaveLength(1);
    expect(r.records[0]).toMatchObject({
      id: '111000001', code: '9000010001', type: 'coleta', start: '2026-12-05 08:10:00', end: '2026-12-05 08:10:00',
      route: '55001', center: '5055', liters: 150, temperature: 4.2, compartment: 'C1', trip: '7001', carrierCode: '700123',
      xExec: -39.1, yExec: -12.1, xReg: -39.11, yReg: -12.11,
    });
  });

  it('não importa observação livre, nome do motorista nem nome do produtor', () => {
    const r = parseBaseDados(buildXlsm([row({})]));
    const json = JSON.stringify(r);
    expect(json).not.toContain('texto livre');
    expect(json).not.toContain('MOTORISTA EXEMPLO');
    expect(json).not.toContain('PRODUTOR EXEMPLO');
  });

  it('pré coleta e não coleta usam a justificativa do próprio tipo e não levam litros', () => {
    const r = parseBaseDados(buildXlsm([
      row({ 'N° Atendimento': 111000002, Tipo: 'PC', 'Justificativa PC': 'Tanque cheio', 'Justificativa NC': 'outra', 'Volume 1': 80 }),
      row({ 'N° Atendimento': 111000003, Tipo: 'NC', 'Justificativa NC': 'Produtor ausente', 'Justificativa PC': 'nao deve usar' }),
    ]));
    expect(r.records.map((x) => [x.type, x.reason, x.liters])).toEqual([['pre coleta', 'Tanque cheio', undefined], ['nao coleta', 'Produtor ausente', undefined]]);
  });

  it('datas em número de série, ISO e dd/mm/aaaa; "Data Fim" vazia vale a de início', () => {
    const r = parseBaseDados(buildXlsm([
      row({ 'N° Atendimento': 111000010, 'Data Coleta': serial('2026-12-05T13:45:30'), 'Data Fim': serial('2026-12-05T14:00:00') }),
      row({ 'N° Atendimento': 111000011, 'Data Coleta': '2026-12-04 07:00:00' }),
      row({ 'N° Atendimento': 111000012, 'Data Coleta': '03/12/2026 06:30' }),
    ]));
    expect(r.records.map((x) => x.start)).toEqual(['2026-12-05 13:45:30', '2026-12-04 07:00:00', '2026-12-03 06:30:00']);
    expect(r.records[0]!.end).toBe('2026-12-05 14:00:00');
    expect(r.dateMin).toBe('2026-12-03 06:30:00');
    expect(r.dateMax).toBe('2026-12-05 13:45:30');
  });

  it('texto inline (sem sharedStrings) e calendário 1904', () => {
    const r = parseBaseDados(buildXlsm([row({ 'Data Coleta': serial('2026-12-05T08:10:00') - 1462 })], { shared: false, date1904: true }));
    expect(r.records[0]!.start).toBe('2026-12-05 08:10:00');
  });

  it('código com zeros e em formato de número; ignora linha sem id, sem código, tipo desconhecido e litro negativo', () => {
    const r = parseBaseDados(buildXlsm([
      row({ 'N° Atendimento': 111000020, 'Cod Produtor': 9000010002 }),
      row({ 'N° Atendimento': null }),
      row({ 'N° Atendimento': 111000021, 'Cod Produtor': null }),
      row({ 'N° Atendimento': 111000022, Tipo: 'XX' }),
      row({ 'N° Atendimento': 111000023, 'Volume 1': -5, 'Volume 2': 0 }),
    ]));
    expect(r.records.map((x) => x.id)).toEqual(['111000020', '111000023']);
    expect(r.records[0]!.code).toBe('9000010002');
    expect(r.records[1]!.liters).toBeUndefined();
    expect(r.skipped).toBe(3);
  });

  it('lançamento manual com número curto ganha chave própria (dia + número) e não colide com outro dia', () => {
    const r = parseBaseDados(buildXlsm([
      row({ 'N° Atendimento': 222, 'Data Coleta': serial('2026-12-03T21:00:00') }),
      row({ 'N° Atendimento': 222, 'Data Coleta': serial('2026-12-04T21:00:00') }),
    ]));
    expect(r.records.map((x) => x.id)).toEqual(['20261203000222', '20261204000222']);
    expect(cleanRecord(r.records[0])).not.toBeNull();
  });

  it('coordenada zero é ignorada e a temperatura absurda também', () => {
    const r = parseBaseDados(buildXlsm([row({ 'X EXECUTADO': 0, 'Y EXECUTADO': 0, Temperatura: 999 })]));
    expect(r.records[0]!.xExec).toBeUndefined();
    expect(r.records[0]!.temperature).toBeUndefined();
  });

  it('cabeçalho acha as colunas sem depender de acento, caixa ou ordem; colunas repetidas valem a primeira', () => {
    const header = [...HEADER].reverse().map((h) => h.toLowerCase());
    const rr = row({}).reverse();
    const r = parseBaseDados(buildXlsm([rr], { header }));
    expect(r.records[0]).toMatchObject({ id: '111000001', liters: 150, type: 'coleta' });
    expect(norm('N° Atendimento')).toBe('n atendimento');
  });

  it('avisa quando faltam colunas opcionais', () => {
    const header = HEADER.filter((h) => h !== 'Justificativa PC');
    const rr = row({}).filter((_, i) => HEADER[i] !== 'Justificativa PC');
    expect(parseBaseDados(buildXlsm([rr], { header })).warnings.join(' ')).toContain('Justificativa PC');
  });

  it('erros com mensagem para o usuário: sem a aba, sem cabeçalho, vazia, não é planilha, DOCTYPE', () => {
    expect(() => parseBaseDados(buildXlsm([row({})], { sheetName: 'Outra' }))).toThrow(/aba "Base de Dados"/);
    expect(() => parseBaseDados(buildXlsm([row({})], { header: ['A', 'B', 'C'] }))).toThrow(/cabeçalho/);
    expect(() => parseBaseDados(buildXlsm([]))).toThrow(/nenhum atendimento/);
    expect(() => parseBaseDados(new Uint8Array(500).fill(7))).toThrow(BaseDadosError);
    expect(() => parseBaseDados(buildXlsm([row({})], { doctype: true }))).toThrow(/não permitida/);
    expect(() => parseBaseDados(new Uint8Array(20 * 1024 * 1024))).toThrow(/15 MB/);
  });
});

describe('cleanRecord (o servidor não confia no navegador)', () => {
  const ok = { id: '111000001', code: '9000010001', type: 'coleta', start: '2026-12-05 08:10:00', end: '2026-12-05 08:30:00', liters: 123.46, route: '55001' };
  it('aceita e arredonda', () => {
    expect(cleanRecord(ok)).toMatchObject({ id: '111000001', liters: 123.5, end: '2026-12-05 08:30:00' });
  });
  it.each([
    ['sem id', { ...ok, id: 'abc' }],
    ['id curto', { ...ok, id: '123' }],
    ['código com letra', { ...ok, code: '90x' }],
    ['tipo inválido', { ...ok, type: 'outro' }],
    ['data inválida', { ...ok, start: '2026-13-45 99:00:00' }],
    ['data fora de formato', { ...ok, start: '05/12/2026' }],
    ['não é objeto', 'x'],
  ])('rejeita %s', (_n, v) => { expect(cleanRecord(v)).toBeNull(); });
  it('descarta litro absurdo, tira tags e limita texto; motivo só em PC/NC', () => {
    const r = cleanRecord({ ...ok, liters: 1e9, route: '<b>55001</b>', reason: 'x', alarm: 'y'.repeat(300) })!;
    expect(r.liters).toBeUndefined();
    expect(r.route).toBe('55001');
    expect(r.reason).toBeUndefined();
    expect(r.alarm!.length).toBe(200);
    expect(cleanRecord({ ...ok, type: 'nao coleta', reason: 'Ausente' })!.reason).toBe('Ausente');
  });
  it('coordenada fora da faixa some', () => {
    const r = cleanRecord({ ...ok, xExec: 500, yExec: -12.1 })!;
    expect(r.xExec).toBeUndefined();
    expect(r.yExec).toBe(-12.1);
  });
});

import { makeHarness } from './bot-harness';

describe('ficha do bot com o movimento', () => {
  const at = (d: number) => new Date(Date.UTC(2026, 11, 6, 15, 0, 0) - 3 * 3_600_000 - d * 86_400_000).toISOString().slice(0, 19).replace('T', ' ');
  it('mostra contagens, litros e os últimos atendimentos; sem movimento a ficha sai igual', async () => {
    const h = makeHarness();
    await h.makeAdmin(1);
    h.clear();
    await h.say(1, '1200000001');
    expect(h.last()).not.toContain('Movimento');
    h.data.seedMovimento([
      { code: '1200000001', id: '1', type: 'coleta', at: at(1), liters: 1000 },
      { code: '1200000001', id: '2', type: 'coleta', at: at(2), liters: 500 },
      { code: '1200000001', id: '3', type: 'nao coleta', at: at(3), reason: 'Produtor <ausente>' },
      { code: '1200000001', id: '4', type: 'coleta', at: at(60), liters: 9999 }, // fora da janela
      { code: '1200000002', id: '5', type: 'coleta', at: at(1), liters: 777 }, // outro produtor
    ]);
    h.clear();
    await h.say(1, '1200000001');
    const t = h.last();
    expect(t).toContain('<b>Movimento</b> (dados até 05/12)');
    expect(t).toContain('Últimos 30 dias: 2 coletas (1.500');
    expect(t).toContain('1 não coleta');
    expect(t).toContain('Produtor &lt;ausente&gt;');
    expect(t).not.toContain('9.999');
    expect(t).not.toContain('777');
  });
});
