import { beforeEach, describe, expect, it } from 'vitest';
import { changeUser } from '@/lib/admin/users';
import { metaPairs } from '@/lib/admin/audit';
import { MemoryData } from '@/lib/data/memory';
import type { AppUser } from '@/lib/data/types';

let data: MemoryData;
let admin: AppUser;
let admin2: AppUser;
let maria: AppUser;

beforeEach(async () => {
  data = new MemoryData();
  admin = await data.createUser({ telegramId: 1, displayName: 'Adm Um', role: 'admin', status: 'ativo' });
  maria = await data.createUser({ telegramId: 2, displayName: 'Maria', role: 'consulta', status: 'pendente' });
  admin2 = await data.createUser({ telegramId: 3, displayName: 'Adm Dois', role: 'admin', status: 'ativo' });
});

const actions = () => data.auditLog.map((a) => a.action);

describe('usuários: regras de administração', () => {
  it('autoriza pendente e registra na auditoria', async () => {
    expect(await changeUser(data, admin, maria.id, 'autorizar')).toBe('autorizado');
    expect((await data.getUser(maria.id))?.status).toBe('ativo');
    expect(actions()).toContain('usuario.autorizar');
    expect(data.auditLog.at(-1)?.actorId).toBe(admin.id);
  });

  it('autorizar quem já está ativo não muda nada nem audita', async () => {
    await changeUser(data, admin, maria.id, 'autorizar');
    const n = data.auditLog.length;
    expect(await changeUser(data, admin, maria.id, 'autorizar')).toBe('sem_efeito');
    expect(data.auditLog.length).toBe(n);
  });

  it('revogar encerra a sessão do painel', async () => {
    await changeUser(data, admin, maria.id, 'autorizar');
    const { token } = await data.createPanelSession(maria.id, 60_000);
    expect(await data.getPanelSession(token)).not.toBeNull();
    expect(await changeUser(data, admin, maria.id, 'revogar')).toBe('revogado');
    expect(await data.getPanelSession(token)).toBeNull();
  });

  it('não revoga nem rebaixa a si mesmo', async () => {
    expect(await changeUser(data, admin, admin.id, 'revogar')).toBe('proprio');
    expect(await changeUser(data, admin, admin.id, 'consulta')).toBe('proprio');
    expect((await data.getUser(admin.id))?.status).toBe('ativo');
  });

  it('nunca deixa o painel sem administrador ativo', async () => {
    expect(await changeUser(data, admin, admin2.id, 'revogar')).toBe('revogado'); // sobra o admin 1
    // agora admin2 está revogado; admin 1 é o único: outro admin ativo não existe para ser rebaixado por ele.
    const admin3 = await data.createUser({ telegramId: 4, displayName: 'Adm Três', role: 'admin', status: 'ativo' });
    expect(await changeUser(data, admin3, admin.id, 'consulta')).toBe('perfil'); // sobra o admin 3
    expect(await changeUser(data, admin, admin3.id, 'revogar')).toBe('ultimo_admin'); // admin 1 virou consulta, mas age como ator: o alvo é o único admin
    expect((await data.getUser(admin3.id))?.status).toBe('ativo');
  });

  it('muda o perfil e audita de/para', async () => {
    await changeUser(data, admin, maria.id, 'autorizar');
    expect(await changeUser(data, admin, maria.id, 'admin')).toBe('perfil');
    expect((await data.getUser(maria.id))?.role).toBe('admin');
    expect(data.auditLog.at(-1)?.meta).toEqual({ de: 'consulta', para: 'admin' });
    expect(await changeUser(data, admin, maria.id, 'admin')).toBe('sem_efeito');
  });

  it('zerar PIN apaga o PIN e a sessão, mas não o acesso', async () => {
    await changeUser(data, admin, maria.id, 'autorizar');
    await data.savePinState(maria.id, { pinHash: 'x', failedAttempts: 2, sessionExpiresAt: Date.now() + 60_000 });
    const { token } = await data.createPanelSession(maria.id, 60_000);
    expect(await changeUser(data, admin, maria.id, 'zerar_pin')).toBe('pin_zerado');
    const pin = await data.getPinState(maria.id);
    expect(pin.pinHash).toBeUndefined();
    expect(pin.failedAttempts).toBe(0);
    expect(await data.getPanelSession(token)).toBeNull();
    expect((await data.getUser(maria.id))?.status).toBe('ativo');
  });

  it('rejeita ação desconhecida e usuário inexistente', async () => {
    expect(await changeUser(data, admin, maria.id, 'apagar')).toBe('invalido');
    expect(await changeUser(data, admin, 'nao-existe', 'revogar')).toBe('inexistente');
  });
});

describe('auditoria: leitura', () => {
  it('lista do mais recente para o mais antigo, com nome de quem fez e filtro por grupo', async () => {
    await data.audit(admin.id, 'usuario.autorizar', 'app_users', maria.id);
    await data.audit(admin.id, 'rota.baixar_kml', 'routes', 'r-1');
    await data.audit(null, 'painel.entrar');
    const all = await data.listAudit();
    expect(all.total).toBe(3);
    expect(all.items.map((e) => e.action)).toEqual(['painel.entrar', 'rota.baixar_kml', 'usuario.autorizar']);
    expect(all.items[1]?.actorName).toBe('Adm Um');
    expect(all.items[0]?.actorName).toBeUndefined();
    const u = await data.listAudit({ prefix: 'usuario' });
    expect(u.items.map((e) => e.action)).toEqual(['usuario.autorizar']);
    expect((await data.listAudit({ limit: 1, offset: 1 })).items[0]?.action).toBe('rota.baixar_kml');
  });

  it('mostra só detalhes simples e curtos', () => {
    expect(metaPairs({ de: 'pendente', n: 3, obj: { a: 1 }, longo: 'x'.repeat(200) })).toEqual(['de: pendente', 'n: 3', `longo: ${'x'.repeat(60)}`]);
  });
});
