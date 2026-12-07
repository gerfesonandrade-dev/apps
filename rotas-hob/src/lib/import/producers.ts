import type postgres from 'postgres';
import type { ParseIssue, ProducerInput, Supervisor } from '../data/types';
import type { ChangeRow } from './routes';

type Sql = postgres.Sql;
type Row = Record<string, any>;

export interface ApplyOptions {
  filename: string;
  sha256: string;
  sizeBytes: number;
  fileCount: number;
  /** data do arquivo-fonte, mostrada ao usuário como "Dados de …" */
  dataAsOf: Date;
  uploadedBy?: string | null;
}

export interface ApplyResult {
  batchId: string;
  created: number;
  updated: number;
  unchanged: number;
  newLocations: number;
  invalidLocations: number;
  skippedErased: number;
}

/** Mesma regra para conferir e aplicar: o que conta como "alterado". */
function changed(before: Row, p: ProducerInput): boolean {
  return (
    before.name !== p.name || (before.address ?? undefined) !== p.address ||
    (before.city ?? undefined) !== p.city || (before.collection_kind ?? undefined) !== p.collectionKind ||
    (before.active ?? true) !== (p.active ?? true)
  );
}

export interface ProducersPlan {
  summary: { produtores: number; novos: number; alterados: number; iguais: number; coordenadasNovas: number; coordenadasInvalidas: number; apagadosLgpd: number; ignorados: number; inativos: number };
  issues: ParseIssue[];
  changes: ChangeRow[];
}

/** Quantas linhas de import_changes um lote de produtores guarda (a contagem total vai no resumo). */
const MAX_DETAIL_CHANGES = 1000;

/**
 * Compara o envio com a base. Só lê: nada é gravado. Percorre na mesma ordem e com as mesmas
 * regras do apply (mesmo código repetido acumula coordenadas), então os números batem.
 */
export async function planProducers(sql: Sql, inputs: ProducerInput[], ignorados: number, notes: ParseIssue[] = []): Promise<ProducersPlan> {
  const codes = [...new Set(inputs.map((p) => p.code))];
  const state = new Map<string, Row>();
  const locs = new Set<string>();
  const erased = new Set<string>();
  if (codes.length) {
    for (const r of await sql<Row[]>`select code, name, address, city, collection_kind, active from producers where code in ${sql(codes)}`) {
      state.set(r.code as string, r);
    }
    for (const r of await sql<Row[]>`
      select p.code, l.lat, l.lon from producer_locations l join producers p on p.id = l.producer_id
      where p.code in ${sql(codes)}`) {
      locs.add(`${r.code}|${Number(r.lat)}|${Number(r.lon)}`);
    }
    for (const r of await sql<Row[]>`select code from producer_erasures where code in ${sql(codes)}`) erased.add(r.code as string);
  }

  const sum = { produtores: codes.length, novos: 0, alterados: 0, iguais: 0, coordenadasNovas: 0, coordenadasInvalidas: 0, apagadosLgpd: 0, ignorados, inativos: 0 };
  const issues: ParseIssue[] = [...notes];
  const changes: ChangeRow[] = [];
  const seenInvalid = new Set<string>();
  const counted = new Set<string>(); // novos/alterados/iguais contam cada código uma vez (o repetido só traz coordenada)
  for (const p of inputs) {
    if (erased.has(p.code)) {
      if (!counted.has(p.code)) sum.apagadosLgpd += 1;
      counted.add(p.code);
      continue;
    }
    const before = state.get(p.code);
    const first = !counted.has(p.code);
    counted.add(p.code);
    if (!before) {
      sum.novos += 1;
      if (changes.length < MAX_DETAIL_CHANGES) changes.push({ entity: 'produtor', ref: p.code, change: 'novo', after: { name: p.name, city: p.city ?? null } });
    } else if (!first) {
      // mesmo código de novo no arquivo: só pode trazer outra coordenada
    } else if (changed(before, p)) {
      sum.alterados += 1;
      if (changes.length < MAX_DETAIL_CHANGES) {
        changes.push({
          entity: 'produtor', ref: p.code, change: 'alterado',
          before: { name: before.name, city: before.city ?? null },
          after: { name: p.name, city: p.city ?? null },
        });
      }
    } else {
      sum.iguais += 1;
    }
    if (first && p.active === false) sum.inativos += 1;
    state.set(p.code, { code: p.code, name: p.name, address: p.address ?? null, city: p.city ?? null, collection_kind: p.collectionKind ?? null, active: p.active ?? true });

    const key = `${p.code}|${p.location.lat}|${p.location.lon}`;
    if (!locs.has(key)) {
      locs.add(key);
      sum.coordenadasNovas += 1;
      if (!p.location.valid) {
        sum.coordenadasInvalidas += 1;
        if (!seenInvalid.has(p.code)) {
          seenInvalid.add(p.code);
          issues.push({
            severity: 'aviso', code: 'LAT_INVALIDA', ref: p.code,
            message: `Coordenada fora da faixa (lat ${p.location.lat}, lon ${p.location.lon}). Gravada como veio e ignorada no mapa e na busca por proximidade.`,
          });
        }
      }
    }
  }
  if (sum.apagadosLgpd) {
    issues.push({ severity: 'info', code: 'APAGADO_LGPD', message: `${sum.apagadosLgpd} produtor(es) serão pulados: constam na lista de apagados a pedido do titular.` });
  }
  if (ignorados) {
    issues.push({ severity: 'info', code: 'PLACEMARK_IGNORADO', message: `${ignorados} ponto(s) do arquivo foram ignorados: nome fora do formato "CÓDIGO - NOME" ou coordenada ilegível.` });
  }
  return { summary: sum, issues, changes };
}

