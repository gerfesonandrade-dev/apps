import type { Coord, Producer, ProducerAttendance, RouteDetail, RouteStopView, SupportKind, SupportPointView } from '../data/types';
import { SUPPORT_KIND_LABEL } from '../data/support';

const NBSP = ' ';
const TZ = 'America/Sao_Paulo';

/** Escapa o texto vindo do banco para parse_mode HTML do Telegram. */
export function esc(t: string | undefined | null): string {
  return (t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** "1.000 L" com espaço sem quebra, para número e unidade nunca se separarem. */
export function liters(n: number | undefined, suffix = 'L'): string | undefined {
  return n === undefined ? undefined : `${nf.format(n)}${NBSP}${suffix}`;
}

export function fmtDate(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

export function fmtDateTime(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return undefined;
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function fmtTime(ms: number): string {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms));
}

export function ageInDays(iso: string | undefined, nowMs: number): number | undefined {
  if (!iso) return undefined;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? undefined : Math.floor((nowMs - t) / 86_400_000);
}

export const STALE_DAYS = 7;

export function freshnessLine(dataAsOf: string | undefined, nowMs: number): string {
  const date = fmtDate(dataAsOf);
  if (!date) return '';
  const age = ageInDays(dataAsOf, nowMs) ?? 0;
  return age > STALE_DAYS
    ? `⚠️ Dados de ${date} (${age} dias). Confirme com a equipe.`
    : `Dados de ${date}`;
}

export function validLocations(p: Pick<Producer, 'locations'>): Coord[] {
  return p.locations.filter((l) => l.valid);
}

const TYPE_LABEL = { coleta: 'Coleta', 'pre coleta': 'Pré coleta', 'nao coleta': 'Não coleta' } as const;

/** "2026-12-05 08:10:00" → "05/12 08:10" (já é hora local, sem conversão de fuso). */
export function fmtMovimentoAt(at: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2}) (\d{2}):(\d{2})/.exec(at);
  return m ? `${m[2]}/${m[1]} ${m[3]}:${m[4]}` : at;
}
const fmtDay = (d: string) => { const m = /^\d{4}-(\d{2})-(\d{2})/.exec(d); return m ? `${m[2]}/${m[1]}` : d; };

/** Texto do movimento de um produtor, sem formatação (quem usa escapa se precisar). */
export function attendanceSummary(a: ProducerAttendance): { head: string; items: string[]; until: string } {
  const parts: string[] = [];
  if (a.coletas) parts.push(`${a.coletas} ${a.coletas === 1 ? 'coleta' : 'coletas'}${a.litros ? ` (${liters(a.litros)}, média ${liters(Math.round(a.litros / a.coletas))})` : ''}`);
  if (a.preColetas) parts.push(`${a.preColetas} pré ${a.preColetas === 1 ? 'coleta' : 'coletas'}`);
  if (a.naoColetas) parts.push(`${a.naoColetas} ${a.naoColetas === 1 ? 'não coleta' : 'não coletas'}`);
  return {
    head: `Últimos ${a.days} dias: ${parts.join(' · ')}`,
    items: a.items.map((i) => `${fmtMovimentoAt(i.at)} · ${TYPE_LABEL[i.type]}${i.liters !== undefined ? ` ${liters(i.liters)}` : ''}${i.reason ? ` · ${i.reason}` : ''}`),
    until: a.dataUntil ? `dados até ${fmtDay(a.dataUntil)}` : '',
  };
}

