import { createHash, randomBytes } from 'node:crypto';
import { wrapRouteKml } from '../kml/routes';
import { sanitizeSetting, SETTING_KEYS, type Settings } from '../settings';
import { diff } from './settings-diff';
import { supportTokens } from './support';
import type {
  AppUser, AuditEntry, CallbackToken, AttendanceItem, DataLayer, PinState, Producer, ProducerAttendance, ProducerInput, ProducerRoute,
  MapPoint, Role, RouteDetail, RouteInput, RouteSummary, RouteVersionView, SearchResult, Stats, SupportPointView, UserStatus,
} from './types';

/** Texto de busca: minúsculo, sem acento, espaços colapsados (mesma regra do hob_norm do SQL). */
export function norm(t: string | undefined): string {
  return (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export interface MemoryOptions {
  now?: () => number;
  dataAsOf?: string;
}

/**
 * Implementação em memória do contrato DataLayer: dados de exemplo e testes.
 * Reproduz as regras da busca do SQL (cada palavra precisa aparecer, qualquer ordem;
 * código ou código curto por prefixo/igualdade).
 */
export class MemoryData implements DataLayer {
  private producers = new Map<string, Producer>();
  private routes = new Map<string, ProducerRoute[]>();
  private routeStore = new Map<string, { detail: RouteDetail; kmlXml: string }>();
  private movimento: (AttendanceItem & { code: string })[] = [];
  private users = new Map<string, AppUser>();
  private pins = new Map<string, PinState>();
  private updates = new Map<number, { receivedAt: number; done: boolean }>();
  private tokens = new Map<string, CallbackToken>();
  private searches: { userId: string; at: number }[] = [];
  private loginTokens = new Map<string, { userId: string; expiresAt: number }>();
  private sessions = new Map<string, { userId: string; expiresAt: number }>();
  readonly auditLog: { at: number; actorId: string | null; action: string; entity?: string; entityId?: string; meta: Record<string, unknown> }[] = [];
  private seq = 0;
  private now: () => number;
  private dataAsOf?: string;

  constructor(opts: MemoryOptions = {}) {
    this.now = opts.now ?? Date.now;
    this.dataAsOf = opts.dataAsOf;
  }

  private id(prefix: string): string {
    this.seq += 1;
    return `${prefix}-${this.seq}`;
  }

  /** Aplica produtores: mesmo código acumula coordenadas diferentes, sem escolher. */
  loadProducers(inputs: ProducerInput[], dataAsOf?: string): void {
    if (dataAsOf) this.dataAsOf = dataAsOf;
    for (const input of inputs) {
      const { location, active = true, origin: _origin, ...rest } = input;
      const existing = [...this.producers.values()].find((p) => p.code === input.code);
      if (existing) {
        const dup = existing.locations.some((l) => l.lat === location.lat && l.lon === location.lon);
        if (!dup) existing.locations.push(location);
        Object.assign(existing, rest, { dataAsOf: this.dataAsOf, active });
      } else {
        const id = this.id('p');
        this.producers.set(id, { ...rest, id, locations: [location], dataAsOf: this.dataAsOf, active });
      }
    }
  }

  setProducerRoutes(code: string, routes: ProducerRoute[]): void {
    this.routes.set(code, routes);
  }

  /** Aplica rotas (a versão nova de uma rota substitui a anterior). Também alimenta "rotas do produtor". */
  loadRoutes(inputs: RouteInput[], dataAsOf?: string): void {
    const byCode = new Map([...this.producers.values()].map((p) => [p.code, p]));
    for (const r of inputs) {
      const stops = r.stops.map((s) => {
        const p = s.kind === 'produtor' && s.code ? byCode.get(s.code) : undefined;
        return {
          seq: s.seq, kind: s.kind, name: p?.name ?? s.name,
          ...(s.code ? { code: s.code } : {}),
          ...(s.supportKind ? { supportKind: s.supportKind } : {}),
          ...(p ? { producerId: p.id } : {}),
          coord: s.coord,
        };
      });
      const id = `r-${r.label.replace(/\s+/g, '-')}`;
      const detail: RouteDetail = {
        id, label: r.label, code: r.code, suffix: r.suffix,
        ...(r.plannedAt ? { plannedAt: r.plannedAt } : {}),
        ...(r.endedAt ? { endedAt: r.endedAt } : {}),
        ...(r.distanceKm !== undefined ? { distanceKm: r.distanceKm } : {}),
        stopCount: stops.length,
        producerCount: stops.filter((x) => x.kind === 'produtor').length,
        supportCount: stops.filter((x) => x.kind === 'apoio').length,
        ...((dataAsOf ?? this.dataAsOf) ? { dataAsOf: dataAsOf ?? this.dataAsOf } : {}),
        stops,
        ...(r.track && r.track.length >= 2 && r.track.every((c) => c.valid) ? { track: r.track } : {}),
      };
      this.routeStore.set(id, { detail, kmlXml: r.kmlXml });
      for (const [code, list] of this.routes) this.routes.set(code, list.filter((x) => x.label !== r.label));
      for (const s of stops) {
        if (s.kind === 'produtor' && s.code && s.producerId) {
          this.routes.set(s.code, [...(this.routes.get(s.code) ?? []), { label: r.label, seq: s.seq }]);
        }
      }
    }
  }

  // ---- rotas
  async listRoutes(opts: { q?: string; limit?: number; offset?: number } = {}): Promise<{ items: RouteSummary[]; total: number }> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const offset = Math.max(opts.offset ?? 0, 0);
    const q = (opts.q ?? '').replace(/\s+/g, '').toLowerCase();
    const all = [...this.routeStore.values()]
      .map((r) => r.detail)
      .filter((r) => !q || r.label.replace(/\s+/g, '').toLowerCase().includes(q))
      .sort((a, b) => a.code.localeCompare(b.code) || a.suffix.localeCompare(b.suffix));
    const items = all.slice(offset, offset + limit).map(({ stops: _s, ...summary }) => summary);
    return { items, total: all.length };
  }
  async getRoute(id: string): Promise<RouteDetail | null> {
    return this.routeStore.get(id)?.detail ?? null;
  }
  async listRouteVersions(id: string): Promise<RouteVersionView[]> {
    const r = this.routeStore.get(id)?.detail;
    if (!r) return [];
    // a camada de memória guarda só a versão vigente
    return [{
      id: `${id}-v1`, current: true, stopCount: r.stopCount, producerCount: r.producerCount, supportCount: r.supportCount,
      importedAt: r.dataAsOf ?? new Date(0).toISOString(), batchId: 'memoria', batchStatus: 'aplicado',
      ...(r.plannedAt ? { plannedAt: r.plannedAt } : {}), ...(r.distanceKm !== undefined ? { distanceKm: r.distanceKm } : {}),
    }];
  }
  async listMapPoints(): Promise<MapPoint[]> {
    return [...this.producers.values()]
      .filter((p) => p.active)
      .flatMap((p) => p.locations.filter((l) => l.valid).map((l) => ({ id: p.id, code: p.code, name: p.name, lat: l.lat, lon: l.lon })))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
  async getRouteKml(id: string): Promise<{ filename: string; xml: string } | null> {
    const r = this.routeStore.get(id);
    return r ? { filename: `rota-${r.detail.label.replace(/\s+/g, '-')}.kml`, xml: wrapRouteKml(r.kmlXml) } : null;
  }

  // ---- produtores
  async searchProducers(query: string, opts: { limit?: number; offset?: number } = {}): Promise<SearchResult> {
    const limit = Math.min(Math.max(opts.limit ?? 8, 1), 50);
    const offset = Math.max(opts.offset ?? 0, 0);
    const n = norm(query);
    const digits = query.replace(/\D/g, '');
    if (n.length < 2) return { items: [], total: 0 };
    const tokens = n.split(' ').filter(Boolean);
    const hits = [...this.producers.values()].filter((p) => {
      if (!p.active) return false;
      if (digits && (p.code.startsWith(digits) || p.supplierCode === digits)) return true;
      const hay = norm(`${p.code} ${p.supplierCode ?? ''} ${p.name}`);
      return tokens.every((t) => hay.includes(t));
    });
    hits.sort((a, b) => {
      const ea = Number(a.code === digits || a.supplierCode === digits);
      const eb = Number(b.code === digits || b.supplierCode === digits);
      return eb - ea || a.name.localeCompare(b.name, 'pt-BR');
    });
    return {
      total: hits.length,
      items: hits.slice(offset, offset + limit).map((p) => ({ id: p.id, code: p.code, name: p.name })),
    };
  }
  async listProducers(opts: { limit?: number; offset?: number } = {}): Promise<SearchResult> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const offset = Math.max(opts.offset ?? 0, 0);
    const all = [...this.producers.values()].filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return { total: all.length, items: all.slice(offset, offset + limit).map((p) => ({ id: p.id, code: p.code, name: p.name })) };
  }
  async getProducer(id: string): Promise<Producer | null> {
    return this.producers.get(id) ?? null;
  }
  /** só para testes e prévia: o movimento real entra pelo painel (Postgres). */
  seedMovimento(list: (AttendanceItem & { code: string })[]): void {
    this.movimento = [...list];
  }
  async producerAttendance(code: string, opts: { days?: number; limit?: number } = {}): Promise<ProducerAttendance | null> {
    const days = Math.min(Math.max(Math.trunc(opts.days ?? 30), 1), 120);
    const limit = Math.min(Math.max(Math.trunc(opts.limit ?? 5), 1), 30);
    const d = new Date(this.now() - 3 * 3_600_000 - days * 86_400_000);
    const since = d.toISOString().slice(0, 19).replace('T', ' ');
    const mine = this.movimento.filter((m) => m.code === code && m.at >= since).sort((a, b) => b.at.localeCompare(a.at));
    if (!mine.length) return null;
    const cl = mine.filter((m) => m.type === 'coleta');
    const until = this.movimento.reduce((a, m) => (m.at > a ? m.at : a), '').slice(0, 10);
    return {
      days, coletas: cl.length, preColetas: mine.filter((m) => m.type === 'pre coleta').length, naoColetas: mine.filter((m) => m.type === 'nao coleta').length,
      litros: Math.round(cl.reduce((a, m) => a + (m.liters ?? 0), 0)), dataUntil: until,
      items: mine.slice(0, limit).map(({ code: _c, ...r }) => r),
    };
  }
  async getProducerRoutes(id: string): Promise<ProducerRoute[]> {
    const p = this.producers.get(id);
    if (!p) return [];
    const idOf = new Map([...this.routeStore].map(([rid, v]) => [v.detail.label, rid]));
    return [...(this.routes.get(p.code) ?? [])]
      .map((r) => (idOf.has(r.label) ? { ...r, routeId: idOf.get(r.label)! } : { ...r }))
      .sort((a, b) => a.label.localeCompare(b.label) || a.seq - b.seq);
  }
  async producersNear(lat: number, lon: number, opts: { radiusM?: number; limit?: number } = {}) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return [];
    const radius = Math.min(opts.radiusM ?? 5000, 50_000);
    const limit = Math.min(Math.max(Math.round(opts.limit ?? 8), 1), 50);
    const rad = (d: number) => (d * Math.PI) / 180;
    const dist = (a: { lat: number; lon: number }) => {
      const dLat = rad(a.lat - lat), dLon = rad(a.lon - lon);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(a.lat)) * Math.sin(dLon / 2) ** 2;
      return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
    };
    const out: { id: string; code: string; name: string; distanceM: number }[] = [];
    for (const p of this.producers.values()) {
      if (!p.active) continue;
      const ds = p.locations.filter((l) => l.valid).map(dist);
      if (!ds.length) continue;
      const d = Math.min(...ds);
      if (d <= radius) out.push({ id: p.id, code: p.code, name: p.name, distanceM: d });
    }
    return out.sort((a, b) => a.distanceM - b.distanceM).slice(0, limit);
  }

  async searchSupportPoints(query: string, opts: { limit?: number; offset?: number } = {}): Promise<{ items: SupportPointView[]; total: number }> {
    const tokens = supportTokens(query);
    if (!tokens.length) return { items: [], total: 0 };
    const limit = Math.min(Math.max(opts.limit ?? 10, 1), 50);
    const offset = Math.max(opts.offset ?? 0, 0);
    // na memória os apoios vêm das paradas das rotas carregadas
    const byKey = new Map<string, SupportPointView>();
    for (const { detail } of this.routeStore.values()) {
      for (const s of detail.stops) {
        if (s.kind !== 'apoio' || s.supportKind === 'agregada' || !s.coord) continue;
        const k = `${s.name}|${s.coord.lat}|${s.coord.lon}`;
        if (!byKey.has(k)) byKey.set(k, { id: `s-${byKey.size + 1}`, ...(s.code ? { code: s.code } : {}), name: s.name, kind: s.supportKind ?? 'apoio', lat: s.coord.lat, lon: s.coord.lon, valid: s.coord.valid });
      }
    }
    const hits = [...byKey.values()]
      .filter((p) => { const hay = norm(`${p.code ?? ''} ${p.name} ${p.kind}`); return tokens.every((t) => hay.includes(t)); })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
    return { total: hits.length, items: hits.slice(offset, offset + limit).map((p) => ({ ...p })) };
  }
  async stats(): Promise<Stats> {
    const all = [...this.producers.values()].filter((p) => p.active);
    return {
      producers: all.length,
      producersWithoutValidLocation: all.filter((p) => !p.locations.some((l) => l.valid)).length,
      routes: this.routeStore.size || new Set([...this.routes.values()].flat().map((r) => r.label)).size,
      dataAsOf: this.dataAsOf,
    };
  }

  // ---- usuários
  async getUserByTelegramId(telegramId: number): Promise<AppUser | null> {
    const u = [...this.users.values()].find((u) => u.telegramId === telegramId);
    return u ? { ...u } : null;
  }
  async getUser(id: string): Promise<AppUser | null> {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }
  async createUser(u: Omit<AppUser, 'id'>): Promise<AppUser> {
    const user: AppUser = { ...u, id: this.id('u') };
    this.users.set(user.id, user);
    return { ...user };
  }
  async setUserStatus(id: string, status: UserStatus, role?: Role): Promise<AppUser | null> {
    const u = this.users.get(id);
    if (!u) return null;
    u.status = status;
    if (role) u.role = role;
    if (status === 'revogado') {
      for (const [k, v] of this.sessions) if (v.userId === id) this.sessions.delete(k);
      const pin = this.pins.get(id);
      if (pin) this.pins.set(id, { ...pin, sessionExpiresAt: undefined });
    }
    return { ...u };
  }
  async listUsers(): Promise<AppUser[]> {
    return [...this.users.values()].map((u) => ({ ...u }));
  }
  async hasAdmin(): Promise<boolean> {
    return [...this.users.values()].some((u) => u.role === 'admin' && u.status === 'ativo');
  }
  async getPinState(userId: string): Promise<PinState> {
    return { failedAttempts: 0, ...(this.pins.get(userId) ?? {}) };
  }
  async savePinState(userId: string, state: PinState): Promise<void> {
    this.pins.set(userId, { ...state });
  }

  // ---- webhook e botões
  async claimUpdate(updateId: number): Promise<boolean> {
    const cur = this.updates.get(updateId);
    const t = this.now();
    if (!cur) {
      this.updates.set(updateId, { receivedAt: t, done: false });
      return true;
    }
    if (!cur.done && t - cur.receivedAt > 60_000) {
      cur.receivedAt = t;
      return true;
    }
    return false;
  }
  async finishUpdate(updateId: number): Promise<void> {
    const cur = this.updates.get(updateId);
    if (cur) cur.done = true;
  }
  async createCallbackToken(t: Omit<CallbackToken, 'token'>): Promise<string> {
    const token = randomBytes(9).toString('base64url');
    this.tokens.set(token, { ...t, token });
    return token;
  }
  async getCallbackToken(token: string, userId: string): Promise<CallbackToken | null> {
    const t = this.tokens.get(token);
    if (!t || t.userId !== userId || t.expiresAt < this.now()) return null;
    return t;
  }
  async logSearch(userId: string): Promise<void> {
    this.searches.push({ userId, at: this.now() });
  }
  async countRecentSearches(userId: string, sinceMs: number): Promise<number> {
    return this.searches.filter((s) => s.userId === userId && s.at >= sinceMs).length;
  }

  // ---- painel
  async createLoginToken(userId: string, ttlMs: number): Promise<string> {
    const token = randomBytes(18).toString('base64url');
    for (const [k, v] of this.loginTokens) if (v.userId === userId) this.loginTokens.delete(k); // só um link vale por vez
    this.loginTokens.set(token, { userId, expiresAt: this.now() + ttlMs });
    return token;
  }
  async consumeLoginToken(token: string): Promise<AppUser | null> {
    const t = this.loginTokens.get(token);
    this.loginTokens.delete(token);
    if (!t || t.expiresAt < this.now()) return null;
    const u = this.users.get(t.userId);
    return u && u.status === 'ativo' ? u : null;
  }
  async createPanelSession(userId: string, ttlMs: number): Promise<{ token: string; expiresAt: number }> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = this.now() + ttlMs;
    this.sessions.set(createHash('sha256').update(token).digest('hex'), { userId, expiresAt });
    return { token, expiresAt };
  }
  async getPanelSession(token: string): Promise<AppUser | null> {
    const s = this.sessions.get(createHash('sha256').update(token).digest('hex'));
    if (!s || s.expiresAt < this.now()) return null;
    const u = this.users.get(s.userId);
    return u && u.status === 'ativo' ? u : null;
  }
  async deletePanelSession(token: string): Promise<void> {
    this.sessions.delete(createHash('sha256').update(token).digest('hex'));
  }

  async cleanup() {
    const t = this.now();
    let tokens = 0, sessions = 0;
    for (const [k, v] of this.loginTokens) if (v.expiresAt < t) { this.loginTokens.delete(k); tokens++; }
    for (const [k, v] of this.tokens) if (v.expiresAt < t) { this.tokens.delete(k); tokens++; }
    for (const [k, v] of this.sessions) if (v.expiresAt < t) { this.sessions.delete(k); sessions++; }
    const before = this.searches.length;
    this.searches = this.searches.filter((s) => s.at >= t - 90 * 86_400_000);
    return { updates: 0, tokens, sessions, searches: before - this.searches.length, uploads: 0, scrubbed: 0, movimento: 0 };
  }

  // ---- auditoria
  async audit(actorId: string | null, action: string, entity?: string, entityId?: string, meta: Record<string, unknown> = {}): Promise<void> {
    this.auditLog.push({ at: this.now(), actorId, action, entity, entityId, meta });
  }
  async listAudit(opts: { prefix?: string; limit?: number; offset?: number } = {}) {
    const all = this.auditLog
      .map((a, i) => ({ a, i }))
      .filter(({ a }) => !opts.prefix || a.action === opts.prefix || a.action.startsWith(`${opts.prefix}.`))
      .reverse();
    const items = all.slice(opts.offset ?? 0, (opts.offset ?? 0) + (opts.limit ?? 50)).map(({ a, i }): AuditEntry => {
      const actor = a.actorId ? this.users.get(a.actorId) : undefined;
      return {
        id: String(i + 1), at: a.at, action: a.action, meta: a.meta,
        ...(a.actorId ? { actorId: a.actorId } : {}),
        ...(actor ? { actorName: actor.displayName } : {}),
        ...(a.entity ? { entity: a.entity } : {}),
        ...(a.entityId ? { entityId: a.entityId } : {}),
      };
    });
    return { items, total: all.length };
  }
  private settings: Settings = {};
  async getSettings(): Promise<Settings> {
    return { ...this.settings };
  }
  async saveSettings(actorId: string, values: Settings): Promise<void> {
    const before = { ...this.settings };
    const clean: Settings = {};
    for (const k of SETTING_KEYS) {
      const v = sanitizeSetting(k, values[k]);
      if (v !== undefined) clean[k] = v;
    }
    this.settings = { ...this.settings, ...clean };
    const changes = diff(before, this.settings);
    if (Object.keys(changes).length) await this.audit(actorId, 'config.salvar', 'app_settings', undefined, changes);
  }
  async endPanelSessions(userId: string): Promise<void> {
    for (const [k, v] of this.sessions) if (v.userId === userId) this.sessions.delete(k);
  }
}
