// Segurança do banco para quem NÃO é o servidor. No Supabase, a chave "anon" é pública e a API
// REST do próprio banco fica exposta: o que vale ali é a RLS. Estes testes entram no banco como
// os papéis anon e authenticated e conferem o que cada um enxerga e consegue alterar.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('RLS: papéis do Supabase', () => {
  let sql: postgres.Sql;
  let admin: string, consulta: string, revogado: string;

  beforeAll(async () => {
    if (!/test/i.test(new URL(url!).pathname)) throw new Error('banco de teste precisa ter "test" no nome');
    sql = postgres(url!, { max: 2, prepare: false, onnotice: () => {} });
    await sql`truncate app_users cascade`;
    await sql`insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1','a@t'),('00000000-0000-0000-0000-0000000000c1','c@t'),('00000000-0000-0000-0000-0000000000d1','d@t') on conflict do nothing`;
    const rows = await sql`insert into app_users (auth_user_id, display_name, role, status) values
      ('00000000-0000-0000-0000-0000000000a1','Admin','admin','ativo'),
      ('00000000-0000-0000-0000-0000000000c1','Consulta','consulta','ativo'),
      ('00000000-0000-0000-0000-0000000000d1','Revogado','consulta','revogado') returning id, display_name`;
    admin = rows.find((r) => r.display_name === 'Admin')!.id;
    consulta = rows.find((r) => r.display_name === 'Consulta')!.id;
    revogado = rows.find((r) => r.display_name === 'Revogado')!.id;
    await sql`insert into pin_sessions (user_id, pin_hash) values (${admin}, 'hash-secreto')`;
    await sql`insert into producers (code, name) values ('1299999999','PRODUTOR RLS EXEMPLO') on conflict do nothing`;
  });
  afterAll(async () => { await sql.end(); });

  /** Roda a consulta como o papel/usuário dado, numa transação que é desfeita no fim. */
  async function as<T>(role: string, sub: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let out!: T;
    try {
      await sql.begin(async (tx) => {
        await tx.unsafe(`set local role ${role}`);
        if (sub) await tx`select set_config('request.jwt.claim.sub', ${sub}, true)`;
        out = await fn(tx);
        throw new Error('__rollback__');
      });
    } catch (e) { if ((e as Error).message !== '__rollback__') throw e; }
    return out;
  }
  const denied = async (p: Promise<unknown>) => { try { await p; return false; } catch (e) { return /permission denied|row-level security/i.test((e as Error).message); } };

  const A = '00000000-0000-0000-0000-0000000000a1', C = '00000000-0000-0000-0000-0000000000c1', D = '00000000-0000-0000-0000-0000000000d1';

  it('anônimo (anon) não lê nada', async () => {
    expect(await as('anon', null, (tx) => denied(tx`select * from producers`))).toBe(true);
    expect(await as('anon', null, (tx) => denied(tx`select * from app_users`))).toBe(true);
  });

  it('usuário de consulta lê produtores, mas não escreve', async () => {
    const n = await as('authenticated', C, async (tx) => (await tx`select count(*)::int as n from producers`)[0]!.n);
    expect(n).toBe(1);
    const upd = await as('authenticated', C, async (tx) => (await tx`update producers set name = 'HACK' returning id`).length);
    expect(upd).toBe(0); // a policy esconde a linha: nenhuma é alterada
    expect(await as('authenticated', C, (tx) => denied(tx`insert into producers (code, name) values ('1288888888','X')`))).toBe(true);
    const del = await as('authenticated', C, async (tx) => (await tx`delete from producers returning id`).length);
    expect(del).toBe(0);
  });

  it('consulta só enxerga a própria linha em app_users; admin enxerga todas', async () => {
    const nC = await as('authenticated', C, async (tx) => (await tx`select count(*)::int as n from app_users`)[0]!.n);
    expect(nC).toBe(1);
    const nA = await as('authenticated', A, async (tx) => (await tx`select count(*)::int as n from app_users`)[0]!.n);
    expect(nA).toBe(3);
  });

  it('consulta não vira admin sozinho', async () => {
    const r = await as('authenticated', C, async (tx) => (await tx`update app_users set role = 'admin' where id = ${consulta} returning id`).length);
    expect(r).toBe(0);
  });

  it('usuário revogado não lê nada', async () => {
    const n = await as('authenticated', D, async (tx) => (await tx`select count(*)::int as n from producers`)[0]!.n);
    expect(n).toBe(0);
    expect(revogado).toBeTruthy();
  });

  it('hash do PIN, sessões do painel, updates e tokens: nem admin logado enxerga pela API', async () => {
    for (const t of ['pin_sessions', 'panel_sessions', 'tg_updates', 'callback_tokens']) {
      const blocked = await as('authenticated', A, async (tx) => {
        try { return (await tx.unsafe(`select * from ${t}`)).length === 0; } catch (e) { return /permission denied/i.test((e as Error).message); }
      });
      expect(blocked, t).toBe(true);
    }
  });

  it('funções que alteram dados não são executáveis por quem está logado', async () => {
    expect(await as('authenticated', A, (tx) => denied(tx`select hob_claim_update(1)`))).toBe(true);
    expect(await as('authenticated', A, (tx) => denied(tx`select hob_erase_producer('00000000-0000-0000-0000-000000000001'::uuid, null)`))).toBe(true);
    expect(await as('anon', null, (tx) => denied(tx`select hob_search_producers('maria')`))).toBe(true);
  });
});
