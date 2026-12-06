import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getSql } from '../db';
import { parseProducerKml } from '../kml/producer';
import { parseRoutesKml } from '../kml/routes';
import { MemoryData } from './memory';
import { PostgresData } from './postgres';
import type { DataLayer } from './types';

/**
 * Camada de dados. Com DATABASE_URL, é o Postgres. Sem ela, em desenvolvimento, é a de memória
 * com produtores FICTÍCIOS de fixtures/. Em produção a de memória só liga com HOB_ALLOW_FAKE_DATA=1,
 * para ninguém publicar o bot achando que está falando com a base real.
 */
const g = globalThis as unknown as { __hobData?: DataLayer };

export function getData(): DataLayer {
  if (g.__hobData) return g.__hobData;
  if (process.env.DATABASE_URL) {
    g.__hobData = new PostgresData(getSql());
    return g.__hobData;
  }
  if (process.env.NODE_ENV === 'production' && process.env.HOB_ALLOW_FAKE_DATA !== '1') {
    throw new Error('DATABASE_URL ausente. Para teste com dados de exemplo, defina HOB_ALLOW_FAKE_DATA=1.');
  }
  const data = new MemoryData({ dataAsOf: new Date().toISOString() });
  const dir = join(process.cwd(), 'fixtures', 'producers');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.kml')).sort()) {
    data.loadProducers(parseProducerKml(readFileSync(join(dir, f), 'utf8')).producers);
  }
  const routesDir = join(process.cwd(), 'fixtures', 'routes');
  for (const f of readdirSync(routesDir).filter((x) => x.endsWith('.kml')).sort()) {
    data.loadRoutes(parseRoutesKml(readFileSync(join(routesDir, f), 'utf8')).routes);
  }
  g.__hobData = data;
  return data;
}
