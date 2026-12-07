// Confere a segurança do banco para quem NÃO é o servidor (papéis anon e authenticated do Supabase).
// Não grava nada: o que cria para testar fica numa transação desfeita. Pode rodar em produção.
//
// Uso:  DATABASE_URL=postgresql://postgres:...@db.<ref>.supabase.co:5432/postgres node scripts/rls-check.mjs
// Opcional (testa também a API REST pública, que é por onde um ataque real chegaria):
//       SUPABASE_URL=https://<ref>.supabase.co  SUPABASE_ANON_KEY=<chave anon>  node scripts/rls-check.mjs
// Use a conexão direta (porta 5432) ou a do pooler; as duas funcionam. Antes: npm run migrate.
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL ausente'); process.exit(2); }
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });

const results = [];
const check = (name, okay, detail = '') => { results.push({ name, okay, detail }); console.log(`${okay ? '✓' : '✗'} ${name}${okay || !detail ? '' : `\n    ${detail}`}`); };
const isDenied = (e) => /permission denied|row-level security|must be owner|does not exist/i.test(e?.message ?? '');

// ---- 0. onde estamos
const [who] = await sql`select current_user as u, current_database() as db, (select count(*)::int from pg_roles where rolname in ('anon','authenticated','service_role')) as roles`;
console.log(`conectado como ${who.u} em ${who.db}; papéis da API encontrados: ${who.roles}/3`);
check('os papéis anon, authenticated e service_role existem (é um banco Supabase)', who.roles === 3);
const [mig] = await sql`select to_regclass('public.schema_migrations') is not null as ok, (select count(*)::int from schema_migrations) as n`.catch(() => [{ ok: false, n: 0 }]);
check('as migrações foram aplicadas (npm run migrate)', mig.ok && mig.n >= 6, `aplicadas: ${mig.n}`);

// ---- 1. catálogo: tabelas
const tables = await sql`
  select c.relname as t, c.relrowsecurity as rls,
    has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger') as anon_any,
    (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('anon', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'update') or has_table_privilege('anon', c.oid, 'delete')) as anon_dml,
    (has_table_privilege('authenticated', c.oid, 'insert') or has_table_privilege('authenticated', c.oid, 'update') or has_table_privilege('authenticated', c.oid, 'delete') or has_table_privilege('authenticated', c.oid, 'truncate')) as auth_write,
    has_table_privilege('authenticated', c.oid, 'select') as auth_read
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r','p') order by 1`;
check('há tabelas no schema public', tables.length >= 20, `${tables.length}`);
check('todas as tabelas têm RLS ligada', tables.every((t) => t.rls), tables.filter((t) => !t.rls).map((t) => t.t).join(', '));
check('anon não tem privilégio de ler ou gravar em tabela nenhuma', tables.every((t) => !t.anon_dml), tables.filter((t) => t.anon_dml).map((t) => t.t).join(', '));

const SERVICE_ONLY = ['schema_migrations', 'pin_sessions', 'tg_updates', 'callback_tokens', 'import_files', 'panel_sessions', 'movimento_atendimentos', 'producer_erasures'];
const leaky = tables.filter((t) => SERVICE_ONLY.includes(t.t) && (t.anon_any || t.auth_read || t.auth_write));
check('tabelas só do servidor (PIN, sessões, arquivos de envio, movimento…) sem privilégio para anon e authenticated', leaky.length === 0, leaky.map((t) => t.t).join(', '));

const pol = await sql`select tablename, policyname, roles::text as roles, cmd, coalesce(qual, '') as qual, coalesce(with_check, '') as with_check from pg_policies where schemaname = 'public'`;
const anonPolicies = pol.filter((p) => /\b(anon|public)\b/.test(p.roles));
check('nenhuma política vale para anon nem para public', anonPolicies.length === 0, anonPolicies.map((p) => `${p.tablename}.${p.policyname}`).join(', '));
const adminOnly = (x) => /hob_role.*= 'admin'/.test(x);
const writeOpen = pol.filter((p) => ['INSERT', 'UPDATE', 'DELETE', 'ALL'].includes(p.cmd) && !((p.cmd === 'INSERT' || adminOnly(p.qual)) && (p.cmd === 'DELETE' || adminOnly(p.with_check))));
check('política de escrita só existe para administrador', writeOpen.length === 0, writeOpen.map((p) => `${p.tablename}.${p.policyname}`).join(', '));

