export type BatchErrorCode = 'nao_encontrado' | 'estado' | 'erros' | 'arquivo' | 'duplicado' | 'tipo';

/** Erro com texto que pode ir para a tela do administrador; `code` escolhe a mensagem nas páginas. */
export class BatchError extends Error {
  constructor(message: string, readonly code: BatchErrorCode, readonly batchId?: string) {
    super(message);
    this.name = 'BatchError';
  }
}
