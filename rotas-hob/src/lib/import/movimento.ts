// Movimento (coleta / pré coleta / não coleta) vindo da planilha "Base de Dados" do SmartQuestion.
// O navegador lê o .xlsm (src/lib/import/base-dados.ts) e manda só os registros; o servidor revalida
// tudo, mostra o que vai mudar e, ao aplicar, grava por upsert em `movimento_atendimentos`
// (chave = N° Atendimento: reenviar o mesmo período não duplica).
// Fica de fora: observações livres, nome de motorista e qualquer dado de pessoa além do código.
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import type postgres from 'postgres';
import type { ParseIssue } from '../data/types';
import { cleanRecord, MAX_RECORDS, type MovimentoRecord } from './base-dados';
import { defaultCenters } from './producer-csv';
import { BatchError } from './batch-error';
import { UploadError } from './upload';

type Sql = postgres.Sql;
type Row = Record<string, any>;

/** Por quanto tempo o movimento fica guardado (a limpeza diária apaga o que passar disso). */
export const MOVIMENTO_RETENCAO_DIAS = 120;

export interface MovimentoInput {
  filename: string;
  /** registros vindos do navegador, ainda não confiáveis */
  records: unknown[];
  uploadedBy: string | null;
  centers?: string[];
  now?: Date;
}

export interface MovimentoPlan {
  records: MovimentoRecord[];
  summary: Record<string, number | string>;
  issues: ParseIssue[];
}

const day = (s: string) => s.slice(0, 10);

