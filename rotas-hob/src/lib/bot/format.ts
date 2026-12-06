import type { Coord, Producer } from '../data/types';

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

function freshnessLine(dataAsOf: string | undefined, nowMs: number): string {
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

export function ficha(p: Producer, nowMs: number, routes?: { label: string; seq: number }[]): string {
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
export function directionsUrl(c: Coord): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lon}`;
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
