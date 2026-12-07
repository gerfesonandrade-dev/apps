import { NextResponse } from 'next/server';
import { getSql } from '@/lib/db';

export const dynamic = 'force-dynamic';

/**
 * Verificação de saúde para o provedor de hospedagem e para conferir a conexão com o banco depois
 * do deploy. Não devolve detalhe nenhum (nem o texto do erro): só "ok" ou "falhou".
 */
export async function GET() {
  const h = { 'Cache-Control': 'no-store' };
  if (!process.env.DATABASE_URL) return NextResponse.json({ ok: false }, { status: 503, headers: h });
  try {
    await getSql()`select 1`;
    return NextResponse.json({ ok: true }, { headers: h });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503, headers: h });
  }
}
