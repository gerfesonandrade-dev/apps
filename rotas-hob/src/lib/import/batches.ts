// Fluxo de um envio do painel: enviar → conferir → aplicar (ou descartar).
//  - createRouteBatch: lê o arquivo, compara com o que está vigente e grava o resultado (status
//    "conferido"). Nada que o bot ou o painel mostram muda até alguém aplicar.
//  - applyBatch: relê o arquivo guardado e aplica numa transação só; depois apaga o arquivo.
//  - discardBatch: apaga o envio que ainda não foi aplicado.
// Tudo roda no servidor, com a conexão de serviço; quem chama já conferiu que o usuário é admin.
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import type { ParseIssue } from '../data/types';
import { parseProducerKml } from '../kml/producer';
import { parseRoutesKml } from '../kml/routes';
import { ProducerCsvError, parseProducerCsv, sanitizeProducerCsv } from './producer-csv';
import { applyMovimentoTx } from './movimento';
import { applyProducersTx, planProducers } from './producers';
import { applyRoutes, planRoutes, type ChangeRow } from './routes';
import { unpackUpload, UploadError, type UnpackedKml } from './upload';

type Sql = postgres.Sql;
type Row = Record<string, any>;

export { BatchError, type BatchErrorCode } from './batch-error';
import { BatchError } from './batch-error';

export type BatchStatus = 'enviado' | 'conferindo' | 'conferido' | 'aplicado' | 'arquivado' | 'falhou';

export interface BatchView {
  id: string;
  kind: 'produtores' | 'rotas' | 'misto' | 'movimento';
  status: BatchStatus;
  filename: string;
  sizeBytes: number;
  fileCount?: number;
  createdAt: string;
  appliedAt?: string;
  summary: Record<string, any>;
  issues: { erro: number; aviso: number; info: number };
}

const toBatch = (r: Row): BatchView => ({
  id: r.id,
  kind: r.kind,
  status: r.status,
  filename: r.original_filename,
  sizeBytes: Number(r.size_bytes),
  ...(r.file_count !== null ? { fileCount: Number(r.file_count) } : {}),
  createdAt: new Date(r.created_at).toISOString(),
  ...(r.applied_at ? { appliedAt: new Date(r.applied_at).toISOString() } : {}),
  summary: r.summary ?? {},
  issues: { erro: Number(r.n_erro ?? 0), aviso: Number(r.n_aviso ?? 0), info: Number(r.n_info ?? 0) },
});

const BATCH_SELECT = (sql: Sql) => sql`
  select b.*,
    (select count(*) from import_issues i where i.batch_id = b.id and i.severity = 'erro')  as n_erro,
    (select count(*) from import_issues i where i.batch_id = b.id and i.severity = 'aviso') as n_aviso,
    (select count(*) from import_issues i where i.batch_id = b.id and i.severity = 'info')  as n_info
  from import_batches b`;

export async function listBatches(sql: Sql, limit = 20): Promise<BatchView[]> {
  const rows = await sql<Row[]>`${BATCH_SELECT(sql)} order by b.created_at desc limit ${limit}`;
  return rows.map(toBatch);
}

const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export interface BatchDetail extends BatchView {
  issueList: { severity: 'erro' | 'aviso' | 'info'; code: string; message: string; ref?: string }[];
  changeList: { entity: string; ref: string; change: string; before?: unknown; after?: unknown }[];
  changeTotals: Record<string, number>;
}

