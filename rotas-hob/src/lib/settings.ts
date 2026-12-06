/** Ajustes que o administrador muda no painel. A chave é a mesma da tabela `app_settings`. */
export type SettingKey = 'pin.inatividade_min' | 'pin.erros_max' | 'pin.bloqueio_min' | 'busca.pagina' | 'busca.por_minuto' | 'dados.alerta_dias';
export type Settings = Partial<Record<SettingKey, number>>;

export interface SettingDef {
  key: SettingKey;
  label: string;
  help: string;
  unit: string;
  min: number;
  max: number;
  def: number;
}

export const SETTING_DEFS: readonly SettingDef[] = [
  { key: 'pin.inatividade_min', label: 'Sessão do PIN', help: 'Minutos sem usar o bot até pedir o PIN de novo.', unit: 'minutos', min: 5, max: 240, def: 30 },
  { key: 'pin.erros_max', label: 'Erros de PIN antes de bloquear', help: 'Quantos PINs errados seguidos até bloquear a pessoa por um tempo.', unit: 'erros', min: 3, max: 10, def: 5 },
  { key: 'pin.bloqueio_min', label: 'Tempo de bloqueio', help: 'Por quanto tempo a pessoa fica sem poder tentar o PIN.', unit: 'minutos', min: 1, max: 120, def: 15 },
  { key: 'busca.pagina', label: 'Resultados por página na busca', help: 'Quantos produtores aparecem por vez no bot.', unit: 'resultados', min: 3, max: 20, def: 8 },
  { key: 'busca.por_minuto', label: 'Limite de buscas por minuto', help: 'Por pessoa. Protege a base de uso exagerado.', unit: 'buscas', min: 5, max: 120, def: 30 },
  { key: 'dados.alerta_dias', label: 'Aviso de dados desatualizados', help: 'Depois de quantos dias sem enviar produtores novos o administrador é avisado (Início e Telegram).', unit: 'dias', min: 1, max: 90, def: 7 },
];

export const SETTING_KEYS: readonly SettingKey[] = SETTING_DEFS.map((d) => d.key);

/**
 * Lê o formulário. Aceita só número inteiro dentro da faixa; qualquer campo fora disso
 * invalida o envio inteiro (nada é salvo pela metade nem "corrigido" sem avisar).
 */
export function parseSettingsForm(form: FormData): { ok: true; values: Settings } | { ok: false; field: SettingKey } {
  const values: Settings = {};
  for (const d of SETTING_DEFS) {
    const raw = String(form.get(d.key) ?? '').trim();
    if (!/^\d{1,4}$/.test(raw)) return { ok: false, field: d.key };
    const n = Number(raw);
    if (n < d.min || n > d.max) return { ok: false, field: d.key };
    values[d.key] = n;
  }
  return { ok: true, values };
}

/** Valor vindo do banco: ignora o que não for inteiro na faixa (cai no padrão do bot). */
export function sanitizeSetting(key: SettingKey, v: unknown): number | undefined {
  const d = SETTING_DEFS.find((x) => x.key === key);
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return d && Number.isInteger(n) && n >= d.min && n <= d.max ? n : undefined;
}
