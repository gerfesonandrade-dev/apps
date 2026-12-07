import type {
  AttendanceRow, LiveCollection, PendingRow, Punctuality, RawAttendance, RawSnapshot, RawTrip, RouteRow, Snapshot, TripStatus,
} from './types';

/** Tolerância da extensão do SmartQuestion para o horário de saída (minutos). */
export const TOLERANCE_MIN = 30;
const HOURS_48 = 48 * 3600;
const HOURS_72 = 72 * 3600;

const hhmm = (ts?: string | null) => (ts ? ts.slice(11, 16) : undefined);
const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

export function punctuality(planned: string, actual: string): { kind: Punctuality; deltaMin: number } {
  const delta = minutes(actual) - minutes(planned);
  return { kind: delta > TOLERANCE_MIN ? 'atrasada' : delta < -TOLERANCE_MIN ? 'antecipada' : 'no_horario', deltaMin: delta };
}

function tripStatus(t: RawTrip): TripStatus {
  if (t.situacao === 'finalizada') return 'finalizada';
  if (t.situacao === 'em_curso') return 'em_curso';
  return 'conferir';
}

/** "55003 D" e "55003" são a mesma rota; o movimento usa o rótulo completo. */
const routeKey = (r: string | null | undefined) => (r ?? '').trim().toUpperCase();