/**
 * Grava os produtores no banco, dentro da transação de quem chama, para o lote `batchId`:
 * - mesmo código acumula coordenadas diferentes; nenhuma é corrigida (inválida fica marcada);
 * - código na lista de apagados (LGPD) é pulado;
 * - o retrato do lote é gravado (hob_snapshot_producers) para arquivar/restaurar depois;
 * - CPF nunca chega aqui: o parser já o descarta.
 * `record` grava também as mudanças e avisos (o script faz; o painel já gravou na conferência).
 */
export async function applyProducersTx(
  tx: Sql, batchId: string, inputs: ProducerInput[], o: { dataAsOf: Date; record: boolean },
): Promise<ApplyResult> {
  const erased = new Set((await tx<Row[]>`select code from producer_erasures`).map((r) => r.code as string));
  const res: ApplyResult = { batchId, created: 0, updated: 0, unchanged: 0, newLocations: 0, invalidLocations: 0, skippedErased: 0 };

  const regionIds = new Map<string, string>();
  const subIds = new Map<string, string>();
  const supIds = new Map<string, string>();
  const region = async (code?: string, name?: string) => {
    if (!code) return null;
    if (!regionIds.has(code)) {
      const [r] = await tx<Row[]>`
        insert into regions (code, name) values (${code}, ${name ?? code})
        on conflict (code) do update set name = excluded.name returning id`;
      regionIds.set(code, r!.id);
    }
    return regionIds.get(code)!;
  };
  const subregion = async (code: string | undefined, name: string | undefined, regionId: string | null) => {
    if (!code) return null;
    if (!subIds.has(code)) {
      const [r] = await tx<Row[]>`
        insert into subregions (code, name, region_id) values (${code}, ${name ?? code}, ${regionId})
        on conflict (code) do update set name = excluded.name, region_id = excluded.region_id returning id`;
      subIds.set(code, r!.id);
    }
    return subIds.get(code)!;
  };
  const supervisor = async (kind: 'campo' | 'qualidade', s?: Supervisor) => {
    if (!s) return null;
    const code = s.code ?? s.name;
    const key = `${kind}:${code}`;
    if (!supIds.has(key)) {
      const [r] = await tx<Row[]>`
        insert into supervisors (kind, code, login, name) values (${kind}, ${code}, ${s.login ?? null}, ${s.name})
        on conflict (kind, code) do update set login = excluded.login, name = excluded.name returning id`;
      supIds.set(key, r!.id);
    }
    return supIds.get(key)!;
  };

  const seenInvalid = new Set<string>();
  for (const p of inputs) {
    if (erased.has(p.code)) {
      res.skippedErased += 1;
      continue;
    }
    const regionId = await region(p.regionCode, p.regionName);
    const subId = await subregion(p.subregionCode, p.subregionName, regionId);
    const fsId = await supervisor('campo', p.fieldSupervisor);
    const qsId = await supervisor('qualidade', p.qualitySupervisor);

    const [before] = await tx<Row[]>`select id, name, address, city, collection_kind, supplier_code, active from producers where code = ${p.code}`;
    const [row] = await tx<Row[]>`
      insert into producers (code, supplier_code, name, address, city, collection_kind, region_id, subregion_id,
        field_supervisor_id, quality_supervisor_id, tank_capacity_l, avg_volume_l, planned_volume_l,
        last_service_at, last_service_kind, last_service_liters, has_key, lgpd_form_answered, attrs,
        data_as_of, last_batch_id, active)
      values (${p.code}, ${p.supplierCode ?? null}, ${p.name}, ${p.address ?? null}, ${p.city ?? null}, ${p.collectionKind ?? null},
        ${regionId}, ${subId}, ${fsId}, ${qsId}, ${p.tankCapacityL ?? null}, ${p.avgVolumeL ?? null}, ${p.plannedVolumeL ?? null},
        ${p.lastServiceAt ? new Date(p.lastServiceAt) : null}, ${p.lastServiceKind ?? null}, ${p.lastServiceLiters ?? null},
        ${p.hasKey ?? null}, ${p.lgpdFormAnswered ?? null}, ${tx.json(p.attrs as never)}, ${o.dataAsOf}, ${batchId}, ${p.active ?? true})
      on conflict (code) do update set
        supplier_code = excluded.supplier_code, name = excluded.name, address = excluded.address, city = excluded.city,
        collection_kind = excluded.collection_kind, region_id = excluded.region_id, subregion_id = excluded.subregion_id,
        field_supervisor_id = excluded.field_supervisor_id, quality_supervisor_id = excluded.quality_supervisor_id,
        tank_capacity_l = excluded.tank_capacity_l, avg_volume_l = excluded.avg_volume_l, planned_volume_l = excluded.planned_volume_l,
        last_service_at = excluded.last_service_at, last_service_kind = excluded.last_service_kind,
        last_service_liters = excluded.last_service_liters, has_key = excluded.has_key,
        lgpd_form_answered = excluded.lgpd_form_answered, attrs = excluded.attrs,
        data_as_of = excluded.data_as_of, last_batch_id = excluded.last_batch_id, active = excluded.active
      returning id`;
    const producerId: string = row!.id;

    if (!before) {
      res.created += 1;
      if (o.record) await tx`insert into import_changes (batch_id, entity, ref, change, after) values (${batchId}, 'produtor', ${p.code}, 'novo', ${tx.json({ name: p.name } as never)})`;
    } else if (
      before.name !== p.name || (before.address ?? undefined) !== p.address ||
      (before.city ?? undefined) !== p.city || (before.collection_kind ?? undefined) !== p.collectionKind ||
      (before.active ?? true) !== (p.active ?? true)
    ) {
      res.updated += 1;
      if (o.record) await tx`insert into import_changes (batch_id, entity, ref, change, before, after) values (${batchId}, 'produtor', ${p.code}, 'alterado',
        ${tx.json({ name: before.name, address: before.address, city: before.city, collectionKind: before.collection_kind } as never)},
        ${tx.json({ name: p.name, address: p.address ?? null, city: p.city ?? null, collectionKind: p.collectionKind ?? null } as never)})`;
    } else {
      res.unchanged += 1;
    }

    const loc = await tx<Row[]>`
      insert into producer_locations (producer_id, lat, lon, source, batch_id)
      values (${producerId}, ${p.location.lat}, ${p.location.lon}, ${p.origin === 'csv' ? 'produtor_csv' : 'produtor_kml'}, ${batchId})
      on conflict (producer_id, lat, lon) do nothing returning id`;
    if (loc.length) {
      res.newLocations += 1;
      if (!p.location.valid) {
        res.invalidLocations += 1;
        if (!seenInvalid.has(p.code)) {
          seenInvalid.add(p.code);
          if (o.record) await tx`insert into import_issues (batch_id, severity, code, message, ref)
            values (${batchId}, 'aviso', 'LAT_INVALIDA', ${`Coordenada fora da faixa (lat ${p.location.lat}, lon ${p.location.lon}). Gravada como veio e ignorada no mapa e na busca por proximidade.`}, ${p.code})`;
        }
      }
    }
  }
  if (o.record && res.skippedErased) {
    await tx`insert into import_issues (batch_id, severity, code, message)
      values (${batchId}, 'info', 'APAGADO_LGPD', ${`${res.skippedErased} produtor(es) pulados: constam na lista de apagados a pedido do titular.`})`;
  }
  await tx`select hob_snapshot_producers(${batchId})`;
  return res;
}

