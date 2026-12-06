import type { RawSnapshot } from './types';

/** Dados FICTÍCIOS no mesmo formato da API, para desenvolvimento e testes. Nada real entra no repositório. */
export function fixtureRaw(now = new Date()): RawSnapshot {
  const iso = now.toISOString().slice(0, 10);
  const stamp = (h: number, m: number) => `${iso} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00`;
  const first = ['MARIA', 'JOSE', 'ANA', 'JOAO', 'LUCIA', 'PEDRO', 'RITA', 'CARLOS'];
  const mk = (route: number, i: number) => ({ codigo: `12${route}${String(i).padStart(2, '0')}0001`, nome: `${first[(route + i) % first.length]} ${route}-${i} EXEMPLO` });
  const plan = [
    ['55001 D', '07:00', 'CPM'], ['55003 D', '07:30', 'CPM'], ['55005 D', '08:00', 'CPM'], ['55007 D', '08:30', 'BL'],
    ['55010 D', '09:00', 'CPM'], ['55012 D', '09:30', 'CPM'], ['55014 D', '10:00', 'BL'], ['55018 D', '23:00', 'CPM'],
  ] as const;
  const rotas = plan.map(([rota, saida, transportadora], k) => ({ rota, saida, transportadora, produtores: Array.from({ length: 6 }, (_, i) => mk(k + 1, i + 1)) }));
  const trip = (rota: string, placa: string, saida: [number, number], situacao: string, last: [number, number]) => ({
    placa, rota, data_operacional: iso, situacao,
    saida: { hora: stamp(...saida), ponto: 'BASE' }, chegada: situacao === 'finalizada' ? { hora: stamp(...last) } : null, regresso: null,
    ultimo_movimento: { tipo: situacao === 'finalizada' ? 'chegada' : 'coleta', hora: stamp(...last), ponto: `${rotas[0]!.produtores[0]!.codigo} - ${rotas[0]!.produtores[0]!.nome}` },
  });
  const viagens = [
    trip('55001 D', 'AAA1A11', [7, 10], 'finalizada', [13, 5]),
    trip('55003 D', 'BBB2B22', [8, 20], 'em_curso', [11, 40]), // atrasada
    trip('55007 D', 'CCC3C33', [8, 0], 'em_curso', [11, 10]),
    trip('55010 D', 'DDD4D44', [8, 55], 'em_curso', [11, 30]),
    trip('55014 D', 'EEE5E55', [8, 30], 'em_curso', [11, 0]), // antecipada
    { ...trip('ROTA SOCORRO', 'FFF6F66', [6, 0], 'em_curso', [11, 20]) },
  ];
  const all = rotas.flatMap((r) => r.produtores);
  const att = (type: string, i: number, h: number, m: number, extra: Record<string, string> = {}) => ({ id: String(900000 + i), code: all[i]!.codigo, type, start: stamp(h, m), end: stamp(h, m + 2), ...extra });
  const coletas = Array.from({ length: 14 }, (_, i) => att('coleta', i, 6 + (i >> 1), 10 + i));
  const pendRow = (i: number, hours: number) => ({
    code: all[20 + i]!.codigo, name: all[20 + i]!.nome, routes: [rotas[(20 + i) % rotas.length]!.rota.split(' ')[0]!],
    status: hours >= 72 ? 'SEM COLETA ≥72H' : 'AGUARDANDO (SEM CONFIRMAÇÃO)', category: 'waiting', seconds_without_collection: hours * 3600,
    last_collection: stamp(8, 0),
  });
  return {
    meta: { iso, planning_day: 1, producers: 48, collected: 29, observed_until: stamp(11, 41), stale: false },
    programacao: {
      routes: plan.map(([route, departure, carrier], k) => ({ route, departure, carrier, vehicle: `V${k}`, producers: 6, volume: 5000 + k * 300 })),
      volume: 48 * 600, producer_count: 48, known_volume: plan.length,
    },
    pendencias: { rows: [pendRow(0, 80), pendRow(1, 75), pendRow(2, 60), pendRow(3, 50), pendRow(4, 30)], counts: { '72h': 2 } },
    rotas, viagens, coletas,
    preColetas: [att('pre coleta', 30, 9, 5), att('pre coleta', 31, 10, 20)],
    naoColetas: [att('nao coleta', 32, 9, 40)],
    acoes: [],
  };
}