export function ficha(p: Producer, nowMs: number, routes?: { label: string; seq: number }[], liveCollection?: string, attendance?: ProducerAttendance | null): string {
  const out: string[] = [];
  out.push(`<b>${esc(p.name)}</b>`);
  out.push(
    `Código <code>${esc(p.code)}</code>` +
      (p.supplierCode ? ` · Fornecedor <code>${esc(p.supplierCode)}</code>` : ''),
  );

  const place = [p.address, [p.city, p.subregionName].filter(Boolean).join(' · ')].filter(Boolean);
  if (place.length) out.push('', ...place.map(esc));

  const stats = [
    p.tankCapacityL !== undefined ? `Tanque ${liters(p.tankCapacityL)}` : undefined,
    p.avgVolumeL !== undefined ? `Média ${liters(p.avgVolumeL, 'L/dia')}` : undefined,
    p.plannedVolumeL !== undefined ? `Plano ${liters(p.plannedVolumeL)}` : undefined,
  ].filter(Boolean);
  const last = fmtDate(p.lastServiceAt);
  const lastLine = last
    ? `Último atendimento: ${last}` +
      (p.lastServiceKind
        ? `, ${p.lastServiceKind.toLowerCase()}` +
          (p.lastServiceLiters !== undefined ? ` de ${liters(p.lastServiceLiters)}` : '')
        : '')
    : undefined;
  const sup = p.fieldSupervisor?.name ? `Supervisor de campo: ${p.fieldSupervisor.name}` : undefined;
  const block = [stats.length ? stats.join(' · ') : undefined, lastLine, sup].filter(Boolean) as string[];
  if (block.length) out.push('', ...block.map(esc));
  if (liveCollection) out.push(...(block.length ? [] : ['']), `Última coleta (SmartQuestion): ${esc(liveCollection)}`);

  if (attendance) {
    const a = attendanceSummary(attendance);
    out.push('', `<b>Movimento</b> (${esc(a.until)})`, esc(a.head), ...a.items.slice(0, 3).map((x) => `• ${esc(x)}`));
  }

  if (routes) {
    out.push(
      '',
      routes.length
        ? 'Rotas: ' + routes.map((r) => `<b>${esc(r.label)}</b> (${r.seq}ª parada)`).join(', ')
        : 'Fora de rota no último envio',
    );
  }

  const valid = validLocations(p);
  if (p.locations.length > 1 && valid.length > 1) out.push('', `${valid.length} localizações no arquivo`);
  if (valid.length === 0) {
    out.push('', '⚠️ Localização inválida no arquivo. O mapa não está disponível.');
  }
  const fresh = freshnessLine(p.dataAsOf, nowMs);
  if (fresh) out.push('', fresh);
  return out.join('\n');
}

export function truncate(t: string, max: number): string {
  return t.length <= max ? t : t.slice(0, max - 1).trimEnd() + '…';
}

export const buttonLabel = (code: string, name: string) => truncate(`${code} · ${name}`, 32);

/** Link de navegação do Google Maps. Sem chave, sem custo. */
/** "850 m" até 1 km; depois "1,2 km". */
export function fmtDistance(m: number): string {
  if (m < 1000) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  return `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(m / 1000)} km`;
}

export function supportText(p: SupportPointView): string {
  const head = `<b>${esc(p.name)}</b>\n${SUPPORT_KIND_LABEL[p.kind]}${p.code ? ` · <code>${esc(p.code)}</code>` : ''}`;
  return p.valid ? head : `${head}\nSem coordenada válida no arquivo: não dá para abrir o mapa.`;
}

export function directionsUrl(c: Coord): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}`;
}

/**
 * Links do Google Maps com a rota inteira, em ordem de visita. Cada link leva até
 * MAPS_POINTS_PER_LINK pontos (origem + 9 paradas intermediárias + destino, o máximo
 * do Google Maps fora do navegador do celular); rotas maiores viram trechos que
 * começam onde o anterior terminou. Paradas sem coordenada válida ficam de fora.
 */
export const MAPS_POINTS_PER_LINK = 11;
export interface RouteMapLink { from: number; to: number; url: string; skipped: number }
export function routeMapLinks(stops: RouteStopView[], perLink = MAPS_POINTS_PER_LINK): { links: RouteMapLink[]; skipped: number } {
  const ordered = [...stops].sort((a, b) => a.seq - b.seq);
  const pts = ordered.filter((s) => s.coord && s.coord.valid) as (RouteStopView & { coord: Coord })[];
  const skipped = ordered.length - pts.length;
  const links: RouteMapLink[] = [];
  if (pts.length === 0) return { links, skipped };
  const at = (s: { coord: Coord }) => `${s.coord.lat},${s.coord.lon}`;
  if (pts.length === 1) {
    links.push({ from: pts[0]!.seq, to: pts[0]!.seq, url: directionsUrl(pts[0]!.coord), skipped: 0 });
    return { links, skipped };
  }
  for (let i = 0; i < pts.length - 1; i += perLink - 1) {
    const seg = pts.slice(i, i + perLink);
    const origin = seg[0]!, dest = seg[seg.length - 1]!;
    const mid = seg.slice(1, -1).map(at).join('|');
    const url = `https://www.google.com/maps/dir/?api=1&origin=${at(origin)}&destination=${at(dest)}${mid ? `&waypoints=${encodeURIComponent(mid)}` : ''}&travelmode=driving`;
    links.push({ from: origin.seq, to: dest.seq, url, skipped: 0 });
  }
  return { links, skipped };
}

