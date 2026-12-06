// Contrato da camada de dados. O bot e o painel só enxergam isto. A implementação em
// memória (memory.ts) serve ao M0 e aos testes; o /replica-backend troca por Postgres sem
// mexer em tela nem em handler.

export interface Coord {
  lat: number;
  lon: number;
  /** false quando lat fora de -90..90 ou lon fora de -180..180 (nunca é corrigida). */
  valid: boolean;
}

export interface Supervisor {
  code?: string;
  login?: string;
  name: string;
}

export interface ProducerInput {
  code: string;
  supplierCode?: string;
  name: string;
  address?: string;
  city?: string;
  collectionKind?: string;
  regionCode?: string;
  regionName?: string;
  subregionCode?: string;
  subregionName?: string;
  fieldSupervisor?: Supervisor;
  qualitySupervisor?: Supervisor;
  tankCapacityL?: number;
  avgVolumeL?: number;
  plannedVolumeL?: number;
  lastServiceAt?: string;
  lastServiceKind?: string;
  lastServiceLiters?: number;
  hasKey?: boolean;
  lgpdFormAnswered?: boolean;
  /** o restante dos atributos do KML, como vieram (sem CPF). */
  attrs: Record<string, string>;
  location: Coord;
}

export interface Producer extends Omit<ProducerInput, 'location'> {
  id: string;
  locations: Coord[];
  dataAsOf?: string;
  active: boolean;
}

export interface ProducerRoute {
  label: string;
  seq: number;
}

export type Role = 'admin' | 'consulta';
export type UserStatus = 'pendente' | 'ativo' | 'revogado';

export interface AppUser {
  id: string;
  telegramId: number;
  handle?: string;
  displayName: string;
  role: Role;
  status: UserStatus;
}

export interface PinState {
  /** hash argon2id do PIN (nunca o PIN). */
  pinHash?: string;
  /** etapa de criação: aguardando a confirmação do PIN digitado antes. */
  pendingHash?: string;
  sessionExpiresAt?: number;
  failedAttempts: number;
  lockedUntil?: number;
  /** busca digitada antes da sessão expirar, para retomar depois do PIN. */
  resumeQuery?: string;
}

export interface SearchResult {
  items: { id: string; code: string; name: string }[];
  total: number;
}

export interface CallbackToken {
  token: string;
  userId: string;
  action: string;
  payload: Record<string, unknown>;
  expiresAt: number;
}

export interface Stats {
  producers: number;
  producersWithoutValidLocation: number;
  routes: number;
  dataAsOf?: string;
}

export interface DataLayer {
  // produtores
  searchProducers(query: string, opts?: { limit?: number; offset?: number }): Promise<SearchResult>;
  listProducers(opts?: { limit?: number; offset?: number }): Promise<SearchResult>;
  getProducer(id: string): Promise<Producer | null>;
  getProducerRoutes(id: string): Promise<ProducerRoute[]>;
  stats(): Promise<Stats>;

  // usuários e PIN
  getUserByTelegramId(telegramId: number): Promise<AppUser | null>;
  getUser(id: string): Promise<AppUser | null>;
  createUser(u: Omit<AppUser, 'id'>): Promise<AppUser>;
  setUserStatus(id: string, status: UserStatus, role?: Role): Promise<AppUser | null>;
  listUsers(): Promise<AppUser[]>;
  hasAdmin(): Promise<boolean>;
  getPinState(userId: string): Promise<PinState>;
  savePinState(userId: string, state: PinState): Promise<void>;

  // webhook e botões
  claimUpdate(updateId: number): Promise<boolean>;
  finishUpdate(updateId: number): Promise<void>;
  createCallbackToken(t: Omit<CallbackToken, 'token'>): Promise<string>;
  /** devolve o token só se for do usuário e não tiver vencido. */
  getCallbackToken(token: string, userId: string): Promise<CallbackToken | null>;
  logSearch(userId: string, query: string, resultCount: number): Promise<void>;
  countRecentSearches(userId: string, sinceMs: number): Promise<number>;

  // painel (login pelo Telegram: /painel gera um link de uso único)
  createLoginToken(userId: string, ttlMs: number): Promise<string>;
  /** troca o link por um usuário ativo e queima o link (uso único). */
  consumeLoginToken(token: string): Promise<AppUser | null>;
  createPanelSession(userId: string, ttlMs: number): Promise<{ token: string; expiresAt: number }>;
  /** devolve o usuário só se a sessão existir, não tiver vencido e o usuário ainda estiver ativo. */
  getPanelSession(token: string): Promise<AppUser | null>;
  deletePanelSession(token: string): Promise<void>;

  /** limpeza diária: update antigo, token e sessão vencidos, log de busca antigo. */
  cleanup(): Promise<{ updates: number; tokens: number; sessions: number; searches: number }>;

  // auditoria
  audit(actorId: string | null, action: string, entity?: string, entityId?: string, meta?: Record<string, unknown>): Promise<void>;
}
