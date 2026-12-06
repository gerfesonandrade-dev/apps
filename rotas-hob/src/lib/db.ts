import postgres from 'postgres';

const g = globalThis as unknown as { __hobSql?: postgres.Sql };

/**
 * Conexão única com o Postgres (DATABASE_URL). `prepare: false` porque o Supabase atende
 * pelo pooler em modo transação, que não aceita comando preparado. Números grandes
 * (bigint) e numeric voltam como texto; a conversão é feita na camada de dados.
 */
export function getSql(url = process.env.DATABASE_URL): postgres.Sql {
  if (g.__hobSql) return g.__hobSql;
  if (!url) throw new Error('DATABASE_URL ausente');
  g.__hobSql = postgres(url, { max: 5, prepare: false, idle_timeout: 20, connect_timeout: 10 });
  return g.__hobSql;
}
