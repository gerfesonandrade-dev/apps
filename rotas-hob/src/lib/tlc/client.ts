import { buildSnapshot } from './snapshot';
import { fixtureRaw } from './fixtures';
import type { RawAttendance, RawSnapshot, RawTrip, SnapshotResult } from './types';

const BASE = () => process.env.TLC_API_URL || 'https://gssis.com.br/kml/telegram/admin.php';
const TTL_MS = 60_000;

/** Sem token configurado, só em desenvolvimento, o painel mostra dados fictícios (e avisa). */
export function tlcConfigured(): boolean {
  return Boolean(process.env.TLC_API_TOKEN);
}
export function tlcDemoAllowed(): boolean {
  return process.env.NODE_ENV !== 'production' || process.env.HOB_ALLOW_FAKE_DATA === '1';
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(25_000),
    headers: { Authorization: `Bearer ${process.env.TLC_API_TOKEN}`, 'Content-Type': 'application/json', ...init.headers },
  });
  if (!res.ok) throw new Error(`TLC respondeu ${res.status}`);
  const j = (await res.json()) as { ok?: boolean; error?: { message?: string } } & T;
  if (j.ok === false) throw new Error(j.error?.message ?? 'TLC recusou a consulta');
  return j;
}

const bridge = <T>(resource: string) => call<{ data: T }>(`${BASE()}?bridge_api=1&resource=${resource}`).then((r) => r.data);
const command = <T>(comando: string) =>
  call<{ dados?: T; meta: RawSnapshot['meta'] }>(`${BASE()}?command_api=1`, {
    method: 'POST',
    body: JSON.stringify({ comando, conversa: 'painel', incluir_arquivos: false }),
  });

/** Busca tudo em paralelo. Só leitura: nenhuma chamada daqui altera dado no TLC. */
export async function fetchRaw(): Promise<RawSnapshot> {
  const [hoje, pend, rotas, mov, coletas, pre, nao, acoes] = await Promise.all([
    command<{ programacao: RawSnapshot['programacao'] }>('/hoje'),
    command<{ pendencias: RawSnapshot['pendencias'] }>('/pendentes'),
    bridge<RawSnapshot['rotas']>('rotas'),
    bridge<{ viagens: RawTrip[] }>('movimento_rotas'),
    bridge<RawAttendance[]>('coletas'),
    bridge<RawAttendance[]>('pre_coletas'),
    bridge<RawAttendance[]>('nao_coletas'),
    bridge<unknown[]>('acoes'),
  ]);
  if (!hoje.dados?.programacao || !pend.dados?.pendencias) throw new Error('Resposta do TLC sem os dados esperados');
  return {
    meta: pend.meta,
    programacao: hoje.dados.programacao,
    pendencias: pend.dados.pendencias,
    rotas,
    viagens: mov.viagens,
    coletas,
    preColetas: pre,
    naoColetas: nao,
    acoes,
  };
}

const g = globalThis as unknown as { __hobTlc?: { at: number; value?: SnapshotResult; pending?: Promise<SnapshotResult> } };

/** Resultado em cache por 60 s (vários usuários abrindo o painel não multiplicam as consultas ao TLC). */
export async function getSnapshot(): Promise<SnapshotResult> {
  const c = (g.__hobTlc ??= { at: 0 });
  if (c.value && Date.now() - c.at < TTL_MS) return c.value;
  if (c.pending) return c.pending;
  c.pending = (async (): Promise<SnapshotResult> => {
    try {
      if (!tlcConfigured()) {
        if (!tlcDemoAllowed()) return { state: 'off' };
        return { state: 'ok', demo: true, fetchedAt: Date.now(), snapshot: buildSnapshot(fixtureRaw()) };
      }
      return { state: 'ok', demo: false, fetchedAt: Date.now(), snapshot: buildSnapshot(await fetchRaw()) };
    } catch (e) {
      return { state: 'error', message: e instanceof Error ? e.message : 'falha ao consultar o TLC' };
    }
  })();
  try {
    const v = await c.pending;
    if (v.state === 'ok') { c.value = v; c.at = Date.now(); } // erro não fica em cache
    return v;
  } finally {
    c.pending = undefined;
  }
}

// ---- conversa com a TLC (painel). Só leitura: nunca envia `confirmado` e recusa botão que altera dado.
export interface ChatReply {
  texts: string[];
  buttons: { text: string; callback: string }[];
}

export async function askTlc(conversation: string, input: { text?: string; callback?: string }): Promise<ChatReply> {
  if (!tlcConfigured()) {
    if (!tlcDemoAllowed()) throw new Error('TLC não configurada');
    return { texts: ['(demonstração) A TLC de verdade responde aqui quando TLC_API_TOKEN estiver configurado.'], buttons: [] };
  }
  const body: Record<string, unknown> = { conversa: conversation, incluir_arquivos: false };
  if (input.callback) body.callback = input.callback;
  else body.comando = input.text;
  const j = await call<{ messages?: { type: string; text?: string; buttons?: { text: string; callback: string; mutation?: boolean }[][] }[] }>(
    `${BASE()}?command_api=1`,
    { method: 'POST', body: JSON.stringify(body) },
  );
  const texts: string[] = [];
  const buttons: ChatReply['buttons'] = [];
  for (const m of j.messages ?? []) {
    if (m.type === 'text' && m.text) texts.push(m.text);
    if (m.type === 'buttons') for (const row of m.buttons ?? []) for (const b of row) if (b.mutation === false) buttons.push({ text: b.text, callback: b.callback });
  }
  return { texts, buttons: buttons.slice(0, 12) };
}
