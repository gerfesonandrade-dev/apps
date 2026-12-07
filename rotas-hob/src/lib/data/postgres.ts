import { createHash, randomBytes } from 'node:crypto';
import type postgres from 'postgres';
import { sanitizeSetting, SETTING_KEYS, type Settings } from '../settings';
import { diff } from './settings-diff';
import { scrubPendingRoutes } from '../import/erase';
import { supportTokens } from './support';
import { parseProducerName } from '../kml/producer';
import { splitSupportName, supportKind, wrapRouteKml } from '../kml/routes';
import type {
  AppUser, AuditEntry, CallbackToken, Coord, DataLayer, PinState, Producer, ProducerAttendance, ProducerRoute,
  MapPoint, Role, RouteDetail, RouteStopView, RouteSummary, RouteVersionView, SearchResult, Stats, SupportKind, SupportPointView, UserStatus,
} from './types';

type Sql = postgres.Sql;
type Row = Record<string, any>;

const num = (v: unknown): number | undefined => (v === null || v === undefined ? undefined : Number(v));
const str = (v: unknown): string | undefined => (v === null || v === undefined ? undefined : String(v));
const ms = (v: unknown): number | undefined => (v ? new Date(v as string | Date).getTime() : undefined);
const sha256 = (t: string) => createHash('sha256').update(t).digest('hex');

function toUser(r: Row): AppUser {
  return {
    id: r.id,
    telegramId: Number(r.telegram_id),
    handle: str(r.telegram_handle),
    displayName: r.display_name,
    role: r.role,
    status: r.status,
  };
}

/** "LINESTRING(lon lat,lon lat)" → pontos lat/lon. */
function parseLineWkt(wkt: unknown): Coord[] | undefined {
  if (typeof wkt !== 'string') return undefined;
  const m = /^LINESTRING\((.*)\)$/.exec(wkt);
  if (!m || !m[1]) return undefined;
  const out = m[1].split(',').map((pair) => {
    const [lon, lat] = pair.trim().split(' ').map(Number);
    return { lat: lat!, lon: lon!, valid: true };
  });
  return out.length >= 2 && out.every((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon)) ? out : undefined;
}

/** Camada de dados real: Postgres (Supabase). Mesmo contrato do MemoryData. */
export class PostgresData implements DataLayer {
  constructor(private sql: Sql) {}

  // ---- produtores
  async searchProducers(query: string, opts: { limit?: number; offset?: number } = {}): Promise<SearchResult> {
    const limit = Math.min(Math.max(opts.limit ?? 8, 1), 50);
    const offset = Math.max(opts.offset ?? 0, 0);
    const rows = await this.sql<Row[]>`select * from hob_search_producers(${query}, ${limit}, ${offset})`;
    if (rows.length > 0) {
      return { total: Number(rows[0]!.total), items: rows.map((r) => ({ id: r.id, code: r.code, name: r.name })) };
    }
    // página além do fim: o total ainda precisa estar certo para quem pagina
    if (offset > 0) {
      const first = await this.sql<Row[]>`select total from hob_search_producers(${query}, 1, 0)`;
      return { total: first[0] ? Number(first[0].total) : 0, items: [] };
    }
    return { total: 0, items: [] };
  }