export async function getBatch(sql: Sql, id: string): Promise<BatchDetail | null> {
  if (!isUuid(id)) return null;
  const [b] = await sql<Row[]>`${BATCH_SELECT(sql)} where b.id = ${id}`;
  if (!b) return null;
  const issues = await sql<Row[]>`
    select severity, code, message, ref from import_issues where batch_id = ${id}
    order by case severity when 'erro' then 0 when 'aviso' then 1 else 2 end, created_at, code, ref nulls last limit 500`;
  const changes = await sql<Row[]>`
    select entity, ref, change, before, after from import_changes where batch_id = ${id}
    order by entity, case change when 'novo' then 0 when 'alterado' then 1 else 2 end, ref limit 500`;
  const totals = await sql<Row[]>`select entity || ':' || change as k, count(*) as n from import_changes where batch_id = ${id} group by 1`;
  return {
    ...toBatch(b),
    issueList: issues.map((i) => ({ severity: i.severity, code: i.code, message: i.message, ...(i.ref ? { ref: i.ref } : {}) })),
    changeList: changes.map((c) => ({ entity: c.entity, ref: c.ref, change: c.change, before: c.before ?? undefined, after: c.after ?? undefined })),
    changeTotals: Object.fromEntries(totals.map((t) => [t.k, Number(t.n)])),
  };
}

const CPF = /CPF\s*:\s*(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})/;

async function insertIssuesAndChanges(tx: Sql, batchId: string, issues: ParseIssue[], changes: ChangeRow[]): Promise<void> {
  if (issues.length) {
    await tx`insert into import_issues ${tx(issues.map((i) => ({ batch_id: batchId, severity: i.severity, code: i.code, message: i.message, ref: i.ref ?? null })), 'batch_id', 'severity', 'code', 'message', 'ref')}`;
  }
  if (changes.length) {
    await tx`insert into import_changes ${tx(changes.map((c) => ({
      batch_id: batchId, entity: c.entity, ref: c.ref, change: c.change,
      before: c.before ? tx.json(c.before as never) : null, after: c.after ? tx.json(c.after as never) : null,
    })), 'batch_id', 'entity', 'ref', 'change', 'before', 'after')}`;
  }
}

export interface BatchInput {
  filename: string;
  kmls: UnpackedKml[];
  /** o conteúdo enviado (já descomprimido): é dele o hash que evita aplicar o mesmo arquivo duas vezes */
  raw: Uint8Array;
  /** cadastro de produtores em CSV (texto), quando o envio é um CSV; então `kmls` vem vazio */
  csv?: string;
  uploadedBy: string | null;
  /** data dos dados (só para produtores; o arquivo não traz). Padrão: agora. */
  dataAsOf?: Date;
}

/**
 * Lê e confere um envio. Se o arquivo tem rotas, é um envio de rotas; senão, se tem produtores,
 * é de produtores (um KML de rotas também tem pontos, por isso rotas são testadas primeiro).
 * Devolve o id do lote "conferido".
 */
