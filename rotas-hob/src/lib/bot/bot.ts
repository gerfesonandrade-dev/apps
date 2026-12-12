import { Bot, Context, InlineKeyboard, InputFile } from 'grammy';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AppUser, DataLayer, PinState, Producer, RouteDetail } from '../data/types';
import { changeUser } from '../admin/users';
import {
  buttonLabel, directionsUrl, esc, ficha, fmtDate, fmtDistance, fmtTime, producerKml, routeMapLinks, routeStopsMessages, routeSummary, supportText, validLocations,
} from './format';
import { M } from './messages';
import type { SupportPointView } from '../data/types';
import { hashPin, PIN_RE, verifyPin } from './pin';

export interface BotConfig {
  pepper: string;
  bootstrapCode?: string;
  now?: () => number;
  sessionMinutes?: number;
  maxFailures?: number;
  lockMinutes?: number;
  searchesPerMinute?: number;
  pageSize?: number;
  /** endereço público do painel (https://...). Sem ele, /painel avisa que não está configurado. */
  panelUrl?: string;
  panelLinkMinutes?: number;
}

interface Opts {
  token: string;
  data: DataLayer;
  config: BotConfig;
  /** última coleta do produtor no SmartQuestion (tempo real); opcional e nunca pode travar a ficha */
  live?: (code: string) => Promise<string | undefined>;
  /** em testes: evita a chamada getMe. */
  botInfo?: ConstructorParameters<typeof Bot>[1] extends infer O ? (O extends { botInfo?: infer B } ? B : never) : never;
}

