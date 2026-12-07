// Modelo do painel de operação. Vem da API do TLC (SmartQuestion); nada aqui é guardado no banco do ROTAS HOB.

export type TripStatus = 'em_curso' | 'finalizada' | 'conferir' | 'sem_saida';
export type Punctuality = 'no_horario' | 'atrasada' | 'antecipada';

export interface RouteRow {
  route: string; // "55003 D"
  carrier: string; // "CPM"
  plannedDeparture: string; // "07:00"
  vehicle?: string;
  /** nome do motorista, quando o TLC informa (API 1.24.53+). */
  driver?: string;
  producers: number;
  plannedVolumeL?: number;
  status: TripStatus;
  departedAt?: string; // "08:30"
  punctuality?: Punctuality;
  /** minutos de diferença para o previsto (positivo = atrasou). */
  deltaMin?: number;
  arrivedAt?: string;
  lastMove?: { at: string; kind: string; point: string };
  sos?: boolean;
  /** sem saída e já passou do horário previsto + tolerância; antes disso a rota só está aguardando. */
  overdue?: boolean;
}

export interface CollectionRow { at: string; code: string; name?: string; route?: string; liters?: number }
export interface PendingRow { code: string; name: string; route?: string; hours: number; lastCollection?: string }
export interface AttendanceRow { at: string; code: string; name?: string; route?: string; reason?: string; liters?: number }

/** Última coleta de um produtor, como o SmartQuestion informa agora. */
export interface LiveCollection {
  /** "2026-12-06 08:12:00" (horário da Bahia, como a API manda) */
  at: string;
  liters?: number;
  /** true quando a coleta é do dia operacional do snapshot */
  today: boolean;
  /** horas sem coleta, quando o produtor está na lista de pendências */
  hoursWithout?: number;
}

export interface Snapshot {
  date: string; // ISO
  referenceAt: string; // "2026-12-06 17:26:36" (America/Bahia): até quando o TLC leu
  stale: boolean;
  planningDay: number;
  totals: { producers: number; collected: number; pct: number };
  counts: { planned: number; departed: number; notDeparted: number; overdue: number; waiting: number; inProgress: number; finished: number; late: number; early: number; onTime: number };
  routes: RouteRow[];
  onRoute: RouteRow[];
  sos: RouteRow[];
  lastCollections: CollectionRow[];
  /** última coleta por código de produtor (coletas de hoje e, para quem está pendente, a última conhecida) */
  lastByCode: Record<string, LiveCollection>;
  over48: PendingRow[];
  over48Total: number;
  over72Total: number;
  pc: AttendanceRow[];
  nc: AttendanceRow[];
  /** true quando a API devolveu o motivo de PC/NC; hoje ela não devolve. */
  reasonsAvailable: boolean;
  actionsToday: number;
  /** collectedL só existe quando a API devolve litros nas coletas (1.24.53+); withLiters = quantas coletas trouxeram. */
  volume: { plannedL: number; perProducerL: number; knownRoutes: number; collectedL?: number; withLiters?: number };
}

export type SnapshotResult =
  | { state: 'ok'; snapshot: Snapshot; demo: boolean; fetchedAt: number }
  | { state: 'off' }
  | { state: 'error'; message: string };

// ---- o que a API devolve (só os campos usados)
export interface RawRoutePlan { rota: string; saida: string; transportadora: string; produtores: { codigo: string; nome: string }[] }
export interface RawTrip {
  placa: string;
  motorista?: string | null;
  /** vazio quando o vínculo da viagem com a rota ainda está pendente no TLC */
  rota: string | null;
  data_operacional: string;
  situacao: string;
  saida: { hora: string; ponto?: string } | null;
  chegada: { hora: string } | null;
  regresso: { hora: string } | null;
  ultimo_movimento: { tipo: string; hora: string; ponto: string } | null;
}
export interface RawAttendance { id: string; code: string; type: string; start: string; end: string; motivo?: string; reason?: string; justificativa?: string; liters?: number | null; driver?: string }
export interface RawPendingRow {
  code: string; name: string; routes?: string[]; status: string; category: string;
  seconds_without_collection: number | null; last_collection?: string | null;
}
export interface RawSnapshot {
  meta: { iso: string; planning_day: number; producers: number; collected: number; observed_until: string; stale: boolean };
  programacao: { routes: { route: string; departure: string; carrier: string; vehicle?: string; producers: number; volume?: number }[]; volume: number; producer_count: number; known_volume: number };
  pendencias: { rows: RawPendingRow[]; counts?: { '72h'?: number } };
  rotas: RawRoutePlan[];
  viagens: RawTrip[];
  coletas: RawAttendance[];
  preColetas: RawAttendance[];
  naoColetas: RawAttendance[];
  acoes: unknown[];
}
