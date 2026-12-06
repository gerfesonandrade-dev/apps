import { describe, expect, it } from 'vitest';
import { MemoryData } from '@/lib/data/memory';
import { parseSettingsForm, sanitizeSetting, SETTING_DEFS } from '@/lib/settings';

function form(over: Record<string, string> = {}) {
  const f = new FormData();
  for (const d of SETTING_DEFS) f.set(d.key, over[d.key] ?? String(d.def));
  return f;
}

describe('configurações: validação', () => {
  it('aceita os padrões', () => {
    const r = parseSettingsForm(form());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.values['pin.inatividade_min']).toBe(30);
  });
  it.each([['abc'], [''], ['1.5'], ['-3'], ['0'], ['99999'], ['1e2'], [' 7 x']])('rejeita %j e diz qual campo', (v) => {
    const r = parseSettingsForm(form({ 'busca.pagina': v }));
    expect(r).toEqual({ ok: false, field: 'busca.pagina' });
  });
  it('limites: aceita as pontas, rejeita um além', () => {
    for (const d of SETTING_DEFS) {
      expect(parseSettingsForm(form({ [d.key]: String(d.min) })).ok).toBe(true);
      expect(parseSettingsForm(form({ [d.key]: String(d.max) })).ok).toBe(true);
      expect(parseSettingsForm(form({ [d.key]: String(d.min - 1) })).ok).toBe(false);
      expect(parseSettingsForm(form({ [d.key]: String(d.max + 1) })).ok).toBe(false);
    }
  });
  it('valor do banco fora da faixa ou de outro tipo é ignorado', () => {
    expect(sanitizeSetting('busca.pagina', 8)).toBe(8);
    expect(sanitizeSetting('busca.pagina', '12')).toBe(12);
    expect(sanitizeSetting('busca.pagina', 500)).toBeUndefined();
    expect(sanitizeSetting('busca.pagina', 'x')).toBeUndefined();
    expect(sanitizeSetting('busca.pagina', null)).toBeUndefined();
    expect(sanitizeSetting('busca.pagina', 4.5)).toBeUndefined();
  });
  it('guardar na memória audita só o que mudou', async () => {
    const d = new MemoryData();
    await d.saveSettings('u1', { 'busca.pagina': 10 });
    await d.saveSettings('u1', { 'busca.pagina': 10, 'pin.erros_max': 4 });
    await d.saveSettings('u1', { 'busca.pagina': 8 }); // volta ao padrão
    await d.saveSettings('u1', { 'pin.erros_max': 4 }); // sem mudança
    expect(d.auditLog.map((a) => a.meta)).toEqual([{ 'busca.pagina': '8 → 10' }, { 'pin.erros_max': '5 → 4' }, { 'busca.pagina': '10 → 8' }]);
    expect(await d.getSettings()).toEqual({ 'busca.pagina': 8, 'pin.erros_max': 4 });
  });
});
