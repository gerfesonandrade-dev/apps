import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProducerKml } from '../kml/producer';
import { MemoryData } from './memory';
import type { DataLayer } from './types';

/**
 * Camada de dados do M0: em memória, com produtores FICTÍCIOS de fixtures/.
 * O /replica-backend troca por Postgres mantendo este mesmo contrato (DataLayer).
 * Em produção ela só liga com HOB_ALLOW_FAKE_DATA=1, para ninguém publicar o bot
 * achando que está falando com a base real.
 */
const g = globalThis as unknown as { __hobData?: DataLayer };

export function getData(): DataLayer {
  if (g.__hobData) return g.__hobData;
  if (process.env.NODE_ENV === 'production' && process.env.HOB_ALLOW_FAKE_DATA !== '1') {
    throw new Error('Camada de dados real ainda não configurada (defina HOB_ALLOW_FAKE_DATA=1 só para teste).');
  }
  const data = new MemoryData({ dataAsOf: new Date().toISOString() });
  const dir = join(process.cwd(), 'fixtures', 'producers');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.kml')).sort()) {
    data.loadProducers(parseProducerKml(readFileSync(join(dir, f), 'utf8')).producers);
  }
  g.__hobData = data;
  return data;
}