export function buildSnapshot(raw: RawSnapshot): Snapshot {
  const date = raw.meta.iso;
  // hora (Bahia) da última leitura do TLC; só vale para decidir atraso se for do próprio dia
  const readMin = raw.meta.observed_until?.slice(0, 10) === date ? minutes(raw.meta.observed_until.slice(11, 16)) : null;
  const nameByCode = new Map<string, string>();
  const routeByCode = new Map<string, string>();
  for (const r of raw.rotas) {
    for (const p of r.produtores ?? []) {
      nameByCode.set(p.codigo, p.nome);
      if (!routeByCode.has(p.codigo)) routeByCode.set(p.codigo, r.rota);
    }
  }
  for (const r of raw.pendencias.rows) if (!nameByCode.has(r.code)) nameByCode.set(r.code, r.name);

  // viagens de hoje, por rota (ignora o que é de outro dia operacional)
  // viagem sem rota vinculada não entra: o TLC ainda não sabe a que rota ela pertence
  const tripsToday = raw.viagens.filter((t) => t.data_operacional === date && routeKey(t.rota) !== '');
  const tripByRoute = new Map<string, RawTrip>();
  for (const t of tripsToday) {
    const k = routeKey(t.rota);
    const prev = tripByRoute.get(k);
    if (!prev || (t.saida?.hora ?? '') > (prev.saida?.hora ?? '')) tripByRoute.set(k, t);
  }

  const routes: RouteRow[] = raw.programacao.routes.map((p) => {
    const t = tripByRoute.get(routeKey(p.route));
    const row: RouteRow = {
      route: p.route, carrier: p.carrier, plannedDeparture: p.departure, vehicle: t?.placa ?? p.vehicle, driver: t?.motorista || undefined,
      producers: p.producers, plannedVolumeL: p.volume, status: 'sem_saida',
    };
    if (!t?.saida && readMin !== null && /^\d\d:\d\d/.test(p.departure)) row.overdue = readMin > minutes(p.departure) + TOLERANCE_MIN;
    if (t?.saida) {
      row.status = tripStatus(t);
      row.departedAt = hhmm(t.saida.hora);
      const pu = punctuality(p.departure, row.departedAt!);
      row.punctuality = pu.kind;
      row.deltaMin = pu.deltaMin;
      row.arrivedAt = hhmm(t.chegada?.hora ?? t.regresso?.hora);
      if (t.ultimo_movimento) row.lastMove = { at: hhmm(t.ultimo_movimento.hora)!, kind: t.ultimo_movimento.tipo, point: t.ultimo_movimento.ponto };
    }
    return row;
  });
  routes.sort((a, b) => a.plannedDeparture.localeCompare(b.plannedDeparture) || a.route.localeCompare(b.route));

  const planned = new Set(routes.map((r) => routeKey(r.route)));
  // rota de socorro e rotas fora do planejamento do dia que saíram hoje
  const sos: RouteRow[] = tripsToday
    .filter((t) => /SOCORRO|SOS/i.test(t.rota ?? '') || !planned.has(routeKey(t.rota)))
    .map((t) => ({
      route: /SOCORRO|SOS/i.test(t.rota ?? '') ? 'Rota SOS' : (t.rota ?? ''), carrier: '', plannedDeparture: '', vehicle: t.placa, producers: 0,
      status: tripStatus(t), departedAt: hhmm(t.saida?.hora), sos: true, driver: t.motorista || undefined,
      lastMove: t.ultimo_movimento ? { at: hhmm(t.ultimo_movimento.hora)!, kind: t.ultimo_movimento.tipo, point: t.ultimo_movimento.ponto } : undefined,
    }));

  const departed = routes.filter((r) => r.status !== 'sem_saida');
  const counts = {
    planned: routes.length,
    departed: departed.length,
    notDeparted: routes.length - departed.length,
    overdue: routes.filter((r) => r.status === 'sem_saida' && r.overdue).length,
    waiting: routes.filter((r) => r.status === 'sem_saida' && !r.overdue).length,
    inProgress: routes.filter((r) => r.status === 'em_curso').length,
    finished: routes.filter((r) => r.status === 'finalizada').length,
    late: routes.filter((r) => r.punctuality === 'atrasada').length,
    early: routes.filter((r) => r.punctuality === 'antecipada').length,
    onTime: routes.filter((r) => r.punctuality === 'no_horario').length,
  };

  const enrich = (a: RawAttendance): AttendanceRow => ({
    at: a.end || a.start,
    code: a.code,
    name: nameByCode.get(a.code),
    route: routeByCode.get(a.code),
    reason: (a.motivo ?? a.reason ?? a.justificativa) || undefined,
    liters: typeof a.liters === 'number' ? a.liters : undefined,
  });
  const byTimeDesc = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at);
  const pc = raw.preColetas.map(enrich).sort(byTimeDesc);
  const nc = raw.naoColetas.map(enrich).sort(byTimeDesc);
  const reasonsAvailable = [...pc, ...nc].some((x) => x.reason);

  const lastCollections = raw.coletas.map(enrich).sort(byTimeDesc).slice(0, 8);
  const withL = raw.coletas.filter((c) => typeof c.liters === 'number');
  const collectedL = withL.length > 0 ? Math.round(withL.reduce((n, c) => n + (c.liters as number), 0)) : undefined;

  // última coleta por produtor: o que foi coletado hoje vale mais; senão, a última que a lista de pendências conhece
  const lastByCode: Record<string, LiveCollection> = {};
  for (const c of raw.coletas) {
    const at = c.end || c.start;
    if (!at || !c.code) continue;
    const cur = lastByCode[c.code];
    if (!cur || at > cur.at) lastByCode[c.code] = { at, today: at.slice(0, 10) === date, ...(typeof c.liters === 'number' ? { liters: c.liters } : {}) };
  }
  for (const r of raw.pendencias.rows) {
    if (lastByCode[r.code] || !r.last_collection) continue;
    lastByCode[r.code] = {
      at: r.last_collection, today: r.last_collection.slice(0, 10) === date,
      ...(r.seconds_without_collection !== null ? { hoursWithout: Math.floor(r.seconds_without_collection / 3600) } : {}),
    };
  }

  const pendings: PendingRow[] = raw.pendencias.rows
    .filter((r) => r.seconds_without_collection !== null && r.seconds_without_collection >= HOURS_48)
    .map((r) => ({
      code: r.code, name: r.name, route: r.routes?.[0], hours: Math.floor((r.seconds_without_collection as number) / 3600),
      lastCollection: r.last_collection ?? undefined,
    }))
    .sort((a, b) => b.hours - a.hours);
  const over72Total = raw.pendencias.rows.filter((r) => (r.seconds_without_collection ?? 0) >= HOURS_72).length;

  const { producers, collected } = raw.meta;
  const onRoute = routes.filter((r) => r.status === 'em_curso');
  const plannedL = raw.programacao.volume;

  return {
    date,
    referenceAt: raw.meta.observed_until,
    stale: raw.meta.stale,
    planningDay: raw.meta.planning_day,
    totals: { producers, collected, pct: producers > 0 ? Math.round((collected / producers) * 100) : 0 },
    counts,
    routes,
    onRoute,
    sos,
    lastCollections,
    lastByCode,
    over48: pendings.slice(0, 8),
    over48Total: pendings.length,
    over72Total,
    pc,
    nc,
    reasonsAvailable,
    actionsToday: raw.acoes.length,
    volume: {
      plannedL,
      perProducerL: raw.programacao.producer_count > 0 ? Math.round(plannedL / raw.programacao.producer_count) : 0,
      knownRoutes: raw.programacao.known_volume,
      collectedL,
      withLiters: withL.length > 0 ? withL.length : undefined,
    },
  };
}
