// Contrato da camada de dados. O bot e o painel só enxergam isto. A implementação em
// memória (memory.ts) serve ao M0 e aos testes; o /replica-backend troca por Postgres sem
// mexer em tela nem em handler.
import type { Settings } from '../settings';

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
  /** false = parou de fornecer (CSV: coluna "Ativo" em branco); some da busca, continua guardado. Padrão: ativo. */
  active?: boolean;
  /** de onde veio a coordenada (padrão: kml) */
  origin?: 'kml' | 'csv';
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
  /** id da rota, para o link no painel (a camada de memória só tem quando a rota foi carregada pelo envio) */
  routeId?: string;
}

/** `agregada`: parada de coleta agregada (produtor responsável por outros). Só existe na parada; não vira ponto de apoio. */
export type SupportKind = 'apoio' | 'laticinio' | 'lavador' | 'balsa' | 'garagem' | 'outro' | 'agregada';

/** Aviso ou erro achado ao ler um arquivo; vira uma linha de import_issues. */
export interface ParseIssue {
  severity: 'erro' | 'aviso' | 'info';
  code: string;
  message: string;
  /** produtor, apoio ou rota a que o aviso se refere */
  ref?: string;
}

export interface RouteStopInput {
  /** posição na rota, a partir de 1 */
  seq: number;
  kind: 'produtor' | 'apoio';
  /** nome como veio no KML ("1200000001 - NOME" ou "LAT-XX - LATICÍNIO") */
  nameRaw: string;
  /** código do produtor, ou código do apoio quando o nome traz um */
  code?: string;
  name: string;
  supportKind?: SupportKind;
  /** null quando o ponto não tem coordenada legível */
  coord: Coord | null;
}

export interface RouteInput {
  code: string;
  /** "D", "R" ou "" */
  suffix: string;
  label: string;
  /** nome da pasta no KML, como veio */
  folderName: string;
  plannedAt?: string;
  endedAt?: string;
  distanceKm?: number;
  /** "Trajeto Planejado" */
  track?: Coord[];
  stops: RouteStopInput[];
  /** o trecho <Folder> da rota, byte a byte como veio */
  kmlXml: string;
  kmlSha256: string;
}

export interface RouteSummary {
  id: string;
  label: string;
  code: string;
  suffix: string;
  plannedAt?: string;
  endedAt?: string;
  distanceKm?: number;
  stopCount: number;
  producerCount: number;
  supportCount: number;
  /** data do arquivo que trouxe a versão vigente */
  dataAsOf?: string;
}

export interface RouteStopView {
  seq: number;
  kind: 'produtor' | 'apoio';
  name: string;
  code?: string;
  supportKind?: SupportKind;
  /** produtor cadastrado (some se o produtor ainda não foi importado ou foi apagado) */
  producerId?: string;
  coord: Coord | null;
}

export interface RouteDetail extends RouteSummary {
  stops: RouteStopView[];
  /** "Trajeto Planejado", só quando todos os pontos são válidos (senão não há linha no mapa). */
  track?: Coord[];
}

/** Uma versão de rota que já foi importada. Cada envio com o KML da rota diferente cria uma. */
export interface RouteVersionView {
  id: string;
  /** vigente = a que o painel e o bot mostram agora */
  current: boolean;
  plannedAt?: string;
  distanceKm?: number;
  stopCount: number;
  producerCount: number;
  supportCount: number;
  /** quando o envio que trouxe esta versão foi feito */
  importedAt: string;
  batchId: string;
  /** situação do envio: "aplicado" ou "arquivado" (versão de envio arquivado não vale) */
  batchStatus: string;
}