/** Valida, filtra por centro e por retenção, e compara com o que já está guardado. */
export async function planMovimento(sql: Sql, input: Pick<MovimentoInput, 'records' | 'centers' | 'now'>): Promise<MovimentoPlan> {
  const issues: ParseIssue[] = [];
  const centers = input.centers ?? defaultCenters();
  const now = input.now ?? new Date();
  const cutoff = new Date(now.getTime() - MOVIMENTO_RETENCAO_DIAS * 86_400_000).toISOString().slice(0, 10);

  if (!Array.isArray(input.records) || input.records.length === 0) throw new UploadError('A Base de Dados não tem nenhum atendimento.');
  if (input.records.length > MAX_RECORDS) throw new UploadError('Atendimentos demais num envio só. Envie um período menor.');

  const clean = new Map<string, MovimentoRecord>();
  let invalidos = 0; let repetidos = 0;
  for (const raw of input.records) {
    const r = cleanRecord(raw);
    if (!r) { invalidos += 1; continue; }
    if (clean.has(r.id)) repetidos += 1;
    clean.set(r.id, r); // o último vale
  }
  if (invalidos) issues.push({ severity: 'aviso', code: 'REGISTRO_INVALIDO', message: `${invalidos} linha(s) foram ignoradas por terem código, tipo ou data fora do formato.` });
  if (repetidos) issues.push({ severity: 'info', code: 'ATENDIMENTO_REPETIDO', message: `${repetidos} atendimento(s) apareciam mais de uma vez no arquivo; vale a última linha.` });

  let foraCentro = 0; let antigos = 0; let apagados = 0;
  const outros: Record<string, number> = {};
  const codes = new Set<string>();
  for (const r of clean.values()) codes.add(r.code);
  const erased = new Set<string>();
  if (codes.size) for (const x of await sql<Row[]>`select code from producer_erasures where code in ${sql([...codes])}`) erased.add(x.code as string);

  const kept: MovimentoRecord[] = [];
  for (const r of clean.values()) {
    if (r.center && centers.length && !centers.includes(r.center)) { foraCentro += 1; outros[r.center] = (outros[r.center] ?? 0) + 1; continue; }
    if (day(r.start) < cutoff) { antigos += 1; continue; }
    if (erased.has(r.code)) { apagados += 1; continue; }
    kept.push(r);
  }
  if (foraCentro) {
    issues.push({
      severity: 'info', code: 'OUTRO_CENTRO',
      message: `${foraCentro} atendimento(s) de outros centros foram deixados de fora (${Object.entries(outros).sort().map(([c, k]) => `${c}: ${k}`).join(', ')}). Centros atendidos: ${centers.join(', ')}.`,
    });
  }
  if (antigos) issues.push({ severity: 'info', code: 'ANTIGO', message: `${antigos} atendimento(s) com mais de ${MOVIMENTO_RETENCAO_DIAS} dias foram deixados de fora (o movimento só é guardado por esse tempo).` });
  if (apagados) issues.push({ severity: 'info', code: 'APAGADO_LGPD', message: `${apagados} atendimento(s) de produtores apagados a pedido (LGPD) foram pulados.` });
  if (!kept.length) throw new UploadError('Nenhum atendimento do arquivo vale para este painel (confira os centros, o período e os produtores apagados).');

  const ids = kept.map((r) => r.id);
  const existing = new Set<string>();
  for (let i = 0; i < ids.length; i += 5000) {
    for (const x of await sql<Row[]>`select id from movimento_atendimentos where id in ${sql(ids.slice(i, i + 5000))}`) existing.add(x.id as string);
  }
  const keptCodes = [...new Set(kept.map((r) => r.code))];
  const known = new Set<string>();
  for (let i = 0; i < keptCodes.length; i += 5000) {
    for (const x of await sql<Row[]>`select code from producers where code in ${sql(keptCodes.slice(i, i + 5000))}`) known.add(x.code as string);
  }
  const agregadas = keptCodes.filter((c) => c.length < 6);
  const semCadastro = keptCodes.filter((c) => c.length >= 6 && !known.has(c));
  if (agregadas.length) {
    issues.push({
      severity: 'info', code: 'COLETA_AGREGADA',
      message: `${agregadas.length} código(s) curtos (${agregadas.slice(0, 6).join(', ')}${agregadas.length > 6 ? '…' : ''}) são de coleta agregada, não de um produtor só. O movimento é guardado, mas não aparece na ficha de produtor.`,
    });
  }
  if (semCadastro.length) {
    issues.push({
      severity: 'aviso', code: 'SEM_CADASTRO',
      message: `${semCadastro.length} produtor(es) do movimento ainda não estão no cadastro do painel. O movimento é guardado e passa a aparecer quando o produtor for importado.`,
    });
  }

  let coletas = 0; let pre = 0; let nao = 0; let litros = 0; let min = ''; let max = '';
  for (const r of kept) {
    if (r.type === 'coleta') { coletas += 1; litros += r.liters ?? 0; } else if (r.type === 'pre coleta') pre += 1; else nao += 1;
    if (!min || r.start < min) min = r.start;
    if (!max || r.start > max) max = r.start;
  }
  const count = (s: ParseIssue['severity']) => issues.filter((i) => i.severity === s).length;
  const summary = {
    registros: kept.length, coletas, preColetas: pre, naoColetas: nao, litros: Math.round(litros),
    produtores: keptCodes.filter((c) => c.length >= 6).length, novos: kept.length - existing.size, atualizados: existing.size,
    periodoInicio: min, periodoFim: max, avisos: count('aviso'), erros: count('erro'),
  };
  return { records: kept, summary, issues };
}

const STORE_VERSION = 1;