export async function createBatch(sql: Sql, input: BatchInput): Promise<{ id: string }> {
  const sha = createHash('sha256').update(input.raw).digest('hex');
  const [dup] = await sql<Row[]>`select id, status from import_batches where sha256 = ${sha} and status in ('conferido','aplicado')`;
  if (dup) {
    throw new BatchError(dup.status === 'aplicado' ? 'Este arquivo já foi aplicado antes.' : 'Este arquivo já foi enviado e está esperando conferência.', 'duplicado', dup.id);
  }

  if (input.csv !== undefined) return createProducersCsvBatch(sql, input, sha);

  let parsed;
  try {
    parsed = parseRoutesKml(input.kmls.map((k) => k.xml));
  } catch (e) {
    throw new UploadError(`O KML não pôde ser lido: ${(e as Error).message}`);
  }
  if (!parsed.routes.length) return createProducersBatch(sql, input, sha);

  const plan = await planRoutes(sql, parsed.routes);
  const issues: ParseIssue[] = [...parsed.issues, ...plan.issues];
  if (input.kmls.some((k) => CPF.test(k.xml))) {
    issues.push({
      severity: 'info', code: 'CPF_NO_KML',
      message: 'O arquivo de rotas traz CPF nas descrições dos produtores. O CPF é removido do KML guardado (e do download) e não é lido nem usado em nenhuma outra parte.',
    });
  }
  const count = (s: ParseIssue['severity']) => issues.filter((i) => i.severity === s).length;
  const summary = { ...plan.summary, avisos: count('aviso'), erros: count('erro') };

  return sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`
      insert into import_batches (kind, status, original_filename, storage_path, sha256, size_bytes, file_count, summary, uploaded_by)
      values ('rotas', 'conferido', ${input.filename}, 'db:import_files', ${sha}, ${Math.max(input.raw.length, 1)}, ${input.kmls.length}, ${tx.json(summary as never)}, ${input.uploadedBy})
      returning id`;
    const id: string = b!.id;
    await tx`insert into import_files (batch_id, content) values (${id}, ${Buffer.from(input.raw)})`;
    await insertIssuesAndChanges(tx as unknown as Sql, id, issues, plan.changes);
    await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${input.uploadedBy}, 'importacao.conferir', 'import_batches', ${id}, ${tx.json(summary as never)})`;
    return { id };
  }) as Promise<{ id: string }>;
}

async function createProducersBatch(sql: Sql, input: BatchInput, sha: string): Promise<{ id: string }> {
  const producers: ReturnType<typeof parseProducerKml>['producers'] = [];
  let ignorados = 0;
  try {
    for (const k of input.kmls) {
      const r = parseProducerKml(k.xml);
      producers.push(...r.producers);
      ignorados += r.skipped.length;
    }
  } catch (e) {
    throw new UploadError(`O KML não pôde ser lido: ${(e as Error).message}`);
  }
  if (!producers.length) {
    throw new UploadError(
      'Não encontrei rotas nem produtores neste arquivo. Rota é uma pasta com o nome começando pelo código (por exemplo "55001 D - …"); produtor é um ponto com o nome "CÓDIGO - NOME".',
    );
  }
  const dataAsOf = input.dataAsOf ?? new Date();
  const plan = await planProducers(sql, producers, ignorados);
  const count = (s: ParseIssue['severity']) => plan.issues.filter((i) => i.severity === s).length;
  const summary = { ...plan.summary, dataAsOf: dataAsOf.toISOString(), avisos: count('aviso'), erros: count('erro') };

  return sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`
      insert into import_batches (kind, status, original_filename, storage_path, sha256, size_bytes, file_count, summary, uploaded_by)
      values ('produtores', 'conferido', ${input.filename}, 'db:import_files', ${sha}, ${Math.max(input.raw.length, 1)}, ${input.kmls.length}, ${tx.json(summary as never)}, ${input.uploadedBy})
      returning id`;
    const id: string = b!.id;
    await tx`insert into import_files (batch_id, content) values (${id}, ${Buffer.from(input.raw)})`;
    await insertIssuesAndChanges(tx as unknown as Sql, id, plan.issues, plan.changes);
    await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${input.uploadedBy}, 'importacao.conferir', 'import_batches', ${id}, ${tx.json(summary as never)})`;
    return { id };
  }) as Promise<{ id: string }>;
}

/**
 * Cadastro de produtores em CSV. O arquivo enviado traz CPF, RG, e-mail, telefone etc.; o que fica
 * guardado até a aplicação é só a versão sem essas colunas (e só dos centros atendidos).
 */
