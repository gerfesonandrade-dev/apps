import { describe, expect, it } from 'vitest';
import { MemoryData } from '@/lib/data/memory';
import { recentImportFailure, reportImportFailure } from '@/lib/import/failure';

const BATCH = '11111111-2222-3333-4444-555555555555';

describe('falha inesperada num envio', () => {
  it('fica na auditoria sem a mensagem do erro e avisa os administradores', async () => {
    const data = new MemoryData({ now: () => 1_000_000 });
    const sent: string[] = [];
    const err = Object.assign(new Error('MARIA DAS DORES 1200000001 -37.58,-10.13'), { name: 'PostgresError', code: '23505' });
    await reportImportFailure(data, { stage: 'aplicar', error: err, actorId: null, batchId: BATCH }, async (t) => { sent.push(t); });

    const a = (await data.listAudit({ prefix: 'importacao' })).items[0]!;
    expect(a.action).toBe('importacao.falha');
    expect(a.entityId).toBe(BATCH);
    expect(a.meta).toEqual({ etapa: 'aplicar', tipo: 'PostgresError', codigo: '23505' });
    expect(JSON.stringify(a)).not.toMatch(/MARIA|1200000001|37\.58/);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toContain('a aplicação');
    expect(sent[0]).toContain('PostgresError (23505)');
    expect(sent[0]).toContain('11111111');
    expect(sent[0]).not.toMatch(/MARIA|1200000001/);
  });

  it('id de envio inválido não vai para a auditoria; erro sem nome vira "Erro"', async () => {
    const data = new MemoryData();
    await reportImportFailure(data, { stage: 'conferir', error: 'texto solto com dado', batchId: "x'; drop table" });
    const a = (await data.listAudit({ prefix: 'importacao' })).items[0]!;
    expect(a.entityId).toBeUndefined();
    expect(a.meta).toEqual({ etapa: 'conferir', tipo: 'Erro' });
  });

  it('se o aviso falhar, a falha continua registrada e nada é lançado', async () => {
    const data = new MemoryData();
    await expect(reportImportFailure(data, { stage: 'arquivar', error: new Error('x') }, async () => { throw new Error('telegram fora'); })).resolves.toBeUndefined();
    expect((await data.listAudit({ prefix: 'importacao.falha' })).total).toBe(1);
  });

  it('se a auditoria falhar, o aviso ainda sai e nada é lançado', async () => {
    const data = new MemoryData();
    data.audit = async () => { throw new Error('banco fora'); };
    const sent: string[] = [];
    await expect(reportImportFailure(data, { stage: 'restaurar', error: new Error('x') }, async (t) => { sent.push(t); })).resolves.toBeUndefined();
    expect(sent).toHaveLength(1);
  });

  it('o aviso do Início só vale por 7 dias', async () => {
    let now = Date.UTC(2026, 11, 1);
    const data = new MemoryData({ now: () => now });
    expect(await recentImportFailure(data, now)).toBeNull();
    await reportImportFailure(data, { stage: 'descartar', error: new Error('x') });
    expect(await recentImportFailure(data, now + 3 * 86_400_000)).toMatchObject({ etapa: 'descartar' });
    now += 8 * 86_400_000;
    expect(await recentImportFailure(data, now)).toBeNull();
  });
});
