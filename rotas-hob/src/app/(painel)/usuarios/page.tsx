import type { Metadata } from 'next';
import { Users } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { StatusChip } from '@/components/ui/StatusChip';
import { getData } from '@/lib/data';
import type { AppUser } from '@/lib/data/types';
import { requireAdmin } from '@/lib/panel';
import { mudarUsuario } from './actions';

export const metadata: Metadata = { title: 'Usuários' };
export const dynamic = 'force-dynamic';

const RESULT: Record<string, { variant: 'success' | 'warning' | 'error' | 'info'; text: string }> = {
  autorizado: { variant: 'success', text: 'Acesso liberado.' },
  revogado: { variant: 'success', text: 'Acesso revogado. As sessões dessa pessoa foram encerradas.' },
  perfil: { variant: 'success', text: 'Perfil alterado.' },
  pin_zerado: { variant: 'success', text: 'PIN zerado. A pessoa cria outro no próximo acesso pelo bot.' },
  sem_efeito: { variant: 'info', text: 'Nada mudou: a pessoa já estava assim.' },
  proprio: { variant: 'warning', text: 'Você não pode revogar nem rebaixar o próprio acesso.' },
  ultimo_admin: { variant: 'warning', text: 'Precisa sobrar pelo menos um administrador ativo.' },
  inexistente: { variant: 'error', text: 'Usuário não encontrado.' },
  invalido: { variant: 'error', text: 'Ação inválida.' },
  falha: { variant: 'error', text: 'Não foi possível concluir. Tente de novo.' },
};

type Row = AppUser & { hasPin: boolean };

function Act({ id, acao, children, variant = 'secondary' }: { id: string; acao: string; children: React.ReactNode; variant?: 'secondary' | 'danger' }) {
  return (
    <form action={mudarUsuario}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="acao" value={acao} />
      <Button type="submit" variant={variant}>{children}</Button>
    </form>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ r?: string }> }) {
  const me = await requireAdmin();
  const { r } = await searchParams;
  const data = getData();
  const users = await data.listUsers();
  const rows: Row[] = await Promise.all(users.map(async (u) => ({ ...u, hasPin: !!(await data.getPinState(u.id)).pinHash })));
  const result = r ? RESULT[r] : undefined;

  const columns: Column<Row>[] = [
    {
      key: 'name', header: 'Pessoa', primary: true,
      cell: (u) => (
        <span>
          <span className="font-semibold">{u.displayName}</span>
          {u.id === me.id && <span className="ml-2 text-xs text-text-muted">(você)</span>}
          <span className="block text-xs text-text-muted">ID {u.telegramId}{u.handle ? ` · @${u.handle}` : ''}</span>
        </span>
      ),
    },
    { key: 'status', header: 'Situação', cell: (u) => <StatusChip status={u.status} /> },
    { key: 'role', header: 'Perfil', cell: (u) => (u.role === 'admin' ? 'Administrador' : 'Consulta') },
    { key: 'pin', header: 'PIN', cell: (u) => (u.hasPin ? 'definido' : 'não definido') },
    {
      key: 'acoes', header: 'Ações',
      cell: (u) => (
        <div className="flex flex-wrap items-center gap-2">
          {u.status !== 'ativo' && <Act id={u.id} acao="autorizar">{u.status === 'revogado' ? 'Autorizar de novo' : 'Autorizar'}</Act>}
          {u.status === 'ativo' && u.role === 'consulta' && <Act id={u.id} acao="admin">Tornar administrador</Act>}
          {u.status === 'ativo' && u.role === 'admin' && u.id !== me.id && <Act id={u.id} acao="consulta">Passar para consulta</Act>}
          {u.hasPin && <Act id={u.id} acao="zerar_pin">Zerar PIN</Act>}
          {u.status !== 'revogado' && u.id !== me.id && <Act id={u.id} acao="revogar" variant="danger">Revogar</Act>}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader eyebrow="Acesso" title="Usuários">
        <p className="mb-0 mt-2 text-sm text-text-muted">
          Para liberar alguém, peça o ID pelo comando /meuid no bot e use /autorizar ID. Quem pediu acesso e ainda não foi liberado aparece como pendente.
        </p>
      </PageHeader>
      {result && <div className="mb-4"><Alert variant={result.variant}>{result.text}</Alert></div>}
      {rows.length === 0 ? (
        <EmptyState icon={Users} title="Nenhum usuário ainda">O primeiro administrador é criado pelo comando de configuração do bot.</EmptyState>
      ) : (
        <DataTable caption="Usuários" columns={columns} rows={rows} rowKey={(u) => u.id} />
      )}
    </>
  );
}