/**
 * Aplica produtores no banco como UM lote já aplicado (script de importação e testes), numa
 * transação. Reenviar o mesmo arquivo (mesmo sha256) é recusado com erro claro, não duplica.
 */
export async function applyProducers(sql: Sql, inputs: ProducerInput[], o: ApplyOptions): Promise<ApplyResult> {
  const dup = await sql<Row[]>`select id from import_batches where sha256 = ${o.sha256} and status in ('conferido','aplicado')`;
  if (dup.length) throw new Error('Este arquivo já foi aplicado antes (mesmo conteúdo).');

  return (await sql.begin(async (tx) => {
    const [b] = await tx<Row[]>`
      insert into import_batches (kind, status, original_filename, storage_path, sha256, size_bytes, file_count, uploaded_by, applied_at)
      values ('produtores', 'aplicado', ${o.filename}, ${'local:' + o.filename}, ${o.sha256}, ${o.sizeBytes}, ${o.fileCount}, ${o.uploadedBy ?? null}, now())
      returning id`;
    const batchId: string = b!.id;
    const res = await applyProducersTx(tx as unknown as Sql, batchId, inputs, { dataAsOf: o.dataAsOf, record: true });
    await tx`update import_batches set summary = ${tx.json({ ...res } as never)} where id = ${batchId}`;
    await tx`insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${o.uploadedBy ?? null}, 'importacao.aplicar', 'import_batches', ${batchId}, ${tx.json({ ...res } as never)})`;
    return res;
  })) as ApplyResult;
}
