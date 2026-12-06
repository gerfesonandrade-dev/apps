// Aplica db/migrations/*.sql em ordem, cada uma numa transação, e anota em schema_migrations.
// Uso: DATABASE_URL=... node scripts/migrate.mjs
// Uma migração já aplicada não pode mudar: se o conteúdo mudar, o script para (crie uma nova).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL ausente'); process.exit(1); }
const dir = join(process.cwd(), 'db', 'migrations');
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });

try {
  await sql`create table if not exists schema_migrations (
    name text primary key, sha256 text not null, applied_at timestamptz not null default now())`;
  const done = new Map((await sql`select name, sha256 from schema_migrations`).map((r) => [r.name, r.sha256]));
  let applied = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const body = readFileSync(join(dir, f), 'utf8');
    const hash = createHash('sha256').update(body).digest('hex');
    if (done.has(f)) {
      if (done.get(f) !== hash) throw new Error(`${f} já foi aplicada e o arquivo mudou. Crie uma migração nova.`);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into schema_migrations (name, sha256) values (${f}, ${hash})`;
    });
    console.log('aplicada', f);
    applied += 1;
  }
  console.log(applied ? `${applied} migração(ões) aplicada(s)` : 'banco em dia');
} catch (e) {
  console.error('falhou:', e.message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
