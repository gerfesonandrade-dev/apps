// Junta db/migrations/*.sql num arquivo só (db/supabase-setup.sql) para colar no SQL Editor do Supabase,
// registrando cada migração em schema_migrations com o mesmo hash que `npm run migrate` usa.
// Uso: node scripts/bundle-sql.mjs      (rode de novo a cada migração nova e comite o resultado)
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = join(process.cwd(), 'db', 'migrations');
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
let out = `-- ROTAS HOB: schema completo para colar no SQL Editor do Supabase (Run).\n-- Gerado por scripts/bundle-sql.mjs das migrações em db/migrations (${files[0]} a ${files.at(-1)}). Rode UMA vez, num projeto novo.\n`;
out += 'create table if not exists schema_migrations (name text primary key, sha256 text not null, applied_at timestamptz not null default now());\n';
for (const f of files) {
  const body = readFileSync(join(dir, f), 'utf8');
  out += `\n-- ===== ${f} =====\n${body}\ninsert into schema_migrations (name, sha256) values ('${f}', '${createHash('sha256').update(body).digest('hex')}');\n`;
}
writeFileSync(join(process.cwd(), 'db', 'supabase-setup.sql'), out);
console.log(`db/supabase-setup.sql: ${files.length} migrações`);
