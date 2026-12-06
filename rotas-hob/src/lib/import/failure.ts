// Falha inesperada num envio (conferir, aplicar, arquivar, restaurar, descartar): fica na auditoria e
// o administrador é avisado. Erro de uso (arquivo repetido, estado errado, arquivo inválido) NÃO entra:
// esse a tela já explica para quem enviou.
import type { DataLayer } from '../data/types';

export type ImportStage = 'conferir' | 'aplicar' | 'arquivar' | 'restaurar' | 'descartar';

export const STAGE_LABEL: Record<ImportStage, string> = {
  conferir: 'a conferência', aplicar: 'a aplicação', arquivar: 'o arquivamento', restaurar: 'a restauração', descartar: 'o descarte',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Registra a falha e avisa os administradores. Nunca lança (quem chama já está tratando um erro) e
 * nunca grava a mensagem do erro: ela pode trazer pedaço do arquivo, com nome ou coordenada.
 */
export async function reportImportFailure(
  data: DataLayer,
  info: { stage: ImportStage; error: unknown; actorId?: string | null; batchId?: string },
  alert?: (text: string) => Promise<void>,
): Promise<void> {
  const err = info.error as { name?: unknown; code?: unknown } | null;
  const tipo = typeof err?.name === 'string' ? err.name.slice(0, 40) : 'Erro';
  const codigo = typeof err?.code === 'string' && /^[A-Za-z0-9_]{1,12}$/.test(err.code) ? err.code : undefined;
  const batch = info.batchId && UUID.test(info.batchId) ? info.batchId : undefined;
  try {
    await data.audit(info.actorId ?? null, 'importacao.falha', batch ? 'import_batches' : undefined, batch, {
      etapa: info.stage, tipo, ...(codigo ? { codigo } : {}),
    });
  } catch {
    /* sem banco não há onde registrar; o console.error de quem chamou fica */
  }
  if (!alert) return;
  try {
    await alert(
      `⚠️ <b>Falha em ${STAGE_LABEL[info.stage]} de um envio.</b>\nErro: ${tipo}${codigo ? ` (${codigo})` : ''}.` +
        (batch ? `\nEnvio: <code>${batch.slice(0, 8)}</code>.` : '') +
        '\nDetalhes na Auditoria do painel.',
    );
  } catch {
    /* aviso é extra: não pode derrubar o fluxo */
  }
}

/** Falha registrada nos últimos `days` dias (para o aviso no Início). */
export async function recentImportFailure(data: DataLayer, nowMs: number, days = 7): Promise<{ at: number; etapa?: string } | null> {
  const { items } = await data.listAudit({ prefix: 'importacao.falha', limit: 1 });
  const f = items[0];
  if (!f || f.at < nowMs - days * 86_400_000) return null;
  return { at: f.at, ...(typeof f.meta.etapa === 'string' ? { etapa: f.meta.etapa } : {}) };
}