// ---- 2. catálogo: funções
const fns = await sql`
  select p.proname as f, pg_get_function_identity_arguments(p.oid) as args,
    has_function_privilege('anon', p.oid, 'execute') as anon_x, has_function_privilege('authenticated', p.oid, 'execute') as auth_x
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind = 'f' and p.proname like 'hob\\_%'`;
const AUTH_OK = new Set(['hob_role', 'hob_norm', 'hob_like_escape', 'hob_search_producers', 'hob_search_support_points', 'hob_producers_near']);
check('anon não executa nenhuma função hob_*', fns.every((f) => !f.anon_x), fns.filter((f) => f.anon_x).map((f) => f.f).join(', '));
const extra = fns.filter((f) => f.auth_x && !AUTH_OK.has(f.f));
check('authenticated só executa as funções de leitura liberadas (nada de apagar, arquivar, claim)', extra.length === 0, extra.map((f) => f.f).join(', '));
check('as funções que alteram dados existem e são só da service role', fns.some((f) => f.f === 'hob_erase_producer') && fns.some((f) => f.f === 'hob_archive_batch'));

// ---- 3. comportamento, como cada papel, numa transação desfeita
async function as(role, sub, fn) {
  let out;
  try {
    await sql.begin(async (tx) => {
      // fixtures criadas como dono, antes de trocar de papel
      await tx`insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000f0a1','rls-a@teste.invalid'),('00000000-0000-0000-0000-00000000f0c1','rls-c@teste.invalid'),('00000000-0000-0000-0000-00000000f0d1','rls-d@teste.invalid') on conflict (id) do nothing`;
      await tx`insert into app_users (auth_user_id, display_name, role, status) values
        ('00000000-0000-0000-0000-00000000f0a1','RLS Admin','admin','ativo'),
        ('00000000-0000-0000-0000-00000000f0c1','RLS Consulta','consulta','ativo'),
        ('00000000-0000-0000-0000-00000000f0d1','RLS Revogado','consulta','revogado') on conflict do nothing`;
      await tx`insert into producers (code, name) values ('1299999999','PRODUTOR RLS EXEMPLO') on conflict do nothing`;
      await tx`insert into movimento_atendimentos (id, producer_code, type, started_at) values ('999999999','1299999999','coleta', now()) on conflict do nothing`;
      await tx.unsafe(`set local role ${role}`);
      if (sub) await tx`select set_config('request.jwt.claim.sub', ${sub}, true)`;
      out = await fn(tx);
      throw new Error('__rollback__');
    });
  } catch (e) { if (e.message !== '__rollback__') throw e; }
  return out;
}
// cada tentativa roda num savepoint: um erro não aborta a transação inteira
const denied = async (tx, run) => { try { await tx.savepoint(async (sp) => { await run(sp); }); return false; } catch (e) { return isDenied(e); } };
const A = '00000000-0000-0000-0000-00000000f0a1', C = '00000000-0000-0000-0000-00000000f0c1', D = '00000000-0000-0000-0000-00000000f0d1';

check('anon: não lê produtores nem usuários', await as('anon', null, async (tx) => (await denied(tx, (q) => q`select * from producers`)) && (await denied(tx, (q) => q`select * from app_users`))));
check('anon: não lê nem grava o movimento', await as('anon', null, async (tx) => (await denied(tx, (q) => q`select * from movimento_atendimentos`)) && (await denied(tx, (q) => q`insert into movimento_atendimentos (id, producer_code, type, started_at) values ('999999998','1','coleta', now())`))));
check('consulta: lê produtores, mas update e delete não alteram nada e insert é barrado', await as('authenticated', C, async (tx) =>
  (await tx`select count(*)::int as n from producers where code = '1299999999'`)[0].n === 1
  && (await tx`update producers set name = 'HACK' returning id`).length === 0
  && (await tx`delete from producers returning id`).length === 0
  && (await denied(tx, (q) => q`insert into producers (code, name) values ('1288888888','X')`))));
