/** Rótulos legíveis das ações da trilha de auditoria. Ação desconhecida aparece como veio. */
export const AUDIT_LABEL: Record<string, string> = {
  'usuario.autorizar': 'Autorizou o acesso de',
  'usuario.revogar': 'Revogou o acesso de',
  'usuario.perfil': 'Mudou o perfil de',
  'usuario.zerar_pin': 'Zerou o PIN de',
  'importacao.aplicar': 'Aplicou o envio',
  'importacao.arquivar': 'Arquivou o envio',
  'importacao.restaurar': 'Restaurou o envio',
  'importacao.descartar': 'Descartou o envio',
  'importacao.expirar': 'Apagou envios não aplicados com mais de 7 dias',
  'importacao.falha': 'Falha inesperada num envio (etapa e tipo do erro nos detalhes)',
  'importacao.conferir': 'Enviou e conferiu o envio',
  'rota.baixar_kml': 'Baixou o KML da rota',
  'produtor.apagar': 'Apagou um produtor (a pedido do titular)',
  'config.salvar': 'Salvou as configurações',
  'painel.entrar': 'Entrou no painel',
  'painel.link': 'Pediu o link do painel',
};

/** Grupos para o filtro da tela: prefixo da ação → rótulo. */
export const AUDIT_GROUPS: Record<string, string> = {
  usuario: 'Usuários',
  importacao: 'Envios',
  rota: 'Rotas',
  produtor: 'Produtores',
  config: 'Configurações',
  painel: 'Acesso ao painel',
};

/** Detalhes (meta) só com valores simples e curtos; nada de objeto aninhado nem texto longo. */
export function metaPairs(meta: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(meta)) {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      out.push(`${k}: ${String(v).slice(0, 60)}`);
    }
  }
  return out.slice(0, 6);
}