const HTML = { parse_mode: 'HTML' as const, link_preview_options: { is_disabled: true } };

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createBot({ token, data, config, botInfo, live }: Opts): Bot {
  const now = config.now ?? Date.now;
  // Valores do painel (Configurações) valem sobre os do código; sem ajuste salvo, vale o padrão.
  let sessionMs = (config.sessionMinutes ?? 30) * 60_000;
  let maxFailures = config.maxFailures ?? 5;
  let lockMs = (config.lockMinutes ?? 15) * 60_000;
  let perMinute = config.searchesPerMinute ?? 30;
  let pageSize = config.pageSize ?? 8;

  const bot = new Bot(token, botInfo ? { botInfo } : undefined);

  // ---- idempotência: o Telegram reentrega; update já tratado é ignorado
  bot.use(async (ctx, next) => {
    const id = ctx.update.update_id;
    if (!(await data.claimUpdate(id))) return;
    await next();
    await data.finishUpdate(id);
  });

  // ---- ajustes do painel, lidos a cada update (uma consulta pequena)
  bot.use(async (_ctx, next) => {
    const s = await data.getSettings();
    sessionMs = (s['pin.inatividade_min'] ?? config.sessionMinutes ?? 30) * 60_000;
    maxFailures = s['pin.erros_max'] ?? config.maxFailures ?? 5;
    lockMs = (s['pin.bloqueio_min'] ?? config.lockMinutes ?? 15) * 60_000;
    pageSize = s['busca.pagina'] ?? config.pageSize ?? 8;
    perMinute = s['busca.por_minuto'] ?? config.searchesPerMinute ?? 30;
    await next();
  });

  // ---- só conversa privada
  bot.use(async (ctx, next) => {
    if (ctx.chat && ctx.chat.type !== 'private') {
      await ctx.reply(M.group);
      return;
    }
    await next();
  });

  const reply = (ctx: Context, text: string, kb?: InlineKeyboard) =>
    ctx.reply(text, { ...HTML, ...(kb ? { reply_markup: kb } : {}) });

  /** Apaga a mensagem do usuário (PIN, código). Se falhar, avisa para ele apagar. */
  async function eraseUserMessage(ctx: Context): Promise<void> {
    const chatId = ctx.chat?.id;
    const messageId = ctx.message?.message_id;
    if (chatId === undefined || messageId === undefined) return;
    try {
      await ctx.api.deleteMessage(chatId, messageId);
    } catch {
      await reply(ctx, M.couldNotDelete);
    }
  }

  async function notifyAdmins(text: string, keyboard?: (admin: AppUser) => Promise<InlineKeyboard>): Promise<void> {
    for (const u of await data.listUsers()) {
      if (u.role === 'admin' && u.status === 'ativo') {
        try {
          await bot.api.sendMessage(u.telegramId, text, keyboard ? { ...HTML, reply_markup: await keyboard(u) } : HTML);
        } catch {
          /* admin que bloqueou o bot não derruba o fluxo */
        }
      }
    }
  }

  // ---- usuário e sessão
  async function currentUser(ctx: Context): Promise<AppUser | null> {
    const from = ctx.from;
    return from ? data.getUserByTelegramId(from.id) : null;
  }

  type Gate =
    | { ok: true; user: AppUser; pin: PinState }
    | { ok: false };

  /**
   * Porta de entrada de toda consulta e de todo botão: exige usuário ativo e sessão de PIN
   * válida. Quando a sessão não vale, o próprio texto digitado é tratado como PIN.
   */
  async function gate(ctx: Context, opts: { treatTextAsPin: boolean }): Promise<Gate> {
    const user = await currentUser(ctx);
    if (!user || user.status === 'pendente') {
      await reply(ctx, M.notAuthorized);
      return { ok: false };
    }
    if (user.status === 'revogado') {
      await reply(ctx, M.revoked);
      return { ok: false };
    }
    let pin = await data.getPinState(user.id);
    const t = now();

    if (pin.lockedUntil && pin.lockedUntil > t) {
      await reply(ctx, M.locked(fmtTime(pin.lockedUntil)));
      return { ok: false };
    }
    if (pin.lockedUntil && pin.lockedUntil <= t) {
      pin = { ...pin, lockedUntil: undefined, failedAttempts: 0 };
      await data.savePinState(user.id, pin);
    }

    // ainda sem PIN: criar
    if (!pin.pinHash) {
      if (opts.treatTextAsPin) await handleCreatePin(ctx, user, pin);
      else await reply(ctx, M.createPin);
      return { ok: false };
    }

    if (pin.sessionExpiresAt && pin.sessionExpiresAt > t) {
      // renovação por uso
      pin = { ...pin, sessionExpiresAt: t + sessionMs };
      await data.savePinState(user.id, pin);
      return { ok: true, user, pin };
    }

    // sessão ausente ou vencida
    const text = ctx.message?.text?.trim();
    if (opts.treatTextAsPin && text && PIN_RE.test(text)) {
      await handleEnterPin(ctx, user, pin, text);
      return { ok: false };
    }
    if (opts.treatTextAsPin && text) {
      const q = text.slice(0, 80);
      await data.savePinState(user.id, { ...pin, resumeQuery: q });
      await reply(ctx, M.sessionExpired(esc(q)));
    } else {
      await reply(ctx, M.askPin);
    }
    return { ok: false };
  }

  async function handleCreatePin(ctx: Context, user: AppUser, pin: PinState): Promise<void> {
    const text = ctx.message?.text?.trim() ?? '';
    if (!PIN_RE.test(text)) {
      await reply(ctx, M.pinFormat);
      return;
    }
    await eraseUserMessage(ctx);
    if (!pin.pendingHash) {
      await data.savePinState(user.id, { ...pin, pendingHash: await hashPin(text, config.pepper) });
      await reply(ctx, M.confirmPin);
      return;
    }
    if (await verifyPin(pin.pendingHash, text, config.pepper)) {
      await data.savePinState(user.id, {
        failedAttempts: 0,
        pinHash: pin.pendingHash,
        sessionExpiresAt: now() + sessionMs,
      });
      await reply(ctx, M.pinCreated);
    } else {
      await data.savePinState(user.id, { ...pin, pendingHash: undefined });
      await reply(ctx, M.pinMismatch);
    }
  }

  async function handleEnterPin(ctx: Context, user: AppUser, pin: PinState, text: string): Promise<void> {
    await eraseUserMessage(ctx);
    if (pin.pinHash && (await verifyPin(pin.pinHash, text, config.pepper))) {
      const resume = pin.resumeQuery;
      await data.savePinState(user.id, {
        ...pin,
        failedAttempts: 0,
        lockedUntil: undefined,
        resumeQuery: undefined,
        sessionExpiresAt: now() + sessionMs,
      });
      await reply(ctx, M.pinOk);
      if (resume) await runSearch(ctx, user, resume, 0);
      return;
    }
    const failed = pin.failedAttempts + 1;
    if (failed >= maxFailures) {
      const until = now() + lockMs;
      await data.savePinState(user.id, { ...pin, failedAttempts: 0, lockedUntil: until });
      await reply(ctx, M.locked(fmtTime(until)));
    } else {
      await data.savePinState(user.id, { ...pin, failedAttempts: failed });
      await reply(ctx, M.pinWrong(maxFailures - failed));
    }
  }

  // ---- comandos
  bot.command('meuid', async (ctx) => {
    await reply(ctx, `Seu ID no Telegram: <code>${ctx.from?.id}</code>`);
  });

  bot.command('ajuda', async (ctx) => {
    await reply(ctx, M.welcome);
  });

  bot.command('start', async (ctx) => {
    const from = ctx.from;
    if (!from) return;
    let user = await data.getUserByTelegramId(from.id);
    if (!user) {
      const newUser = (user = await data.createUser({
        telegramId: from.id,
        handle: from.username,
        displayName: [from.first_name, from.last_name].filter(Boolean).join(' ') || `ID ${from.id}`,
        role: 'consulta',
        status: 'pendente',
      }));
      await notifyAdmins(
        `Novo pedido de acesso: <b>${esc(user.displayName)}</b>` +
          (from.username ? ` (@${esc(from.username)})` : '') +
          `\nID <code>${from.id}</code>. Para liberar pelo comando: /autorizar ${from.id}`,
        // cada administrador recebe os próprios botões (o token é de quem o recebe)
        async (admin) => {
          const mk = (action: string) =>
            data.createCallbackToken({ userId: admin.id, action, payload: { target: newUser.id }, expiresAt: now() + 3 * 86_400_000 });
          return new InlineKeyboard()
            .text('✅ Aprovar', `t:${await mk('acesso_aprovar')}`)
            .text('✖ Recusar', `t:${await mk('acesso_recusar')}`);
        },
      );
    }
    if (user.status !== 'ativo') {
      await reply(ctx, user.status === 'revogado' ? M.revoked : M.notAuthorized);
      return;
    }
    const pin = await data.getPinState(user.id);
    if (!pin.pinHash) {
      await reply(ctx, M.createPin);
      return;
    }
    await reply(ctx, M.welcome);
  });

  // Primeiro administrador: código de uso único guardado no servidor.
  const activateMisses = new Map<number, number[]>();
  bot.command('ativar', async (ctx) => {
    const from = ctx.from;
    if (!from) return;
    const code = ctx.match.trim();
    await eraseUserMessage(ctx); // o código é segredo; não fica no histórico do chat
    const expected = config.bootstrapCode;
    // chute de código: 5 erros por pessoa em 15 minutos bloqueiam novas tentativas (memória do processo)
    const bad = (activateMisses.get(from.id) ?? []).filter((t) => now() - t < 900_000);
    if (bad.length >= 5) {
      await reply(ctx, M.activateInvalid);
      return;
    }
    if (!expected || (await data.hasAdmin()) || !safeEqual(code, expected)) {
      activateMisses.set(from.id, [...bad, now()]);
      await reply(ctx, M.activateInvalid);
      return;
    }
    activateMisses.delete(from.id);
    let user = await data.getUserByTelegramId(from.id);
    if (!user) {
      user = await data.createUser({
        telegramId: from.id,
        handle: from.username,
        displayName: [from.first_name, from.last_name].filter(Boolean).join(' ') || `ID ${from.id}`,
        role: 'admin',
        status: 'ativo',
      });
    } else {
      await data.setUserStatus(user.id, 'ativo', 'admin');
    }
    await reply(ctx, M.adminCreated);
    const pin = await data.getPinState(user.id);
    if (!pin.pinHash) await reply(ctx, M.createPin);
  });

  bot.command('pin', async (ctx) => {
    const g = await gate(ctx, { treatTextAsPin: false });
    if (!g.ok) return;
    // Quem tem sessão válida pode definir outro PIN: zera o atual e abre a criação.
    await data.savePinState(g.user.id, { failedAttempts: 0, sessionExpiresAt: undefined });
    await reply(ctx, M.createPin);
  });

  bot.command('sair', async (ctx) => {
    const user = await currentUser(ctx);
    if (!user) return;
    const pin = await data.getPinState(user.id);
    await data.savePinState(user.id, { ...pin, sessionExpiresAt: undefined });
    await reply(ctx, M.signedOut);
  });

  bot.command('painel', async (ctx) => {
    const g = await gate(ctx, { treatTextAsPin: false });
    if (!g.ok) return;
    if (!config.panelUrl) {
      await reply(ctx, M.panelNotConfigured);
      return;
    }
    const minutes = config.panelLinkMinutes ?? 5;
    const token = await data.createLoginToken(g.user.id, minutes * 60_000);
    await data.audit(g.user.id, 'painel.link', 'app_users', g.user.id);
    const url = `${config.panelUrl.replace(/\/+$/, '')}/entrar?t=${token}`;
    await reply(ctx, M.panelLink(url, minutes));
  });

  bot.command('atualizar', async (ctx) => {
    const g = await gate(ctx, { treatTextAsPin: false });
    if (!g.ok) return;
    const s = await data.stats();
    const d = fmtDate(s.dataAsOf);
    await reply(ctx, d ? `Dados de ${d}. A base é atualizada quando o administrador aplica um envio.` : 'Ainda não há dados aplicados.');
  });

  async function adminGate(ctx: Context): Promise<AppUser | null> {
    const g = await gate(ctx, { treatTextAsPin: false });
    if (!g.ok) return null;
    if (g.user.role !== 'admin') {
      await reply(ctx, M.notAdmin);
      return null;
    }
    return g.user;
  }

  bot.command('usuarios', async (ctx) => {
    if (!(await adminGate(ctx))) return;
    const users = await data.listUsers();
    const lines = users.map(
      (u) => `<code>${u.telegramId}</code> ${esc(u.displayName)} · ${u.role} · ${u.status}`,
    );
    await reply(ctx, lines.length ? lines.join('\n') : 'Nenhum usuário ainda.');
  });

  bot.command('autorizar', async (ctx) => {
    const admin = await adminGate(ctx);
    if (!admin) return;
    const id = Number(ctx.match.trim());
    if (!Number.isSafeInteger(id) || id <= 0) {
      await reply(ctx, 'Use: /autorizar ID (o ID aparece em /meuid).');
      return;
    }
    let u = await data.getUserByTelegramId(id);
    if (!u) {
      u = await data.createUser({ telegramId: id, displayName: `ID ${id}`, role: 'consulta', status: 'ativo' });
    } else {
      await data.setUserStatus(u.id, 'ativo');
    }
    await data.audit(admin.id, 'usuario.autorizar', 'app_users', u.id, { via: 'bot' });
    try {
      await bot.api.sendMessage(id, M.accessGranted, HTML);
    } catch {
      /* a pessoa ainda não abriu o bot: ela recebe o acesso quando enviar /start */
    }
    await reply(ctx, `✅ Acesso liberado para <code>${id}</code>.`);
  });

  bot.command('revogar', async (ctx) => {
    const admin = await adminGate(ctx);
    if (!admin) return;
    const id = Number(ctx.match.trim());
    const u = Number.isSafeInteger(id) ? await data.getUserByTelegramId(id) : null;
    if (!u) {
      await reply(ctx, 'Não achei esse ID. Use /usuarios para ver a lista.');
      return;
    }
    if (u.id === admin.id) {
      await reply(ctx, 'Você não pode revogar o próprio acesso.');
      return;
    }
    await data.setUserStatus(u.id, 'revogado');
    await data.audit(admin.id, 'usuario.revogar', 'app_users', u.id, { via: 'bot' });
    await reply(ctx, `✅ Acesso de <code>${id}</code> revogado.`);
  });

  // ---- busca
  const searchKeyboard = async (user: AppUser, q: string, offset: number, total: number, items: { id: string; code: string; name: string }[]) => {
    const kb = new InlineKeyboard();
    for (const it of items) {
      const token = await data.createCallbackToken({
        userId: user.id, action: 'ficha', payload: { id: it.id }, expiresAt: now() + 3_600_000,
      });
      kb.text(buttonLabel(it.code, it.name), `t:${token}`).row();
    }
    if (total > pageSize) {
      const prev = offset > 0
        ? await data.createCallbackToken({ userId: user.id, action: 'page', payload: { q, offset: Math.max(0, offset - pageSize) }, expiresAt: now() + 3_600_000 })
        : undefined;
      const next = offset + pageSize < total
        ? await data.createCallbackToken({ userId: user.id, action: 'page', payload: { q, offset: offset + pageSize }, expiresAt: now() + 3_600_000 })
        : undefined;
      const page = Math.floor(offset / pageSize) + 1;
      const pages = Math.ceil(total / pageSize);
      if (prev) kb.text('‹ Anterior', `t:${prev}`);
      kb.text(`${page}/${pages}`, 'noop');
      if (next) kb.text('Próxima ›', `t:${next}`);
    }
    return kb;
  };

  async function sendFicha(ctx: Context, user: AppUser, producer: Producer): Promise<void> {
    const stats = await data.stats();
    const routes = stats.routes > 0 ? await data.getProducerRoutes(producer.id) : undefined;
    const valid = validLocations(producer).slice(0, 3);
    const kb = new InlineKeyboard();
    const mk = (action: string, payload: Record<string, unknown>) =>
      data.createCallbackToken({ userId: user.id, action, payload, expiresAt: now() + 3_600_000 });
    if (valid.length === 1 && valid[0]) {
      kb.text('Mapa', `t:${await mk('mapa', { id: producer.id, i: 0 })}`);
      kb.url('Como chegar', directionsUrl(valid[0])).row();
    } else {
      for (const [i, loc] of valid.entries()) {
        kb.text(`Mapa ${i + 1}`, `t:${await mk('mapa', { id: producer.id, i })}`);
        kb.url(`Como chegar ${i + 1}`, directionsUrl(loc)).row();
      }
    }
    if (valid.length > 0) kb.text('Baixar KML', `t:${await mk('kml', { id: producer.id })}`);
    const liveText = await live?.(producer.code).catch(() => undefined);
    const attendance = await data.producerAttendance(producer.code).catch(() => null);
    await reply(ctx, ficha(producer, now(), routes, liveText, attendance), kb);
  }

  async function runSearch(ctx: Context, user: AppUser, q: string, offset: number): Promise<void> {
    const recent = await data.countRecentSearches(user.id, now() - 60_000);
    if (recent >= perMinute) {
      await reply(ctx, M.tooMany);
      return;
    }
    const trimmed = q.trim();
    if (trimmed.replace(/\s/g, '').length < 2) {
      await reply(ctx, M.tooShort);
      return;
    }
    const res = await data.searchProducers(trimmed, { limit: pageSize, offset });
    await data.logSearch(user.id, trimmed, res.total);
    if (res.total === 0) {
      await reply(ctx, M.none(esc(trimmed)));
      return;
    }
    if (res.total > 40) {
      await reply(ctx, M.tooManyResults);
      return;
    }
    if (res.total === 1 && res.items[0]) {
      const p = await data.getProducer(res.items[0].id);
      if (p) await sendFicha(ctx, user, p);
      return;
    }
    const kb = await searchKeyboard(user, trimmed, offset, res.total, res.items);
    await reply(ctx, M.found(res.total, esc(trimmed)), kb);
  }

  // ---- pontos de apoio: "apoio balsa", "/apoio lavador"
  async function sendSupport(ctx: Context, user: AppUser, p: SupportPointView): Promise<void> {
    const kb = new InlineKeyboard();
    if (p.valid) {
      const token = await data.createCallbackToken({ userId: user.id, action: 'apoio_mapa', payload: { lat: p.lat, lon: p.lon }, expiresAt: now() + 3_600_000 });
      kb.text('Mapa', `t:${token}`).url('Como chegar', directionsUrl({ lat: p.lat, lon: p.lon, valid: true }));
    }
    await reply(ctx, supportText(p), kb);
  }

  async function runSupport(ctx: Context, user: AppUser, text: string): Promise<void> {
    const recent = await data.countRecentSearches(user.id, now() - 60_000);
    if (recent >= perMinute) {
      await reply(ctx, M.tooMany);
      return;
    }
    const q = text.replace(/^\/?apoio\b(@\w+)?/i, '').trim();
    if (q.replace(/\s/g, '').length < 2) {
      await reply(ctx, M.supportUsage);
      return;
    }
    const res = await data.searchSupportPoints(q, { limit: pageSize });
    await data.logSearch(user.id, `apoio ${q}`, res.total);
    if (res.total === 0) {
      await reply(ctx, M.supportNone(esc(q)));
      return;
    }
    if (res.total === 1 && res.items[0]) {
      await sendSupport(ctx, user, res.items[0]);
      return;
    }
    const kb = new InlineKeyboard();
    for (const it of res.items) {
      const token = await data.createCallbackToken({ userId: user.id, action: 'apoio', payload: { p: it }, expiresAt: now() + 3_600_000 });
      kb.text(`${it.name}`.slice(0, 40), `t:${token}`).row();
    }
    await reply(ctx, M.supportFound(res.total, res.items.length, esc(q)), kb);
  }

  // ---- rotas: "rota 55001", "rota 55106 R"
  async function sendRoute(ctx: Context, user: AppUser, route: RouteDetail): Promise<void> {
    const mk = (action: string) =>
      data.createCallbackToken({ userId: user.id, action, payload: { id: route.id }, expiresAt: now() + 3_600_000 });
    const kb = new InlineKeyboard()
      .text('Ver produtores', `t:${await mk('rota_paradas')}`)
      .text('Baixar KML', `t:${await mk('rota_kml')}`);
    const { links } = routeMapLinks(route.stops);
    if (links.length === 1) kb.row().url('🗺️ Abrir rota no mapa', links[0]!.url);
    else links.forEach((l, i) => {
      if (i % 2 === 0) kb.row();
      kb.url(`🗺️ Paradas ${l.from} a ${l.to}`, l.url);
    });
    await reply(ctx, routeSummary(route, now()), kb);
  }

  async function runRoute(ctx: Context, user: AppUser, text: string): Promise<void> {
    const recent = await data.countRecentSearches(user.id, now() - 60_000);
    if (recent >= perMinute) {
      await reply(ctx, M.tooMany);
      return;
    }
    const m = /^rota\b\s*(\d{3,8})?\s*([A-Za-z])?\s*$/i.exec(text);
    if (!m || !m[1]) {
      await reply(ctx, M.routeUsage);
      return;
    }
    const code = m[1];
    const suffix = (m[2] ?? '').toUpperCase();
    const label = suffix ? `${code} ${suffix}` : code;
    const found = (await data.listRoutes({ q: code, limit: 50 })).items
      .filter((r) => r.code === code && (!suffix || r.suffix === suffix));
    await data.logSearch(user.id, `rota ${label}`, found.length);
    if (found.length === 0) {
      await reply(ctx, (await data.stats()).routes === 0 ? M.routeNoData : M.routeNone(esc(label)));
      return;
    }
    if (found.length === 1 && found[0]) {
      const r = await data.getRoute(found[0].id);
      if (r) await sendRoute(ctx, user, r);
      return;
    }
    const kb = new InlineKeyboard();
    for (const r of found) {
      const token = await data.createCallbackToken({ userId: user.id, action: 'rota', payload: { id: r.id }, expiresAt: now() + 3_600_000 });
      kb.text(`Rota ${r.label}`, `t:${token}`).row();
    }
    await reply(ctx, M.routeMany(esc(code)), kb);
  }

  // Localização do Telegram: produtores perto. A posição da pessoa não é guardada em lugar nenhum
  // (nem no registro de buscas): só vira a consulta e some.
  bot.on('message:location', async (ctx) => {
    const g = await gate(ctx, { treatTextAsPin: false });
    if (!g.ok) return;
    const recent = await data.countRecentSearches(g.user.id, now() - 60_000);
    if (recent >= perMinute) {
      await reply(ctx, M.tooMany);
      return;
    }
    const { latitude, longitude } = ctx.message.location;
    let km = 5;
    let found = await data.producersNear(latitude, longitude, { radiusM: 5000, limit: pageSize });
    let wide = false;
    if (!found.length) {
      km = 20;
      wide = true;
      found = await data.producersNear(latitude, longitude, { radiusM: 20_000, limit: pageSize });
    }
    await data.logSearch(g.user.id, 'perto de mim', found.length);
    if (!found.length) {
      await reply(ctx, M.nearNone(km));
      return;
    }
    const kb = new InlineKeyboard();
    for (const it of found) {
      const token = await data.createCallbackToken({ userId: g.user.id, action: 'ficha', payload: { id: it.id }, expiresAt: now() + 3_600_000 });
      kb.text(`${fmtDistance(it.distanceM)} · ${it.code} ${it.name}`.slice(0, 48), `t:${token}`).row();
    }
    await reply(ctx, M.nearFound(found.length, km, wide), kb);
  });

  bot.command('apoio', async (ctx) => {
    const g = await gate(ctx, { treatTextAsPin: false });
    if (g.ok) await runSupport(ctx, g.user, `apoio ${ctx.match}`);
  });

  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return; // comando que não existe: ignora
    const g = await gate(ctx, { treatTextAsPin: true });
    if (!g.ok) return;
    if (/^rota\b/i.test(text)) {
      await runRoute(ctx, g.user, text);
      return;
    }
    if (/^apoio\b/i.test(text)) {
      await runSupport(ctx, g.user, text);
      return;
    }
    await runSearch(ctx, g.user, text, 0);
  });

  /** Botões Aprovar/Recusar do aviso de pedido de acesso. As mesmas regras e a mesma auditoria do painel. */
  async function handleAccessRequest(ctx: Context, admin: AppUser, targetId: string, approve: boolean) {
    if (admin.role !== 'admin') {
      await reply(ctx, M.notAdmin);
      return;
    }
    const target = await data.getUser(targetId);
    if (!target) {
      await reply(ctx, 'Não achei esse pedido.');
      return;
    }
    // só decide pedido ainda pendente; quem já foi tratado (por outro administrador, no painel ou por comando) fica como está
    if (target.status !== 'pendente') {
      await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => undefined);
      await reply(ctx, `Esse pedido já foi tratado: ${esc(target.displayName)} está ${target.status === 'ativo' ? 'com acesso liberado' : 'sem acesso'}.`);
      return;
    }
    const res = await changeUser(data, admin, target.id, approve ? 'autorizar' : 'revogar');
    if (res !== 'autorizado' && res !== 'revogado') {
      await reply(ctx, 'Não foi possível tratar este pedido.');
      return;
    }
    await ctx.editMessageReplyMarkup({ reply_markup: new InlineKeyboard() }).catch(() => undefined);
    if (approve) {
      try {
        await bot.api.sendMessage(target.telegramId!, M.accessGranted, HTML);
      } catch {
        /* a pessoa ainda não abriu o bot: ela recebe o acesso quando enviar /start */
      }
    }
    await reply(ctx, `${approve ? '✅ Acesso liberado para' : '✖ Pedido recusado de'} <b>${esc(target.displayName)}</b>.`);
  }

  // ---- botões
  bot.on('callback_query:data', async (ctx) => {
    const raw = ctx.callbackQuery.data;
    if (raw === 'noop') {
      await ctx.answerCallbackQuery();
      return;
    }
    const g = await gate(ctx, { treatTextAsPin: false });
    if (!g.ok) {
      await ctx.answerCallbackQuery();
      return;
    }
    const token = raw.startsWith('t:') ? raw.slice(2) : '';
    const t = token ? await data.getCallbackToken(token, g.user.id) : null;
    if (!t) {
      await ctx.answerCallbackQuery({ text: M.foreignButton, show_alert: false });
      return;
    }
    await ctx.answerCallbackQuery();
    const p = t.payload;
    if (t.action === 'ficha') {
      const prod = await data.getProducer(String(p.id));
      if (prod) await sendFicha(ctx, g.user, prod);
    } else if (t.action === 'page') {
      await runSearch(ctx, g.user, String(p.q), Number(p.offset) || 0);
    } else if (t.action === 'mapa') {
      const prod = await data.getProducer(String(p.id));
      const loc = prod ? validLocations(prod)[Number(p.i) || 0] : undefined;
      if (!loc) await reply(ctx, M.noLocation);
      else await ctx.replyWithLocation(loc.lat, loc.lon);
    } else if (t.action === 'rota') {
      const r = await data.getRoute(String(p.id));
      if (r) await sendRoute(ctx, g.user, r);
    } else if (t.action === 'rota_paradas') {
      const r = await data.getRoute(String(p.id));
      if (r) for (const chunk of routeStopsMessages(r)) await reply(ctx, chunk);
    } else if (t.action === 'apoio') {
      const q = p.p as SupportPointView | undefined;
      if (q && typeof q.name === 'string') await sendSupport(ctx, g.user, q);
    } else if (t.action === 'apoio_mapa') {
      const lat = Number(p.lat), lon = Number(p.lon);
      if (Number.isFinite(lat) && Number.isFinite(lon)) await ctx.replyWithLocation(lat, lon);
    } else if (t.action === 'acesso_aprovar' || t.action === 'acesso_recusar') {
      await handleAccessRequest(ctx, g.user, String(p.target), t.action === 'acesso_aprovar');
    } else if (t.action === 'rota_kml') {
      const kml = await data.getRouteKml(String(p.id));
      if (kml) await ctx.replyWithDocument(new InputFile(Buffer.from(kml.xml, 'utf8'), kml.filename));
    } else if (t.action === 'kml') {
      const prod = await data.getProducer(String(p.id));
      if (!prod || validLocations(prod).length === 0) await reply(ctx, M.noLocation);
      else await ctx.replyWithDocument(new InputFile(Buffer.from(producerKml(prod), 'utf8'), `${prod.code}.kml`));
    }
  });

  bot.catch(async (err) => {
    const id = randomBytes(2).toString('hex').toUpperCase();
    console.error(`[bot ${id}]`, err.error instanceof Error ? err.error.message : 'erro');
    try {
      await err.ctx.reply(M.error(id));
    } catch {
      /* sem resposta possível */
    }
  });

  return bot;
}