  async listProducers(opts: { limit?: number; offset?: number } = {}): Promise<SearchResult> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const offset = Math.max(opts.offset ?? 0, 0);
    const rows = await this.sql<Row[]>`
      select id, code, name, count(*) over () as total from producers where active
      order by name, code limit ${limit} offset ${offset}`;
    if (rows.length > 0) return { total: Number(rows[0]!.total), items: rows.map((r) => ({ id: r.id, code: r.code, name: r.name })) };
    const [c] = await this.sql<Row[]>`select count(*) as n from producers where active`;
    return { total: Number(c!.n), items: [] };
  }

  async getProducer(id: string): Promise<Producer | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.sql<Row[]>`
      select p.*,
             rg.code as region_code, rg.name as region_name,
             sr.code as subregion_code, sr.name as subregion_name,
             fs.code as fs_code, fs.login as fs_login, fs.name as fs_name,
             qs.code as qs_code, qs.login as qs_login, qs.name as qs_name
      from producers p
      left join regions rg on rg.id = p.region_id
      left join subregions sr on sr.id = p.subregion_id
      left join supervisors fs on fs.id = p.field_supervisor_id
      left join supervisors qs on qs.id = p.quality_supervisor_id
      where p.id = ${id}`;
    if (!r) return null;
    const locs = await this.sql<Row[]>`
      select lat::float8 as lat, lon::float8 as lon, is_valid from producer_locations
      where producer_id = ${id} and active order by created_at, id`;
    const locations: Coord[] = locs.map((l) => ({ lat: l.lat, lon: l.lon, valid: l.is_valid }));
    const sup = (code: unknown, login: unknown, name: unknown) =>
      name ? { code: str(code), login: str(login), name: String(name) } : undefined;
    return {
      id: r.id,
      code: r.code,
      supplierCode: str(r.supplier_code),
      name: r.name,
      address: str(r.address),
      city: str(r.city),
      collectionKind: str(r.collection_kind),
      regionCode: str(r.region_code),
      regionName: str(r.region_name),
      subregionCode: str(r.subregion_code),
      subregionName: str(r.subregion_name),
      fieldSupervisor: sup(r.fs_code, r.fs_login, r.fs_name),
      qualitySupervisor: sup(r.qs_code, r.qs_login, r.qs_name),
      tankCapacityL: num(r.tank_capacity_l),
      avgVolumeL: num(r.avg_volume_l),
      plannedVolumeL: num(r.planned_volume_l),
      lastServiceAt: r.last_service_at ? new Date(r.last_service_at).toISOString() : undefined,
      lastServiceKind: str(r.last_service_kind),
      lastServiceLiters: num(r.last_service_liters),
      hasKey: r.has_key ?? undefined,
      lgpdFormAnswered: r.lgpd_form_answered ?? undefined,
      attrs: (r.attrs ?? {}) as Record<string, string>,
      locations,
      dataAsOf: r.data_as_of ? new Date(r.data_as_of).toISOString() : undefined,
      active: r.active,
    };
  }

  async getProducerRoutes(id: string): Promise<ProducerRoute[]> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return [];
    const rows = await this.sql<Row[]>`
      select route_id, route_label, seq from v_producer_routes where producer_id = ${id} order by route_label, seq`;
    return rows.map((r) => ({ label: r.route_label, seq: Number(r.seq), routeId: r.route_id as string }));
  }

  async producersNear(lat: number, lon: number, opts: { radiusM?: number; limit?: number } = {}) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    const rows = await this.sql<Row[]>`select * from hob_producers_near(${lat}::float8, ${lon}::float8, ${Math.round(opts.radiusM ?? 5000)}::int, ${Math.round(opts.limit ?? 8)}::int)`;
    return rows.map((r) => ({ id: r.producer_id as string, code: r.code as string, name: r.name as string, distanceM: Number(r.distance_m) }));
  }

  async searchSupportPoints(query: string, opts: { limit?: number; offset?: number } = {}): Promise<{ items: SupportPointView[]; total: number }> {
    const tokens = supportTokens(query);
    if (!tokens.length) return { items: [], total: 0 };
    const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
    const offset = Math.max(opts.offset ?? 0, 0);
    const rows = await this.sql<Row[]>`
      select id, code, name, kind, lat::float8 as lat, lon::float8 as lon, is_valid, count(*) over () as total
      from support_points
      where active and not exists (
        select 1 from jsonb_array_elements_text(${this.sql.json(tokens as never)}) t
        where (search_text || ' ' || kind) not like '%' || hob_like_escape(t) || '%')
      order by name, id limit ${limit} offset ${offset}`;
    const view = (r: Row): SupportPointView => ({ id: r.id, ...(r.code ? { code: r.code } : {}), name: r.name, kind: r.kind, lat: r.lat, lon: r.lon, valid: r.is_valid });
    if (rows.length) return { total: Number(rows[0]!.total), items: rows.map(view) };
    if (offset > 0) {
      const [c] = await this.sql<Row[]>`
        select count(*) as n from support_points where active and not exists (
          select 1 from jsonb_array_elements_text(${this.sql.json(tokens as never)}) t
          where (search_text || ' ' || kind) not like '%' || hob_like_escape(t) || '%')`;
      return { total: Number(c!.n), items: [] };
    }
    return { total: 0, items: [] };
  }

  // ---- rotas (sempre a versão vigente)
  private routeSummary(r: Row): RouteSummary {
    return {
      id: r.id, label: r.label, code: r.code, suffix: r.suffix,
      ...(r.planned_at ? { plannedAt: new Date(r.planned_at).toISOString() } : {}),
      ...(r.ended_at ? { endedAt: new Date(r.ended_at).toISOString() } : {}),
      ...(r.distance_km !== null && r.distance_km !== undefined ? { distanceKm: Number(r.distance_km) } : {}),
      stopCount: Number(r.stop_count), producerCount: Number(r.producer_count), supportCount: Number(r.support_count),
      ...(r.data_as_of ? { dataAsOf: new Date(r.data_as_of).toISOString() } : {}),
    };
  }

  async listRoutes(opts: { q?: string; limit?: number; offset?: number } = {}): Promise<{ items: RouteSummary[]; total: number }> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const offset = Math.max(opts.offset ?? 0, 0);
    const q = (opts.q ?? '').replace(/\s+/g, '');
    const rows = await this.sql<Row[]>`
      select r.id, r.label, r.code, r.suffix, rv.planned_at, rv.ended_at, rv.distance_km, b.applied_at as data_as_of,
        count(s.id) as stop_count,
        count(s.id) filter (where s.kind = 'produtor') as producer_count,
        count(s.id) filter (where s.kind = 'apoio') as support_count,
        count(*) over () as total
      from routes r
      join route_versions rv on rv.route_id = r.id and rv.is_current
      join import_batches b on b.id = rv.batch_id
      left join route_stops s on s.route_version_id = rv.id
      where r.active and (${q} = '' or replace(r.label, ' ', '') ilike '%' || hob_like_escape(${q}) || '%')
      group by r.id, rv.id, b.applied_at
      order by r.code, r.suffix
      limit ${limit} offset ${offset}`;
    return { items: rows.map((r) => this.routeSummary(r)), total: rows.length ? Number(rows[0]!.total) : 0 };
  }

  async getRoute(id: string): Promise<RouteDetail | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.sql<Row[]>`
      select r.id, r.label, r.code, r.suffix, rv.id as version_id, rv.planned_at, rv.ended_at, rv.distance_km, b.applied_at as data_as_of,
        extensions.st_astext(rv.track::extensions.geometry) as track_wkt,
        (select count(*) from route_stops s where s.route_version_id = rv.id) as stop_count,
        (select count(*) from route_stops s where s.route_version_id = rv.id and s.kind = 'produtor') as producer_count,
        (select count(*) from route_stops s where s.route_version_id = rv.id and s.kind = 'apoio') as support_count
      from routes r
      join route_versions rv on rv.route_id = r.id and rv.is_current
      join import_batches b on b.id = rv.batch_id
      where r.id = ${id} and r.active`;
    if (!r) return null;
    const rows = await this.sql<Row[]>`
      select s.seq, s.kind, s.name_raw, s.producer_id, s.lat, s.lon, s.is_valid,
             p.code as p_code, p.name as p_name, sp.code as sp_code, sp.name as sp_name, sp.kind as sp_kind
      from route_stops s
      left join producers p on p.id = s.producer_id
      left join support_points sp on sp.id = s.support_point_id
      where s.route_version_id = ${r.version_id}
      order by s.seq`;
    const stops: RouteStopView[] = rows.map((s) => {
      const coord: Coord | null = s.lat === null || s.lon === null ? null : { lat: Number(s.lat), lon: Number(s.lon), valid: s.is_valid };
      if (s.kind === 'produtor') {
        const parsed = parseProducerName(s.name_raw);
        const code = s.p_code ?? parsed?.code;
        return { seq: s.seq, kind: 'produtor', name: s.p_name ?? parsed?.name ?? s.name_raw, ...(code ? { code } : {}), ...(s.producer_id ? { producerId: s.producer_id } : {}), coord };
      }
      const sp = splitSupportName(s.name_raw);
      const code = s.sp_code ?? sp.code;
      return { seq: s.seq, kind: 'apoio', name: s.sp_name ?? sp.name, ...(code ? { code } : {}), supportKind: (s.sp_kind ?? supportKind(s.name_raw)) as SupportKind, coord };
    });
    const track = parseLineWkt(r.track_wkt);
    return { ...this.routeSummary(r), stops, ...(track ? { track } : {}) };
  }

  async listRouteVersions(id: string): Promise<RouteVersionView[]> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return [];
    const rows = await this.sql<Row[]>`
      select rv.id, rv.is_current, rv.planned_at, rv.distance_km, rv.batch_id, rv.created_at, b.status as batch_status,
        (select count(*) from route_stops s where s.route_version_id = rv.id) as stop_count,
        (select count(*) from route_stops s where s.route_version_id = rv.id and s.kind = 'produtor') as producer_count,
        (select count(*) from route_stops s where s.route_version_id = rv.id and s.kind = 'apoio') as support_count
      from route_versions rv join import_batches b on b.id = rv.batch_id
      where rv.route_id = ${id}
      order by rv.created_at desc, rv.id`;
    return rows.map((r): RouteVersionView => ({
      id: r.id, current: r.is_current, stopCount: Number(r.stop_count), producerCount: Number(r.producer_count), supportCount: Number(r.support_count),
      importedAt: new Date(r.created_at).toISOString(), batchId: r.batch_id, batchStatus: r.batch_status,
      ...(r.planned_at ? { plannedAt: new Date(r.planned_at).toISOString() } : {}),
      ...(r.distance_km !== null ? { distanceKm: Number(r.distance_km) } : {}),
    }));
  }
  async listMapPoints(): Promise<MapPoint[]> {
    const rows = await this.sql<Row[]>`
      select p.id, p.code, p.name, l.lat, l.lon
      from producer_locations l join producers p on p.id = l.producer_id
      where p.active and l.active and l.is_valid
      order by p.name, l.lat, l.lon`;
    return rows.map((r) => ({ id: r.id, code: r.code, name: r.name, lat: Number(r.lat), lon: Number(r.lon) }));
  }

  async getRouteKml(id: string): Promise<{ filename: string; xml: string } | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.sql<Row[]>`
      select r.label, rv.kml_xml from routes r join route_versions rv on rv.route_id = r.id and rv.is_current
      where r.id = ${id} and r.active`;
    return r ? { filename: `rota-${String(r.label).replace(/\s+/g, '-')}.kml`, xml: wrapRouteKml(r.kml_xml) } : null;
  }

  async stats(): Promise<Stats> {
    const [r0] = await this.sql<Row[]>`
      select
        (select count(*) from producers where active) as producers,
        (select count(*) from producers p where p.active and not exists
           (select 1 from producer_locations l where l.producer_id = p.id and l.active and l.is_valid)) as sem_coord,
        (select count(distinct route_id) from route_versions where is_current) as routes,
        (select max(data_as_of) from producers where active) as data_as_of`;
    const r = r0!;
    return {
      producers: Number(r.producers),
      producersWithoutValidLocation: Number(r.sem_coord),
      routes: Number(r.routes),
      dataAsOf: r.data_as_of ? new Date(r.data_as_of).toISOString() : undefined,
    };
  }

  // ---- usuários e PIN
  async getUserByTelegramId(telegramId: number): Promise<AppUser | null> {
    const [r] = await this.sql<Row[]>`select * from app_users where telegram_id = ${telegramId}`;
    return r ? toUser(r) : null;
  }
  async getUser(id: string): Promise<AppUser | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const [r] = await this.sql<Row[]>`select * from app_users where id = ${id}`;
    return r ? toUser(r) : null;
  }
  async createUser(u: Omit<AppUser, 'id'>): Promise<AppUser> {
    const [r] = await this.sql<Row[]>`
      insert into app_users (telegram_id, telegram_handle, display_name, role, status)
      values (${u.telegramId}, ${u.handle ?? null}, ${u.displayName}, ${u.role}, ${u.status})
      returning *`;
    return toUser(r!);
  }
  async setUserStatus(id: string, status: UserStatus, role?: Role): Promise<AppUser | null> {
    return this.sql.begin(async (tx) => {
      const [r] = await tx<Row[]>`
        update app_users set status = ${status}, role = coalesce(${role ?? null}, role) where id = ${id} returning *`;
      if (!r) return null;
      if (status === 'revogado') {
        await tx`update pin_sessions set expires_at = null where user_id = ${id}`;
        await tx`delete from panel_sessions where user_id = ${id}`;
      }
      return toUser(r);
    }) as Promise<AppUser | null>;
  }
  async listUsers(): Promise<AppUser[]> {
    const rows = await this.sql<Row[]>`select * from app_users order by created_at`;
    return rows.map(toUser);
  }
  async hasAdmin(): Promise<boolean> {
    const [r] = await this.sql<Row[]>`select exists(select 1 from app_users where role = 'admin' and status = 'ativo') as ok`;
    return r!.ok;
  }
  async getPinState(userId: string): Promise<PinState> {
    const [r] = await this.sql<Row[]>`select * from pin_sessions where user_id = ${userId}`;
    if (!r) return { failedAttempts: 0 };
    return {
      pinHash: str(r.pin_hash),
      pendingHash: str(r.pending_hash),
      sessionExpiresAt: ms(r.expires_at),
      failedAttempts: Number(r.failed_attempts),
      lockedUntil: ms(r.locked_until),
      resumeQuery: str(r.resume_query),
    };
  }
  async savePinState(userId: string, s: PinState): Promise<void> {
    const exp = s.sessionExpiresAt ? new Date(s.sessionExpiresAt) : null;
    const lock = s.lockedUntil ? new Date(s.lockedUntil) : null;
    await this.sql`
      insert into pin_sessions (user_id, pin_hash, pending_hash, expires_at, failed_attempts, locked_until, resume_query, pin_changed_at)
      values (${userId}, ${s.pinHash ?? null}, ${s.pendingHash ?? null}, ${exp}, ${s.failedAttempts}, ${lock}, ${s.resumeQuery ?? null},
              case when ${s.pinHash ?? null}::text is null then null else now() end)
      on conflict (user_id) do update set
        pin_changed_at = case when excluded.pin_hash is distinct from pin_sessions.pin_hash then now() else pin_sessions.pin_changed_at end,
        pin_hash = excluded.pin_hash, pending_hash = excluded.pending_hash, expires_at = excluded.expires_at,
        failed_attempts = excluded.failed_attempts, locked_until = excluded.locked_until, resume_query = excluded.resume_query`;
  }

  // ---- webhook e botões
  async claimUpdate(updateId: number): Promise<boolean> {
    const [r] = await this.sql<Row[]>`select hob_claim_update(${updateId}) as ok`;
    return r!.ok;
  }
  async finishUpdate(updateId: number): Promise<void> {
    await this.sql`update tg_updates set done_at = now() where update_id = ${updateId}`;
  }
  async createCallbackToken(t: Omit<CallbackToken, 'token'>): Promise<string> {
    const token = randomBytes(9).toString('base64url');
    await this.sql`
      insert into callback_tokens (token, user_id, action, payload, expires_at)
      values (${token}, ${t.userId}, ${t.action}, ${this.sql.json(t.payload as never)}, ${new Date(t.expiresAt)})`;
    return token;
  }
  async getCallbackToken(token: string, userId: string): Promise<CallbackToken | null> {
    const [r] = await this.sql<Row[]>`
      select * from callback_tokens where token = ${token} and user_id = ${userId} and expires_at > now()`;
    if (!r) return null;
    return { token: r.token, userId: r.user_id, action: r.action, payload: r.payload ?? {}, expiresAt: ms(r.expires_at)! };
  }
  async logSearch(userId: string, query: string, resultCount: number): Promise<void> {
    await this.sql`insert into search_log (user_id, query, result_count, channel) values (${userId}, ${query.slice(0, 200)}, ${resultCount}, 'bot')`;
  }
  async countRecentSearches(userId: string, sinceMs: number): Promise<number> {
    const [r] = await this.sql<Row[]>`
      select count(*) as n from search_log where user_id = ${userId} and created_at >= ${new Date(sinceMs)}`;
    return Number(r!.n);
  }

  // ---- painel
  async createLoginToken(userId: string, ttlMs: number): Promise<string> {
    const token = randomBytes(18).toString('base64url'); // 24 caracteres, 144 bits
    await this.sql`delete from callback_tokens where user_id = ${userId} and action = 'painel.entrar'`; // só um link vale por vez
    await this.sql`
      insert into callback_tokens (token, user_id, action, payload, expires_at)
      values (${token}, ${userId}, 'painel.entrar', '{}'::jsonb, ${new Date(Date.now() + ttlMs)})`;
    return token;
  }
  async consumeLoginToken(token: string): Promise<AppUser | null> {
    if (!/^[A-Za-z0-9_-]{8,24}$/.test(token)) return null;
    // delete ... returning é atômico: dois cliques no mesmo link não passam os dois
    const [t] = await this.sql<Row[]>`
      delete from callback_tokens where token = ${token} and action = 'painel.entrar' and expires_at > now()
      returning user_id`;
    if (!t) return null;
    const [u] = await this.sql<Row[]>`select * from app_users where id = ${t.user_id} and status = 'ativo'`;
    return u ? toUser(u) : null;
  }
  async createPanelSession(userId: string, ttlMs: number): Promise<{ token: string; expiresAt: number }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + ttlMs;
    await this.sql`insert into panel_sessions (token_hash, user_id, expires_at) values (${sha256(token)}, ${userId}, ${new Date(expiresAt)})`;
    return { token, expiresAt };
  }
  async getPanelSession(token: string): Promise<AppUser | null> {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
    const [r] = await this.sql<Row[]>`
      update panel_sessions s set last_seen_at = now()
      from app_users u
      where s.token_hash = ${sha256(token)} and s.expires_at > now() and u.id = s.user_id and u.status = 'ativo'
      returning u.*`;
    return r ? toUser(r) : null;
  }
  async deletePanelSession(token: string): Promise<void> {
    await this.sql`delete from panel_sessions where token_hash = ${sha256(token)}`;
  }

  async producerAttendance(code: string, opts: { days?: number; limit?: number } = {}): Promise<ProducerAttendance | null> {
    if (!/^[0-9]{1,12}$/.test(code)) return null;
    const days = Math.min(Math.max(Math.trunc(opts.days ?? 30), 1), 120);
    const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 5), 1), 30);
    const fmt = (d: Date) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`;
    // a planilha traz hora de Salvador; a coluna é sem fuso, então a janela é contada nessa hora
    const since = fmt(new Date(Date.now() - 3 * 3_600_000 - days * 86_400_000));
    const [agg] = await this.sql<Row[]>`
      select count(*) filter (where type = 'coleta') as coletas, count(*) filter (where type = 'pre coleta') as pre,
        count(*) filter (where type = 'nao coleta') as nao, coalesce(sum(liters) filter (where type = 'coleta'), 0) as litros
      from movimento_atendimentos where producer_code = ${code} and started_at >= ${since}::timestamp`;
    if (!agg || Number(agg.coletas) + Number(agg.pre) + Number(agg.nao) === 0) return null;
    const items = await this.sql<Row[]>`
      select id, type, to_char(started_at, 'YYYY-MM-DD HH24:MI:SS') as at, liters, reason, route
      from movimento_atendimentos where producer_code = ${code} and started_at >= ${since}::timestamp
      order by started_at desc limit ${limit}`;
    const [u] = await this.sql<Row[]>`select to_char(max(started_at), 'YYYY-MM-DD') as d from movimento_atendimentos`;
    return {
      days, coletas: Number(agg.coletas), preColetas: Number(agg.pre), naoColetas: Number(agg.nao), litros: Math.round(Number(agg.litros)),
      dataUntil: String(u?.d ?? ''),
      items: items.map((r) => ({
        id: r.id, type: r.type, at: r.at,
        ...(r.liters !== null ? { liters: Number(r.liters) } : {}), ...(r.reason ? { reason: r.reason } : {}), ...(r.route ? { route: r.route } : {}),
      })),
    };
  }

  async cleanup() {
    const [u] = await this.sql<Row[]>`with d as (delete from tg_updates where received_at < now() - interval '7 days' returning 1) select count(*) as n from d`;
    const [t] = await this.sql<Row[]>`with d as (delete from callback_tokens where expires_at < now() returning 1) select count(*) as n from d`;
    const [s] = await this.sql<Row[]>`with d as (delete from panel_sessions where expires_at < now() returning 1) select count(*) as n from d`;
    const [l] = await this.sql<Row[]>`with d as (delete from search_log where created_at < now() - interval '90 days' returning 1) select count(*) as n from d`;
    // Envio que ninguém aplicou nem descartou: o arquivo guardado pode ter dado pessoal (CPF em KML de produtor).
    // Apagar o lote leva junto o arquivo, os avisos e as mudanças (cascata). Lote aplicado nunca entra aqui.
    const [b] = await this.sql<Row[]>`
      with d as (
        delete from import_batches
        where status in ('enviado','conferindo','conferido','falhou') and created_at < now() - interval '7 days'
        returning 1
      ) select count(*) as n from d`;
    const uploads = Number(b!.n);
    if (uploads > 0) await this.audit(null, 'importacao.expirar', 'import_batches', undefined, { envios: uploads });
    const [mv] = await this.sql<Row[]>`with d as (delete from movimento_atendimentos where started_at < now() - interval '120 days' returning 1) select count(*) as n from d`;
    // rede de segurança do apagamento (LGPD): o apagamento já reescreve na hora; isto pega o que sobrar marcado
    const scrubbed = await this.sql.begin((tx) => scrubPendingRoutes(tx as unknown as postgres.Sql));
    return { updates: Number(u!.n), tokens: Number(t!.n), sessions: Number(s!.n), searches: Number(l!.n), uploads, scrubbed, movimento: Number(mv!.n) };
  }

  // ---- auditoria
  async getSettings(): Promise<Settings> {
    const rows = await this.sql<Row[]>`select key, value from app_settings`;
    const out: Settings = {};
    for (const r of rows) {
      const k = SETTING_KEYS.find((x) => x === r.key);
      if (!k) continue;
      const v = sanitizeSetting(k, r.value);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  async saveSettings(actorId: string, values: Settings): Promise<void> {
    await this.sql.begin(async (tx) => {
      const rows = await tx<Row[]>`select key, value from app_settings for update`;
      const before: Settings = {};
      for (const r of rows) {
        const k = SETTING_KEYS.find((x) => x === r.key);
        const v = k ? sanitizeSetting(k, r.value) : undefined;
        if (k && v !== undefined) before[k] = v;
      }
      const after: Settings = { ...before };
      for (const k of SETTING_KEYS) {
        const v = sanitizeSetting(k, values[k]);
        if (v === undefined) continue;
        after[k] = v;
        await tx`
          insert into app_settings (key, value, updated_by, updated_at) values (${k}, ${tx.json(v)}, ${actorId}, now())
          on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      }
      const changes = diff(before, after);
      if (Object.keys(changes).length) {
        await tx`
          insert into audit_log (actor_id, action, entity, meta)
          values (${actorId}, 'config.salvar', 'app_settings', ${tx.json(changes)})`;
      }
    });
  }
  async endPanelSessions(userId: string): Promise<void> {
    await this.sql`delete from panel_sessions where user_id = ${userId}`;
  }
  async listAudit(opts: { prefix?: string; limit?: number; offset?: number } = {}) {
    const prefix = opts.prefix ?? null;
    const [c] = await this.sql<Row[]>`
      select count(*) as n from audit_log
      where ${prefix}::text is null or action = ${prefix} or action like ${(prefix ?? '') + '.%'}`;
    const rows = await this.sql<Row[]>`
      select a.id, a.actor_id, u.display_name as actor_name, a.action, a.entity, a.entity_id, a.meta, a.created_at
      from audit_log a left join app_users u on u.id = a.actor_id
      where ${prefix}::text is null or a.action = ${prefix} or a.action like ${(prefix ?? '') + '.%'}
      order by a.created_at desc, a.id desc
      limit ${opts.limit ?? 50} offset ${opts.offset ?? 0}`;
    return {
      total: Number(c!.n),
      items: rows.map((r): AuditEntry => ({
        id: String(r.id), at: new Date(r.created_at as string).getTime(), action: String(r.action), meta: (r.meta ?? {}) as Record<string, unknown>,
        ...(r.actor_id ? { actorId: String(r.actor_id) } : {}),
        ...(r.actor_name ? { actorName: String(r.actor_name) } : {}),
        ...(r.entity ? { entity: String(r.entity) } : {}),
        ...(r.entity_id ? { entityId: String(r.entity_id) } : {}),
      })),
    };
  }
  async audit(actorId: string | null, action: string, entity?: string, entityId?: string, meta: Record<string, unknown> = {}): Promise<void> {
    await this.sql`
      insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${actorId}, ${action}, ${entity ?? null}, ${entityId ?? null}, ${this.sql.json(meta as never)})`;
  }
}
