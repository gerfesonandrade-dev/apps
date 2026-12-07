'use client';
import { MessageCircle, Send, X } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

interface Msg { who: 'eu' | 'tlc' | 'erro'; text: string }
interface Btn { text: string; callback: string; sig?: string }
interface Ctx { open: (prefill?: string) => void }
const ChatCtx = createContext<Ctx>({ open: () => {} });
export const useTlcChat = () => useContext(ChatCtx);

const QUICK = ['Quantos % já coletamos hoje?', '/saidas', '/pendentes', '/semcoleta', '/alertas'];

export function TlcChatProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [buttons, setButtons] = useState<Btn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const open = useCallback((prefill?: string) => {
    setOpen(true);
    if (prefill) setText(prefill);
  }, []);

  useEffect(() => {
    if (isOpen) input.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    if (isOpen) window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [msgs, busy]);

  async function send(body: { text?: string; callback?: string; sig?: string }, shown: string) {
    if (busy) return;
    setBusy(true);
    setButtons([]);
    setMsgs((m) => [...m, { who: 'eu', text: shown }]);
    try {
      const res = await fetch('/api/tlc/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => ({}))) as { texts?: string[]; buttons?: Btn[]; erro?: string };
      if (!res.ok) throw new Error(j.erro ?? 'Não consegui falar com o SmartQuestion.');
      setMsgs((m) => [...m, ...(j.texts?.length ? j.texts : ['(sem texto na resposta)']).map((t) => ({ who: 'tlc' as const, text: t }))]);
      setButtons(j.buttons ?? []);
    } catch (e) {
      setMsgs((m) => [...m, { who: 'erro', text: e instanceof Error ? e.message : 'Erro de conexão.' }]);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <ChatCtx.Provider value={{ open }}>
      {children}
      {isOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/50" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex h-full w-full max-w-md flex-col bg-surface-raised shadow-pop">
            <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
              <div>
                <h2 id={titleId} className="m-0 text-base font-bold">Conversar com o SmartQuestion</h2>
                <p className="m-0 text-xs text-text-muted">Consultas de coleta e transporte. Só leitura: aqui nada é registrado.</p>
              </div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Fechar conversa" className="flex min-h-touch min-w-touch items-center justify-center rounded-md hover:bg-surface">
                <X aria-hidden size={20} />
              </button>
            </div>

            <div ref={log} role="log" aria-live="polite" aria-relevant="additions" className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {msgs.length === 0 && (
                <div className="space-y-3 text-sm">
                  <p className="m-0 text-text-muted">Pergunte em linguagem normal ou use um comando. Para o fechamento parcial, comece por aqui:</p>
                  <div className="flex flex-wrap gap-2">
                    {QUICK.map((q) => (
                      <button key={q} type="button" onClick={() => send({ text: q }, q)} className="min-h-touch rounded-pill border border-border-input px-3 text-sm font-medium hover:bg-surface">{q}</button>
                    ))}
                  </div>
                </div>
              )}
              {msgs.map((m, i) => (
                <div key={i} className={m.who === 'eu' ? 'flex justify-end' : 'flex'}>
                  <p className={`m-0 max-w-[90%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${
                    m.who === 'eu' ? 'bg-accent text-on-accent' : m.who === 'erro' ? 'bg-danger-subtle text-on-danger-subtle' : 'bg-surface text-text'
                  }`}>{m.text}</p>
                </div>
              ))}
              {busy && <p className="m-0 text-sm text-text-muted" role="status">O SmartQuestion está consultando…</p>}
              {buttons.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {buttons.map((b) => (
                    <button key={b.callback} type="button" onClick={() => send({ callback: b.callback, ...(b.sig ? { sig: b.sig } : {}) }, b.text)} className="min-h-touch rounded-pill border border-border-input px-3 text-sm font-medium hover:bg-surface">{b.text}</button>
                  ))}
                </div>
              )}
            </div>

            <form
              className="flex gap-2 border-t border-border p-4"
              onSubmit={(e) => {
                e.preventDefault();
                const t = text.trim();
                if (!t) return;
                setText('');
                void send({ text: t }, t);
              }}
            >
              <label htmlFor={`${titleId}-in`} className="sr-only">Mensagem para o SmartQuestion</label>
              <input id={`${titleId}-in`} ref={input} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} autoComplete="off" placeholder="Ex.: quantos % já coletamos hoje?" className="min-h-touch min-w-0 flex-1 rounded-md border border-border-input bg-bg px-3 text-sm" />
              <button type="submit" disabled={busy || !text.trim()} className="flex min-h-touch min-w-touch items-center justify-center rounded-md bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50" aria-label="Enviar">
                <Send aria-hidden size={18} />
              </button>
            </form>
          </div>
        </div>
      )}
    </ChatCtx.Provider>
  );
}

export function OpenChatButton({ prefill, children, variant = 'primary', className = '', label }: { prefill?: string; children: ReactNode; variant?: 'primary' | 'quiet' | 'icon'; className?: string; label?: string }) {
  const { open } = useTlcChat();
  const base = 'inline-flex min-h-touch items-center justify-center gap-2 rounded-md px-4 text-sm font-semibold';
  const cls = variant === 'primary' ? 'bg-accent text-on-accent hover:bg-accent-hover' : variant === 'quiet' ? 'border border-border-input hover:bg-surface' : 'min-w-touch hover:bg-surface px-0';
  return (
    <button type="button" aria-label={label} onClick={() => open(prefill)} className={`${base} ${cls} ${className}`}>
      <MessageCircle aria-hidden size={18} />
      {children}
    </button>
  );
}
