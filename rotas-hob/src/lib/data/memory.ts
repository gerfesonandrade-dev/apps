import { randomBytes } from 'node:crypto';
import type {
  AppUser, CallbackToken, DataLayer, PinState, Producer, ProducerInput, ProducerRoute,
  Role, SearchResult, Stats, UserStatus,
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
  private users = new Map<string, AppUser>();
  private pins = new Map<string, PinState>();
  private updates = new Map<number, { receivedAt: number; done: boolean }>();
  private tokens = new Map<string, CallbackToken>();
  private searches: { userId: string; at: number }[] = [];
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
      const { location, ...rest } = input;
      const existing = [...this.producers.values()].find((p) => p.code === input.code);
      if (existing) {
        const dup = existing.locations.some((l) => l.lat === location.lat && l.lon === location.lon);
        if (!dup) existing.locations.push(location);
        Object.assign(existing, rest, { dataAsOf: this.dataAsOf });
      } else {
        const id = this.id('p');
        this.producers.set(id, { ...rest, id, locations: [location], dataAsOf: this.dataAsOf, active: true });
      }
    }
  }

  setProducerRoutes(code: string, routes: ProducerRoute[]): void {
    this.routes.set(code, routes);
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
  async getProducerRoutes(id: string): Promise<ProducerRoute[]> {
    const p = this.producers.get(id);
    return p ? (this.routes.get(p.code) ?? []) : [];
  }
  async stats(): Promise<Stats> {
    const all = [...this.producers.values()].filter((p) => p.active);
    return {
      producers: all.length,
      producersWithoutValidLocation: all.filter((p) => !p.locations.some((l) => l.valid)).length,
      routes: new Set([...this.routes.values()].flat().map((r) => r.label)).size,
      dataAsOf: this.dataAsOf,
    };
  }

  // ---- usuários
  async getUserByTelegramId(telegramId: number): Promise<AppUser | null> {
    return [...this.users.values()].find((u) => u.telegramId === telegramId) ?? null;
  }
  async getUser(id: string): Promise<AppUser | null> {
    return this.users.get(id) ?? null;
  }
  async createUser(u: Omit<AppUser, 'id'>): Promise<AppUser> {
    const user: AppUser = { ...u, id: this.id('u') };
    this.users.set(user.id, user);
    return user;
  }
  async setUserStatus(id: string, status: UserStatus, role?: Role): Promise<AppUser | null> {
    const u = this.users.get(id);
    if (!u) return null;
    u.status = status;
    if (role) u.role = role;
    if (status === 'revogado') {
      const pin = this.pins.get(id);
      if (pin) this.pins.set(id, { ...pin, sessionExpiresAt: undefined });
    }
    return u;
  }
  async listUsers(): Promise<AppUser[]> {
    return [...this.users.values()];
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
}