/** KML com um Placemark por coordenada válida do produtor (lon,lat na ordem do KML). */
export function producerKml(p: Producer): string {
  const marks = validLocations(p)
    .map(
      (l) => `    <Placemark>
      <name>${esc(`${p.code} - ${p.name}`)}</name>
      <Point><coordinates>${l.lon},${l.lat},0</coordinates></Point>
    </Placemark>`,
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(`${p.code} - ${p.name}`)}</name>
${marks}
  </Document>
</kml>
`;
}

const SUPPORT_LABEL: Record<SupportKind, string> = { apoio: 'Apoio', laticinio: 'Laticínio', lavador: 'Lavador', balsa: 'Balsa', garagem: 'Garagem', outro: 'Apoio', agregada: 'Coleta agregada' };

/** Resumo da rota para o Telegram. */
export function routeSummary(r: RouteDetail, nowMs: number): string {
  const out: string[] = [`<b>Rota ${esc(r.label)}</b>`];
  const meta = [
    r.plannedAt ? `Planejada em ${fmtDateTime(r.plannedAt)}` : undefined,
    r.distanceKm !== undefined ? `${nf.format(r.distanceKm)}${NBSP}km` : undefined,
  ].filter(Boolean);
  if (meta.length) out.push(meta.join(' · '));
  out.push(`${r.producerCount} ${r.producerCount === 1 ? 'produtor' : 'produtores'} · ${r.supportCount} ${r.supportCount === 1 ? 'apoio' : 'apoios'}`);
  const invalid = r.stops.filter((s) => s.coord && !s.coord.valid).length;
  if (invalid) out.push('', `⚠️ ${invalid} parada(s) com coordenada fora da faixa no arquivo: ficam fora do mapa.`);
  const noCoord = r.stops.filter((s) => !s.coord).length;
  if (noCoord) out.push('', `⚠️ ${noCoord} parada(s) sem coordenada no arquivo: ficam fora do mapa.`);
  const fresh = freshnessLine(r.dataAsOf, nowMs);
  if (fresh) out.push('', fresh);
  return out.join('\n');
}

/** Paradas em ordem de visita, em mensagens de até ~3.500 caracteres (limite do Telegram: 4.096). */
export function routeStopsMessages(r: RouteDetail, max = 3500): string[] {
  const lines = r.stops.map((s) => {
    const label = s.kind === 'produtor'
      ? `${s.code ? `<code>${esc(s.code)}</code> ` : ''}${esc(s.name)}`
      : `${SUPPORT_LABEL[s.supportKind ?? 'apoio']}: ${esc(s.name)}`;
    return `${s.seq}. ${label}${s.coord && !s.coord.valid ? ' ⚠️' : ''}`;
  });
  const head = `<b>Rota ${esc(r.label)}</b> · paradas em ordem`;
  const chunks: string[] = [];
  let cur = head;
  for (const l of lines) {
    if (cur.length + l.length + 1 > max) {
      chunks.push(cur);
      cur = `<b>Rota ${esc(r.label)}</b> · continuação`;
    }
    cur += `\n${l}`;
  }
  chunks.push(cur);
  return chunks;
}
