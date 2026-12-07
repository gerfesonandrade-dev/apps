import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/saude/route';

const url = process.env.TEST_DATABASE_URL;

describe('/api/saude', () => {
  afterEach(() => { vi.unstubAllEnvs(); });

  it('sem DATABASE_URL responde 503 sem detalhe', async () => {
    vi.stubEnv('DATABASE_URL', '');
    const r = await GET();
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ ok: false });
    expect(r.headers.get('cache-control')).toBe('no-store');
  });

  it.skipIf(!url)('com o banco no ar responde 200', async () => {
    vi.stubEnv('DATABASE_URL', url!);
    const { getSql } = await import('@/lib/db');
    const g = globalThis as unknown as { __hobSql?: unknown };
    g.__hobSql = undefined;
    getSql(url);
    const r = await GET();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    await (g.__hobSql as { end: () => Promise<void> }).end();
    g.__hobSql = undefined;
  });

  it('banco inalcançável responde 503 sem vazar o erro', async () => {
    vi.stubEnv('DATABASE_URL', 'postgresql://x:y@127.0.0.1:1/z');
    const g = globalThis as unknown as { __hobSql?: unknown };
    g.__hobSql = undefined;
    const r = await GET();
    expect(r.status).toBe(503);
    expect(JSON.stringify(await r.json())).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
    await (g.__hobSql as { end?: () => Promise<void> } | undefined)?.end?.();
    g.__hobSql = undefined;
  });
});