check('consulta: não enxerga o movimento (só a service role)', await as('authenticated', C, (tx) => denied(tx, (q) => q`select * from movimento_atendimentos`)));
check('consulta: só vê a própria linha em app_users e não vira admin', await as('authenticated', C, async (tx) =>
  (await tx`select count(*)::int as n from app_users where display_name like 'RLS %'`)[0].n === 1
  && (await tx`update app_users set role = 'admin' where display_name = 'RLS Consulta' returning id`).length === 0));
check('admin: vê todas as linhas de app_users', await as('authenticated', A, async (tx) => (await tx`select count(*)::int as n from app_users where display_name like 'RLS %'`)[0].n === 3));
check('revogado: não lê produtores', await as('authenticated', D, async (tx) => (await tx`select count(*)::int as n from producers`)[0].n === 0));
for (const t of ['pin_sessions', 'panel_sessions', 'tg_updates', 'callback_tokens', 'import_files', 'schema_migrations']) {
  check(`admin logado não enxerga ${t} pela API`, await as('authenticated', A, (tx) => denied(tx, (q) => q.unsafe(`select * from ${t} limit 1`))));
}
check('admin logado não executa funções que alteram dados', await as('authenticated', A, async (tx) =>
  (await denied(tx, (q) => q`select hob_claim_update(1)`)) && (await denied(tx, (q) => q`select hob_erase_producer('00000000-0000-0000-0000-000000000001'::uuid, null)`)) && (await denied(tx, (q) => q`select hob_archive_batch('00000000-0000-0000-0000-000000000001'::uuid, null)`))));
check('anon não executa a busca', await as('anon', null, (tx) => denied(tx, (q) => q`select hob_search_producers('maria')`)));

// ---- 4. API REST pública (opcional)
const base = process.env.SUPABASE_URL?.replace(/\/$/, ''), key = process.env.SUPABASE_ANON_KEY;
if (base && key) {
  const get = async (path, init = {}) => { const r = await fetch(`${base}/rest/v1/${path}`, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, ...(init.headers ?? {}) } }); const text = await r.text(); return { status: r.status, text }; };
  for (const t of ['producers', 'app_users', 'movimento_atendimentos', 'pin_sessions', 'panel_sessions', 'import_files', 'routes', 'audit_log', 'schema_migrations']) {
    const r = await get(`${t}?select=*&limit=1`);
    const leaked = r.status === 200 && r.text.trim() !== '[]';
    check(`REST com a chave anon: ${t} não devolve dado`, !leaked && r.status !== 500, `HTTP ${r.status} ${r.text.slice(0, 120)}`);
  }
  const w = await get('producers', { method: 'POST', headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' }, body: JSON.stringify({ code: '1277777777', name: 'NAO DEVE ENTRAR' }) });
  check('REST com a chave anon: insert em producers é recusado', w.status >= 400 && w.status < 500, `HTTP ${w.status}`);
  const rpc = await get('rpc/hob_erase_producer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p_producer: '00000000-0000-0000-0000-000000000001' }) });
  check('REST com a chave anon: a função de apagar produtor não pode ser chamada', rpc.status >= 400 && rpc.status < 500, `HTTP ${rpc.status}`);
} else {
  console.log('(API REST não testada: defina SUPABASE_URL e SUPABASE_ANON_KEY para incluir)');
}

await sql.end();
const bad = results.filter((r) => !r.okay);
console.log(`\n${results.length - bad.length}/${results.length} verificações passaram${bad.length ? `; ${bad.length} falharam` : ''}`);
process.exit(bad.length ? 1 : 0);
