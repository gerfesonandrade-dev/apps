import { createHash, randomBytes } from 'node:crypto';
import type postgres from 'postgres';
import type {
  AppUser, CallbackToken, Coord, DataLayer, PinState, Producer, ProducerRoute,
  Role, SearchResult, Stats, UserStatus,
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
      select route_label, seq from v_producer_routes where producer_id = ${id} order by route_label, seq`;
    return rows.map((r) => ({ label: r.route_label, seq: Number(r.seq) }));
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

  async cleanup() {
    const [u] = await this.sql<Row[]>`with d as (delete from tg_updates where received_at < now() - interval '7 days' returning 1) select count(*) as n from d`;
    const [t] = await this.sql<Row[]>`with d as (delete from callback_tokens where expires_at < now() returning 1) select count(*) as n from d`;
    const [s] = await this.sql<Row[]>`with d as (delete from panel_sessions where expires_at < now() returning 1) select count(*) as n from d`;
    const [l] = await this.sql<Row[]>`with d as (delete from search_log where created_at < now() - interval '90 days' returning 1) select count(*) as n from d`;
    return { updates: Number(u!.n), tokens: Number(t!.n), sessions: Number(s!.n), searches: Number(l!.n) };
  }

  // ---- auditoria
  async audit(actorId: string | null, action: string, entity?: string, entityId?: string, meta: Record<string, unknown> = {}): Promise<void> {
    await this.sql`
      insert into audit_log (actor_id, action, entity, entity_id, meta)
      values (${actorId}, ${action}, ${entity ?? null}, ${entityId ?? null}, ${this.sql.json(meta as never)})`;
  }
}
