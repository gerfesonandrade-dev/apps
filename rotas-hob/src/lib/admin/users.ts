import type { AppUser, DataLayer } from '@/lib/data/types';

export type UserAction = 'autorizar' | 'revogar' | 'admin' | 'consulta' | 'zerar_pin';
export const USER_ACTIONS: readonly UserAction[] = ['autorizar', 'revogar', 'admin', 'consulta', 'zerar_pin'];

/** Códigos de resultado (vão na URL; nunca texto livre). */
export type UserResult =
  | 'autorizado' | 'revogado' | 'perfil' | 'pin_zerado'
  | 'inexistente' | 'proprio' | 'ultimo_admin' | 'sem_efeito' | 'invalido';

/**
 * Regras de quem pode o quê ao mexer em outro usuário. O administrador não revoga nem rebaixa
 * a si mesmo e nunca sobra o painel sem administrador ativo (senão ninguém mais autoriza).
 * Cada mudança deixa uma linha na auditoria.
 */
export async function changeUser(data: DataLayer, actor: AppUser, targetId: string, action: string): Promise<UserResult> {
  if (!(USER_ACTIONS as readonly string[]).includes(action)) return 'invalido';
  const target = await data.getUser(targetId);
  if (!target) return 'inexistente';
  const a = action as UserAction;
  const self = target.id === actor.id;

  if (a === 'revogar' || a === 'consulta') {
    if (self) return 'proprio';
    // rebaixar ou revogar outro administrador ativo: só se sobrar outro.
    if (target.role === 'admin' && target.status === 'ativo') {
      const admins = (await data.listUsers()).filter((u) => u.role === 'admin' && u.status === 'ativo');
      if (admins.length <= 1) return 'ultimo_admin';
    }
  }

  switch (a) {
    case 'autorizar':
      if (target.status === 'ativo') return 'sem_efeito';
      await data.setUserStatus(target.id, 'ativo');
      await data.audit(actor.id, 'usuario.autorizar', 'app_users', target.id, { de: target.status });
      return 'autorizado';
    case 'revogar':
      if (target.status === 'revogado') return 'sem_efeito';
      await data.setUserStatus(target.id, 'revogado');
      await data.audit(actor.id, 'usuario.revogar', 'app_users', target.id, { de: target.status });
      return 'revogado';
    case 'admin':
    case 'consulta': {
      const role = a === 'admin' ? 'admin' : 'consulta';
      if (target.role === role) return 'sem_efeito';
      await data.setUserStatus(target.id, target.status, role);
      await data.audit(actor.id, 'usuario.perfil', 'app_users', target.id, { de: target.role, para: role });
      return 'perfil';
    }
    case 'zerar_pin':
      // Apaga o PIN e a sessão: a pessoa cria outro no próximo acesso pelo bot.
      await data.savePinState(target.id, { failedAttempts: 0 });
      await data.endPanelSessions(target.id);
      await data.audit(actor.id, 'usuario.zerar_pin', 'app_users', target.id);
      return 'pin_zerado';
  }
}