async function createProducersCsvBatch(sql: Sql, input: BatchInput, sha: string): Promise<{ id: string }> {
  let result: ReturnType<typeof parseProducerCsv>;
  let kept: string;
  try {
    result = parseProducerCsv(input.csv!);
    kept = sanitizeProducerCsv(input.csv!, result.centers);
  } catch (e) {
    if (e instanceof ProducerCsvError) throw new UploadError(e.message);
    throw e;
  }
  if (!result.producers.length) {
    throw new UploadError('O CSV não tem nenhum produtor aproveitável (confira os centros, as coordenadas e a coluna "Propriedade").');
  }
  const notes: ParseIssue[] = [];
  const outros = Object.entries(result.skipped.outrosCentros);
  if (outros.length) {
    const n = outros.reduce((a, [, c]) => a + c, 0);
    notes.push({
      severity: 'info', code: 'OUTRO_CENTRO',
      message: `${n} produtor(es) de outros centros foram deixados de fora (${outros.map(([c, k]) => `${c}: ${k}`).join(', ')}). Centros atendidos: ${result.centers.join(', ')}.`,
    });
  }
  if (result.skipped.semCoordenada) {
    notes.push({ severity: 'aviso', code: 'SEM_COORDENADA', message: `${result.skipped.semCoordenada} produtor(es) ficaram de fora por não terem latitude e longitude no cadastro.` });
  }
  if (result.skipped.codigoInvalido) {
    notes.push({ severity: 'aviso', code: 'CODIGO_INVALIDO', message: `${result.skipped.codigoInvalido} linha(s) ficaram de fora: "Propriedade" ou "Nome Produtor" ausente ou fora do formato.` });
  }
  notes.push({
    severity: 'info', code: 'CSV_SEM_DADOS_PESSOAIS',
    message: 'CPF, RG, e-mail, telefone, data de nascimento e as demais colunas pessoais ou financeiras do CSV não são lidos nem guardados.',
  });

  const dataAsOf = input.dataAsOf ?? new Date();
  const plan = await planProducers(sql, result.producers, 0, notes);
  const count = (s: ParseIssue['severity']) => plan.issues.filter((i) => i.severity === s).length;
  const summary = { ...plan.summary, dataAsOf: dataAsOf.toISOString(), avisos: count('aviso'), erros: count('erro') };
  const stored = Buffer.from(kept, 'utf8');

  return sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`
      insert into import_batches (kind, status, original_filename, storage_path, sha256, size_bytes, file_count, summary, uploaded_by)
      values ('produtores', 'conferido', ${input.filename}, 'db:import_files', ${sha}, ${Math.max(input.raw.length, 1)}, 1, ${tx.json(summary as never)}, ${input.uploadedBy})
      returning id`;
    const id: string = b!.id;
    await tx`insert into import_files (batch_id, content) values (${id}, ${stored})`;
    await insertIssuesAndChanges(tx as unknown as Sql, id, plan.issues, plan.changes);
    await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${input.uploadedBy}, 'importacao.conferir', 'import_batches', ${id}, ${tx.json(summary as never)})`;
    return { id };
  }) as Promise<{ id: string }>;
}

/** Nome antigo, de quando só havia envio de rotas. */
export const createRouteBatch = createBatch;

/** Aplica um lote conferido. Tudo ou nada: se algo falha, nada muda. */
export async function applyBatch(sql: Sql, id: string, actorId: string | null): Promise<Record<string, number>> {
  if (!isUuid(id)) throw new BatchError('Envio não encontrado.', 'nao_encontrado');
  return sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`select id, status, kind, original_filename, summary from import_batches where id = ${id} for update`;
    if (!b) throw new BatchError('Envio não encontrado.', 'nao_encontrado');
    if (b.status !== 'conferido') throw new BatchError('Só um envio conferido pode ser aplicado.', 'estado', id);
    if (b.kind !== 'rotas' && b.kind !== 'produtores' && b.kind !== 'movimento') throw new BatchError('Este tipo de envio não pode ser aplicado pelo painel.', 'tipo', id);
    const [errs] = await tx<Row[]>`select count(*) as n from import_issues where batch_id = ${id} and severity = 'erro'`;
    if (Number(errs!.n) > 0) throw new BatchError('O envio tem erros que impedem a aplicação.', 'erros', id);
    const [f] = await tx<Row[]>`select content from import_files where batch_id = ${id}`;
    if (!f) throw new BatchError('O arquivo deste envio não está mais guardado. Envie de novo.', 'arquivo', id);

    let res: Record<string, number>;
    if (b.kind === 'movimento') {
      res = await applyMovimentoTx(tx as unknown as Sql, id, f.content);
      await tx`delete from import_files where batch_id = ${id}`;
      await tx`update import_batches set status = 'aplicado', applied_at = now(), storage_purged_at = now(),
        summary = summary || ${tx.json({ aplicado: res } as never)}::jsonb where id = ${id}`;
      await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
        values (${actorId}, 'importacao.aplicar', 'import_batches', ${id}, ${tx.json({ ...res } as never)})`;
      return res;
    }
    const { kmls, csv } = unpackUpload(b.original_filename, f.content);
    if (b.kind === 'rotas') {
      const { routes } = parseRoutesKml(kmls.map((k) => k.xml));
      res = { ...(await applyRoutes(tx as unknown as Sql, id, routes)) };
    } else {
      // o CSV guardado já veio filtrado por centro (centers: [] = sem novo filtro)
      const producers = csv !== undefined ? parseProducerCsv(csv, { centers: [] }).producers : kmls.flatMap((k) => parseProducerKml(k.xml).producers);
      const asOf = new Date(String(b.summary?.dataAsOf ?? ''));
      const { batchId: _omit, ...r } = await applyProducersTx(tx as unknown as Sql, id, producers, {
        dataAsOf: Number.isNaN(asOf.getTime()) ? new Date() : asOf, record: false,
      });
      res = r;
    }

    await tx`delete from import_files where batch_id = ${id}`;
    await tx`update import_batches set status = 'aplicado', applied_at = now(), storage_purged_at = now(),
      summary = summary || ${tx.json({ aplicado: res } as never)}::jsonb where id = ${id}`;
    await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${actorId}, 'importacao.aplicar', 'import_batches', ${id}, ${tx.json({ ...res } as never)})`;
    return res;
  }) as Promise<Record<string, number>>;
}

/** Apaga um envio que ainda não foi aplicado (e o arquivo guardado dele). */
export async function discardBatch(sql: Sql, id: string, actorId: string | null): Promise<void> {
  if (!isUuid(id)) throw new BatchError('Envio não encontrado.', 'nao_encontrado');
  await sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`select status from import_batches where id = ${id} for update`;
    if (!b) throw new BatchError('Envio não encontrado.', 'nao_encontrado');
    if (!['enviado', 'conferido', 'falhou'].includes(b.status)) {
      throw new BatchError('Só um envio que ainda não foi aplicado pode ser descartado.', 'estado', id);
    }
    await tx`delete from import_batches where id = ${id}`;
    await tx`insert into audit_log (actor_id, action, entity, entity_id) values (${actorId}, 'importacao.descartar', 'import_batches', ${id})`;
  });
}

/** Arquivar tira as versões do envio de circulação e volta as anteriores; restaurar desfaz. Nada é apagado. */
async function archiveOrRestore(sql: Sql, id: string, actorId: string | null, fn: 'hob_archive_batch' | 'hob_restore_batch'): Promise<void> {
  if (!isUuid(id)) throw new BatchError('Envio não encontrado.', 'nao_encontrado');
  const [k] = await sql<Row[]>`select kind from import_batches where id = ${id}`;
  if (k?.kind === 'movimento') {
    throw new BatchError('O movimento não se arquiva: ele é por atendimento, e o mesmo período enviado de novo atualiza os registros. Para tirar um produtor, use "Apagar a pedido" na ficha dele.', 'tipo', id);
  }
  try {
    await sql`select ${sql(fn)}(${id}, ${actorId})`;
  } catch (e) {
    // as funções do banco recusam estado errado com texto em português ("só lote aplicado pode ser arquivado…")
    if ((e as { code?: string }).code === 'P0001') throw new BatchError((e as Error).message, 'estado', id);
    throw e;
  }
}
export const archiveBatch = (sql: Sql, id: string, actorId: string | null) => archiveOrRestore(sql, id, actorId, 'hob_archive_batch');
export const restoreBatch = (sql: Sql, id: string, actorId: string | null) => archiveOrRestore(sql, id, actorId, 'hob_restore_batch');
