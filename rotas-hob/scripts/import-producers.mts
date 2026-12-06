// Importa KMLs de produtor (arquivos .kml soltos ou uma pasta) para o banco, como um lote.
// Uso: DATABASE_URL=... npx tsx scripts/import-producers.mts <pasta-ou-arquivos...> [--data-dos-dados 2026-12-06]
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import postgres from 'postgres';
import { parseProducerKml } from '../src/lib/kml/producer';
import { applyProducers } from '../src/lib/import/producers';
import type { ProducerInput } from '../src/lib/data/types';

const args = process.argv.slice(2);
const di = args.indexOf('--data-dos-dados');
const dataAsOf = di >= 0 ? new Date(`${args[di + 1]}T00:00:00-03:00`) : new Date();
const inputs = di >= 0 ? args.filter((_, i) => i !== di && i !== di + 1) : args;
if (!inputs.length || Number.isNaN(dataAsOf.getTime())) {
  console.error('uso: import-producers <pasta|arquivo.kml>... [--data-dos-dados AAAA-MM-DD]');
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL ausente'); process.exit(1); }

const files: string[] = [];
for (const a of inputs) {
  if (statSync(a).isDirectory()) files.push(...readdirSync(a).filter((f) => f.toLowerCase().endsWith('.kml')).sort().map((f) => join(a, f)));
  else files.push(a);
}
const hash = createHash('sha256');
let size = 0;
const producers: ProducerInput[] = [];
let skipped = 0;
for (const f of files) {
  const xml = readFileSync(f, 'utf8');
  hash.update(basename(f)).update(xml);
  size += xml.length;
  const r = parseProducerKml(xml);
  producers.push(...r.producers);
  skipped += r.skipped.length;
}
const sql = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
try {
  const res = await applyProducers(sql, producers, {
    filename: files.length === 1 ? basename(files[0]!) : `${files.length} arquivos KML`,
    sha256: hash.digest('hex'), sizeBytes: Math.max(size, 1), fileCount: files.length, dataAsOf,
  });
  console.log(`${files.length} arquivo(s), ${skipped} placemark(s) ignorado(s)`);
  console.log(res);
} catch (e) {
  console.error('falhou:', (e as Error).message);
  process.exitCode = 1;
} finally {
  await sql.end();
}