/** Ponto de produtor para o mapa geral: uma entrada por coordenada válida. */
export interface MapPoint {
  id: string;
  code: string;
  name: string;
  lat: number;
  lon: number;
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

export interface AuditEntry {
  id: string;
  at: number;
  actorId?: string;
  /** nome de quem fez; ausente se a pessoa foi removida ou foi o sistema. */
  actorName?: string;
  action: string;
  entity?: string;
  entityId?: string;
  meta: Record<string, unknown>;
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

/** Ponto de apoio (laticínio, lavador, balsa...) como o bot mostra. */
export interface SupportPointView {
  id: string;
  code?: string;
  name: string;
  kind: SupportKind;
  lat: number;
  lon: number;
  /** coordenada dentro da faixa; sem ela não há mapa */
  valid: boolean;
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

export type AttendanceType = 'coleta' | 'pre coleta' | 'nao coleta';
export interface AttendanceItem {
  id: string;
  type: AttendanceType;
  /** "AAAA-MM-DD HH:MM:SS", horário da Bahia como na planilha */
  at: string;
  liters?: number;
  reason?: string;
  route?: string;
}
/** Movimento recente de um produtor (planilha Base de Dados): contagens da janela e os últimos atendimentos. */
export interface ProducerAttendance {
  days: number;
  coletas: number;
  preColetas: number;
  naoColetas: number;
  litros: number;
  /** até o dia do último movimento importado (de qualquer produtor): mostra a idade do dado */
  dataUntil: string;
  items: AttendanceItem[];
}

export interface DataLayer {
  // produtores
  searchProducers(query: string, opts?: { limit?: number; offset?: number }): Promise<SearchResult>;
  listProducers(opts?: { limit?: number; offset?: number }): Promise<SearchResult>;
  getProducer(id: string): Promise<Producer | null>;
  getProducerRoutes(id: string): Promise<ProducerRoute[]>;
  /** movimento dos últimos `days` dias (padrão 30); null se não há nenhum atendimento dele no período */
  producerAttendance(code: string, opts?: { days?: number; limit?: number }): Promise<ProducerAttendance | null>;
  /** produtores com coordenada válida até `radiusM` metros do ponto, do mais perto ao mais longe (cada um uma vez só) */
  producersNear(lat: number, lon: number, opts?: { radiusM?: number; limit?: number }): Promise<{ id: string; code: string; name: string; distanceM: number }[]>;
  /** pontos de apoio por nome, código ou tipo; todas as palavras precisam bater */
  searchSupportPoints(query: string, opts?: { limit?: number; offset?: number }): Promise<{ items: SupportPointView[]; total: number }>;
  stats(): Promise<Stats>;

  // rotas (versão vigente de cada uma)
  listRoutes(opts?: { q?: string; limit?: number; offset?: number }): Promise<{ items: RouteSummary[]; total: number }>;
  getRoute(id: string): Promise<RouteDetail | null>;
  /** Todas as coordenadas válidas de produtores ativos, para o mapa geral. */
  listMapPoints(): Promise<MapPoint[]>;
  /** versões da rota, a mais recente primeiro; vazio se a rota não existe. */
  listRouteVersions(id: string): Promise<RouteVersionView[]>;
  /** KML da rota como veio, embrulhado num <kml> válido para download. */
  getRouteKml(id: string): Promise<{ filename: string; xml: string } | null>;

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

  /** limpeza diária: update antigo, token e sessão vencidos, log de busca antigo, envio não aplicado há mais de 7 dias, movimento com mais de 120 dias. */
  cleanup(): Promise<{ updates: number; tokens: number; sessions: number; searches: number; uploads: number; scrubbed: number; movimento: number }>;

  /** ajustes salvos (só os que passam na validação); o que falta usa o padrão do bot. */
  getSettings(): Promise<Settings>;
  /** grava os ajustes e registra na auditoria, tudo ou nada. */
  saveSettings(actorId: string, values: Settings): Promise<void>;
  /** encerra todas as sessões do painel de um usuário (revogação, PIN zerado). */
  endPanelSessions(userId: string): Promise<void>;

  // auditoria
  /** mais recentes primeiro; `prefix` filtra por ação (ex.: "usuario" pega "usuario.revogar"). */
  listAudit(opts?: { prefix?: string; limit?: number; offset?: number }): Promise<{ items: AuditEntry[]; total: number }>;
  audit(actorId: string | null, action: string, entity?: string, entityId?: string, meta?: Record<string, unknown>): Promise<void>;
}