export async function createMovimentoBatch(sql: Sql, input: MovimentoInput): Promise<{ id: string }> {
  const plan = await planMovimento(sql, input);
  // o arquivo guardado até aplicar é só o JSON limpo (sem observação livre nem nome de ninguém)
  const stored = gzipSync(Buffer.from(JSON.stringify({ v: STORE_VERSION, records: plan.records }), 'utf8'));
  const sha = createHash('sha256').update(JSON.stringify(plan.records)).digest('hex');
  const [dup] = await sql<Row[]>`select id, status from import_batches where sha256 = ${sha} and status in ('conferido','aplicado')`;
  if (dup) {
    throw new BatchError(dup.status === 'aplicado' ? 'Este arquivo já foi aplicado antes.' : 'Este arquivo já foi enviado e está esperando conferência.', 'duplicado', dup.id);
  }
  return sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`
      insert into import_batches (kind, status, original_filename, storage_path, sha256, size_bytes, file_count, summary, uploaded_by)
      values ('movimento', 'conferido', ${input.filename}, 'db:import_files', ${sha}, ${Math.max(stored.length, 1)}, 1, ${tx.json(plan.summary as never)}, ${input.uploadedBy})
      returning id`;
    const id: string = b!.id;
    await tx`insert into import_files (batch_id, content) values (${id}, ${stored})`;
    if (plan.issues.length) {
      await tx`insert into import_issues ${tx(plan.issues.map((i) => ({ batch_id: id, severity: i.severity, code: i.code, message: i.message, ref: i.ref ?? null })), 'batch_id', 'severity', 'code', 'message', 'ref')}`;
    }
    await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${input.uploadedBy}, 'importacao.conferir', 'import_batches', ${id}, ${tx.json(plan.summary as never)})`;
    return { id };
  }) as Promise<{ id: string }>;
}

function readStored(content: Uint8Array): MovimentoRecord[] {
  const json = JSON.parse(gunzipSync(content, { maxOutputLength: 200 * 1024 * 1024 }).toString('utf8')) as { v?: number; records?: unknown[] };
  if (json.v !== STORE_VERSION || !Array.isArray(json.records)) throw new Error('arquivo de movimento ilegível');
  return json.records.map(cleanRecord).filter((r): r is MovimentoRecord => !!r);
}

const COLS = ['id', 'producer_code', 'type', 'started_at', 'ended_at', 'route', 'center', 'liters', 'temperature', 'compartment', 'reason',
  'trip', 'carrier_code', 'alarm', 'x_exec', 'y_exec', 'x_reg', 'y_reg', 'batch_id'] as const;

/** Aplica dentro da transação do lote. Devolve contagens. */
export async function applyMovimentoTx(tx: Sql, batchId: string, content: Uint8Array): Promise<Record<string, number>> {
  const all = readStored(content);
  // apagados a pedido entre a conferência e a aplicação também ficam de fora
  const codes = [...new Set(all.map((r) => r.code))];
  const erased = new Set<string>();
  if (codes.length) for (const x of await tx<Row[]>`select code from producer_erasures where code in ${tx(codes)}`) erased.add(x.code as string);
  const records = all.filter((r) => !erased.has(r.code));

  let inseridos = 0;
  for (let i = 0; i < records.length; i += 1000) {
    const chunk = records.slice(i, i + 1000).map((r) => ({
      id: r.id, producer_code: r.code, type: r.type, started_at: r.start, ended_at: r.end, route: r.route ?? null, center: r.center ?? null,
      liters: r.liters ?? null, temperature: r.temperature ?? null, compartment: r.compartment ?? null, reason: r.reason ?? null,
      trip: r.trip ?? null, carrier_code: r.carrierCode ?? null, alarm: r.alarm ?? null,
      x_exec: r.xExec ?? null, y_exec: r.yExec ?? null, x_reg: r.xReg ?? null, y_reg: r.yReg ?? null, batch_id: batchId,
    }));
    const res = await tx<Row[]>`
      insert into movimento_atendimentos ${tx(chunk, ...COLS)}
      on conflict (id) do update set
        producer_code = excluded.producer_code, type = excluded.type, started_at = excluded.started_at, ended_at = excluded.ended_at,
        route = excluded.route, center = excluded.center, liters = excluded.liters, temperature = excluded.temperature,
        compartment = excluded.compartment, reason = excluded.reason, trip = excluded.trip, carrier_code = excluded.carrier_code,
        alarm = excluded.alarm, x_exec = excluded.x_exec, y_exec = excluded.y_exec, x_reg = excluded.x_reg, y_reg = excluded.y_reg,
        batch_id = excluded.batch_id, updated_at = now()
      returning (xmax = 0) as inserted`;
    inseridos += res.filter((r) => r.inserted).length;
  }
  return { registros: records.length, novos: inseridos, atualizados: records.length - inseridos, pulados: all.length - records.length };
}
