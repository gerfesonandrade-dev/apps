// Prepara o banco de desenvolvimento para o e2e: limpa dados e cria quatro usuários com sessão.
// Uso: DATABASE_URL=postgresql://.../hob_dev npx tsx e2e/seed.mts   (grava e2e/.sessions.json)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { getSql } from '../src/lib/db';
import { PostgresData } from '../src/lib/data/postgres';

const url = process.env.DATABASE_URL ?? '';
if (!/(dev|e2e|test)/i.test(new URL(url).pathname)) throw new Error('recuso rodar fora de um banco dev/e2e/test');
const sql = getSql();
const d = new PostgresData(sql);
await sql`truncate import_batches, movimento_atendimentos, producers, routes, support_points, regions, subregions, supervisors, producer_erasures, app_users, audit_log, app_settings cascade`;
await sql`insert into app_settings (key, value) values ('busca.pagina','8'),('pin.inatividade_min','30'),('pin.erros_max','5'),('pin.bloqueio_min','15')`;
const mk = (n: number, name: string, role: 'admin' | 'consulta') => d.createUser({ telegramId: 9100000 + n, displayName: name, role, status: 'ativo' });
const admin = await mk(1, 'Admin E2E', 'admin');
await mk(2, 'Outro Admin E2E', 'admin');
const consulta = await mk(3, 'Consulta E2E', 'consulta');
const revogado = await mk(4, 'Revogado E2E', 'consulta');
const out = {
  admin: (await d.createPanelSession(admin.id, 3_600_000)).token,
  consulta: (await d.createPanelSession(consulta.id, 3_600_000)).token,
  revogado: (await d.createPanelSession(revogado.id, 3_600_000)).token,
  vencida: (await d.createPanelSession(admin.id, -1000)).token,
  ids: { admin: admin.id, consulta: consulta.id, revogado: revogado.id },
};
await d.setUserStatus(revogado.id, 'revogado'); // derruba a sessão dele
writeFileSync(fileURLToPath(new URL('./.sessions.json', import.meta.url)), JSON.stringify(out));
console.log('sessões gravadas em e2e/.sessions.json');
await sql.end();
