// Registra (ou confere) o webhook do bot no Telegram.
// Uso:  TELEGRAM_BOT_TOKEN=... TELEGRAM_WEBHOOK_SECRET=... APP_URL=https://seu-painel.vercel.app node scripts/set-webhook.mjs
//       node scripts/set-webhook.mjs --info      (mostra o estado atual, sem mudar nada)
//       node scripts/set-webhook.mjs --delete    (remove o webhook)
// Rode no SEU computador: o token do bot não deve passar por chat nem ficar em arquivo.
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { console.error('TELEGRAM_BOT_TOKEN ausente'); process.exit(2); }
const api = (method, body) => fetch(`https://api.telegram.org/bot${token}/${method}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}),
}).then((r) => r.json());

const arg = process.argv[2];
if (arg === '--info') {
  const r = await api('getWebhookInfo');
  const i = r.result ?? {};
  console.log(JSON.stringify({ ok: r.ok, url: i.url, pendentes: i.pending_update_count, ultimoErro: i.last_error_message, ultimoErroEm: i.last_error_date ? new Date(i.last_error_date * 1000).toISOString() : undefined, permitidos: i.allowed_updates }, null, 2));
  process.exit(r.ok ? 0 : 1);
}
if (arg === '--delete') {
  const r = await api('deleteWebhook', { drop_pending_updates: false });
  console.log(r.ok ? 'webhook removido' : `falhou: ${r.description}`);
  process.exit(r.ok ? 0 : 1);
}

const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const base = (process.env.APP_URL ?? '').replace(/\/$/, '');
if (!secret || !/^[A-Za-z0-9_-]{1,256}$/.test(secret)) { console.error('TELEGRAM_WEBHOOK_SECRET ausente ou com caracteres fora de A-Z a-z 0-9 _ -'); process.exit(2); }
if (!/^https:\/\/[^/\s]+$/.test(base)) { console.error('APP_URL precisa ser https://dominio, sem barra no fim'); process.exit(2); }

const r = await api('setWebhook', {
  url: `${base}/api/telegram/webhook`,
  secret_token: secret,
  allowed_updates: ['message', 'callback_query'],
  max_connections: 10,
});
console.log(r.ok ? `webhook registrado em ${base}/api/telegram/webhook` : `falhou: ${r.description}`);
process.exit(r.ok ? 0 : 1);
