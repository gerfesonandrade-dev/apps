import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProducerKml } from '@/lib/kml/producer';
import { MemoryData } from '@/lib/data/memory';

export const FIXTURES = join(__dirname, '..', 'fixtures', 'producers');
export const ROUTES_FIXTURE = readFileSync(join(__dirname, '..', 'fixtures', 'routes', 'rotas_exemplo.kml'), 'utf8');

export function loadFixtureProducers() {
  return readdirSync(FIXTURES)
    .filter((f) => f.endsWith('.kml'))
    .sort()
    .flatMap((f) => parseProducerKml(readFileSync(join(FIXTURES, f), 'utf8')).producers);
}

export function seededData(opts: ConstructorParameters<typeof MemoryData>[0] = {}) {
  const data = new MemoryData({ dataAsOf: '2026-12-05T16:27:00.000Z', ...opts });
  data.loadProducers(loadFixtureProducers());
  return data;
}
