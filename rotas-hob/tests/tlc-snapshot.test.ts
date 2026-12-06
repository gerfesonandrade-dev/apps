import { describe, expect, it } from 'vitest';
import { buildSnapshot, punctuality } from '@/lib/tlc/snapshot';
import { fixtureRaw } from '@/lib/tlc/fixtures';

describe('pontualidade da saída (tolerância de 30 min)', () => {
  it('classifica atraso, antecipação e horário', () => {
    expect(punctuality('07:00', '07:30')).toEqual({ kind: 'no_horario', deltaMin: 30 });
    expect(punctuality('07:00', '07:31').kind).toBe('atrasada');
    expect(punctuality('07:30', '07:00').kind).toBe('no_horario');
    expect(punctuality('07:30', '06:59').kind).toBe('antecipada');
    expect(punctuality('07:00', '08:30')).toEqual({ kind: 'atrasada', deltaMin: 90 });
  });
});

describe('indicadores do painel', () => {
  const raw = fixtureRaw(new Date('2026-12-06T15:00:00Z'));
  const s = buildSnapshot(raw);

  it('porcentagem vem do TLC (coletados ÷ produtores)', () => {
    expect(s.totals).toEqual({ producers: 48, collected: 29, pct: 60 });
  });
  it('conta saídas, atrasos e rotas sem saída', () => {
    expect(s.counts.planned).toBe(8);
    expect(s.counts.departed).toBe(5);
    expect(s.counts.notDeparted).toBe(3);
    expect(s.routes.find((r) => r.route === '55018 D')?.status).toBe('sem_saida');
    // 55018 D é das 23:00: antes do horário ela só está aguardando, não atrasada
    expect(s.routes.find((r) => r.route === '55018 D')?.overdue).toBe(false);
    expect(s.routes.find((r) => r.route === '55005 D')?.overdue).toBe(true);
    expect(s.counts.waiting + s.counts.overdue).toBe(s.counts.notDeparted);
    expect(s.counts.late).toBe(1); // 55003 saiu 08:20 para 07:30? 50 min
    expect(s.routes.find((r) => r.route === '55003 D')?.punctuality).toBe('atrasada');
    expect(s.routes.find((r) => r.route === '55014 D')?.punctuality).toBe('antecipada');
  });
  it('veículos em rota são só os em curso; SOS fica à parte', () => {
    expect(s.onRoute.map((r) => r.route).sort()).toEqual(['55003 D', '55007 D', '55010 D', '55014 D']);
    expect(s.sos).toHaveLength(1);
    expect(s.sos[0]!.route).toBe('Rota SOS');
  });
  it('viagem de outro dia operacional não conta como saída de hoje', () => {
    const old = structuredClone(raw);
    old.viagens.forEach((v) => (v.data_operacional = '2026-12-05'));
    const o = buildSnapshot(old);
    expect(o.counts.departed).toBe(0);
    expect(o.sos).toHaveLength(0);
  });
  it('48 h ou mais: ordena do mais antigo e separa as de 72 h', () => {
    expect(s.over48Total).toBe(4);
    expect(s.over48.map((p) => p.hours)).toEqual([80, 75, 60, 50]);
    expect(s.over72Total).toBe(2);
  });
  it('sem valor de tempo sem coleta, o produtor não entra na lista de 48 h', () => {
    const r = structuredClone(raw);
    r.pendencias.rows.forEach((x) => (x.seconds_without_collection = null));
    expect(buildSnapshot(r).over48Total).toBe(0);
  });
  it('PC e NC trazem nome e rota; sem motivo na API o painel avisa', () => {
    expect(s.pc).toHaveLength(2);
    expect(s.nc).toHaveLength(1);
    expect(s.pc[0]!.name).toContain('EXEMPLO');
    expect(s.reasonsAvailable).toBe(false);
  });
  it('quando a API passar a mandar o motivo, ele aparece', () => {
    const r = structuredClone(raw);
    r.naoColetas[0]!.motivo = 'Tanque vazio';
    const x = buildSnapshot(r);
    expect(x.reasonsAvailable).toBe(true);
    expect(x.nc[0]!.reason).toBe('Tanque vazio');
  });
  it('últimas coletas: as 8 mais recentes, da mais nova para a mais antiga', () => {
    expect(s.lastCollections).toHaveLength(8);
    const ats = s.lastCollections.map((c) => c.at);
    expect([...ats].sort().reverse()).toEqual(ats);
  });
  it('volume planejado e média por produtor', () => {
    expect(s.volume).toMatchObject({ plannedL: 28800, perProducerL: 600 });
  });
});

describe('dados reais têm lacunas', () => {
  it('viagem sem rota vinculada é ignorada, sem quebrar', () => {
    const r = fixtureRaw(new Date('2026-12-06T15:00:00Z'));
    r.viagens.push({ placa: 'ZZZ0Z00', rota: null, data_operacional: '2026-12-06', situacao: 'em_curso', saida: { hora: '2026-12-06 09:00:00' }, chegada: null, regresso: null, ultimo_movimento: null });
    const s = buildSnapshot(r);
    expect(s.counts.departed).toBe(5);
    expect(s.sos).toHaveLength(1);
  });
  it('rota sem lista de produtores não quebra', () => {
    const r = fixtureRaw(new Date('2026-12-06T15:00:00Z'));
    (r.rotas[0] as { produtores: unknown }).produtores = null;
    expect(() => buildSnapshot(r)).not.toThrow();
  });
});

describe('campos da API 1.24.53 (motorista, litros)', () => {
  it('usa motorista e soma litros quando a API envia', () => {
    const raw = fixtureRaw();
    raw.viagens[0]!.motorista = 'MOTORISTA FICTICIO';
    raw.coletas[0]!.liters = 1200;
    raw.coletas[1]!.liters = 800.4;
    const s = buildSnapshot(raw);
    expect(s.volume.collectedL).toBe(2000);
    expect(s.volume.withLiters).toBe(2);
    expect([...s.routes, ...s.sos].some((r) => r.driver === 'MOTORISTA FICTICIO')).toBe(true);
  });
  it('sem os campos, nada é inventado', () => {
    const s = buildSnapshot(fixtureRaw());
    expect(s.volume.collectedL).toBeUndefined();
    expect(s.routes.every((r) => r.driver === undefined)).toBe(true);
  });
});
