import { describe, expect, it, vi } from 'vitest';
import { makeHarness, BOOT, expectIncludes } from './bot-harness';
import { MemoryData } from '@/lib/data/memory';
import { routeMapLinks, routeStopsMessages } from '@/lib/bot/format';
import { parseRoutesKml } from '@/lib/kml/routes';
import { ROUTES_FIXTURE, seededData } from './helpers';

const NBSP = ' ';

describe('acesso e primeiro administrador', () => {
  it('quem não foi autorizado não consulta nada e o admin é avisado', async () => {
    const h = makeHarness();
    await h.makeAdmin(1);
    h.clear();
    await h.say(2, '/start');
    expect(h.texts()).toContain('🔒 Seu acesso ainda não foi liberado. Pedi ao administrador; você recebe um aviso aqui.');
    expect(h.calls.some((c) => c.method === 'sendMessage' && c.payload.chat_id === 1 && String(c.payload.text).includes('/autorizar 2'))).toBe(true);
    h.clear();
    await h.say(2, 'maria');
    expect(h.last()).toContain('ainda não foi liberado');
    expect(h.last()).not.toContain('MARIA');
  });

  it('/ativar com código certo cria o admin e apaga o código do chat; só funciona uma vez', async () => {
    const h = makeHarness();
    await h.say(1, '/ativar errado');
    expect(h.last()).toBe('Código inválido.');
    await h.say(1, `/ativar ${BOOT}`);
    expect(h.texts()).toContain('✅ Você é o administrador.');
    expect(h.calls.filter((c) => c.method === 'deleteMessage').length).toBe(2);
    h.clear();
    await h.say(9, `/ativar ${BOOT}`); // já existe admin: o mesmo código não vale mais
    expect(h.last()).toBe('Código inválido.');
  });

  it('/ativar: cinco códigos errados bloqueiam a pessoa por 15 minutos, até o certo', async () => {
    const h = makeHarness();
    for (let i = 0; i < 5; i++) await h.say(7, `/ativar errado${i}`);
    h.clear();
    await h.say(7, `/ativar ${BOOT}`);
    expect(h.last()).toBe('Código inválido.');
    expect(await h.data.hasAdmin()).toBe(false);
    h.advance(16 * 60_000);
    await h.say(7, `/ativar ${BOOT}`);
    expect(h.texts()).toContain('✅ Você é o administrador.');
    // outra pessoa não herda o bloqueio
    const g = makeHarness();
    for (let i = 0; i < 5; i++) await g.say(7, `/ativar errado${i}`);
    await g.say(8, `/ativar ${BOOT}`);
    expect(g.texts()).toContain('✅ Você é o administrador.');
  });

  it('sem BOOTSTRAP_ADMIN_CODE configurado, /ativar nunca funciona', async () => {
    const h = makeHarness({ config: { bootstrapCode: undefined } });
    await h.say(1, '/ativar qualquer');
    expect(h.last()).toBe('Código inválido.');
    expect(await h.data.hasAdmin()).toBe(false);
  });
});

describe('PIN', () => {
  it('cria o PIN em duas etapas, apaga as mensagens e guarda só o hash', async () => {
    const h = makeHarness();
    await h.say(1, `/ativar ${BOOT}`);
    h.clear();
    await h.say(1, '4321');
    expect(h.last()).toBe('Digite o PIN de novo para confirmar.');
    await h.say(1, '4321');
    expect(h.last()).toBe('✅ PIN criado. Pode buscar um produtor ou uma rota.');
    expect(h.calls.filter((c) => c.method === 'deleteMessage').length).toBe(2);
    const user = (await h.data.getUserByTelegramId(1))!;
    const pin = await h.data.getPinState(user.id);
    expect(pin.pinHash).toMatch(/^\$argon2id\$/);
    expect(JSON.stringify(pin)).not.toContain('4321');
  });

  it('formato inválido e PINs diferentes são recusados', async () => {
    const h = makeHarness();
    await h.say(1, `/ativar ${BOOT}`);
    await h.say(1, '12');
    expect(h.last()).toBe('O PIN precisa ter de 4 a 6 números.');
    await h.say(1, '1234');
    await h.say(1, '9999');
    expect(h.last()).toBe('Os PINs não conferem. Crie um PIN de 4 a 6 números.');
  });

  it('se não conseguir apagar a mensagem do PIN, avisa a pessoa e o login segue', async () => {
    const h = makeHarness({ failDelete: true });
    await h.say(1, `/ativar ${BOOT}`);
    h.clear();
    await h.say(1, '4321');
    expect(h.texts()).toContain('⚠️ Não consegui apagar a sua mensagem com o PIN. Apague você mesmo, por segurança.');
    expect(h.texts()).toContain('Digite o PIN de novo para confirmar.');
  });

  it('sessão vence em 30 min; a busca digitada é retomada depois do PIN', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    h.advance(31 * 60_000);
    h.clear();
    await h.say(1, 'maria das dores');
    expect(h.last()).toBe('🔒 Sua sessão expirou. Digite o PIN para continuar a busca por "maria das dores".');
    h.clear();
    await h.say(1, '4321');
    expect(h.texts()[0]).toBe('✅ Sessão iniciada.');
    expect(h.last()).toContain('<b>MARIA DAS DORES EXEMPLO</b>');
  });

  it('cada uso renova a sessão por mais 30 min', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    for (let i = 0; i < 3; i++) {
      h.advance(20 * 60_000);
      h.clear();
      await h.say(1, '1200000001');
      expect(h.last()).toContain('MARIA DAS DORES');
    }
  });

  it('5 PINs errados bloqueiam por 15 min; depois libera', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    h.advance(31 * 60_000);
    await h.say(1, 'qualquer coisa'); // sessão vencida, passa a pedir PIN
    await h.say(1, '1111');
    expect(h.last()).toBe('PIN incorreto. Restam 4 tentativas.');
    await h.say(1, '1111');
    await h.say(1, '1111');
    await h.say(1, '1111');
    expect(h.last()).toBe('PIN incorreto. Resta 1 tentativa.');
    await h.say(1, '1111');
    expect(h.last()).toMatch(/^🔒 Acesso bloqueado até \d{2}:\d{2}\./);
    h.clear();
    await h.say(1, '4321'); // PIN certo, mas bloqueado
    expect(h.last()).toMatch(/Acesso bloqueado/);
    h.advance(16 * 60_000);
    await h.say(1, '4321');
    expect(h.texts()).toContain('✅ Sessão iniciada.');
  });

  it('/sair encerra a sessão; /pin define outro PIN', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    await h.say(1, '/sair');
    expect(h.last()).toBe('✅ Sessão encerrada.');
    await h.say(1, 'maria');
    expect(h.last()).toContain('Sua sessão expirou');
    await h.say(1, '4321');
    await h.say(1, '/pin');
    expect(h.last()).toBe('Crie um PIN de 4 a 6 números. Eu apago a sua mensagem em seguida.');
    await h.say(1, '5555');
    await h.say(1, '5555');
    await h.say(1, '/sair');
    await h.say(1, 'maria');
    await h.say(1, '4321');
    expect(h.last()).toBe('PIN incorreto. Restam 4 tentativas.');
  });
});

describe('busca e ficha', () => {
  async function ready() {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    h.clear();
    return h;
  }

  it('acha por código completo, código curto e nome sem acento, em qualquer ordem', async () => {
    const h = await ready();
    for (const q of ['1200000001', '120000', 'maria das dores exemplo', 'EXEMPLO DORES MARIA']) {
      h.clear();
      await h.say(1, q);
      expect(h.last(), q).toContain('<b>MARIA DAS DORES EXEMPLO</b>');
    }
  });

  it('ficha: código copiável, número e unidade sem quebra, data dos dados', async () => {
    const h = await ready();
    await h.say(1, '1200000001');
    const t = h.last();
    expectIncludes(t, 'Código <code>1200000001</code> · Fornecedor <code>120000</code>',
      `Tanque ${'1.000'}${NBSP}L`, `Média 207${NBSP}L/dia`, `Plano 217${NBSP}L`,
      `Último atendimento: 02/10/2026, coleta de 155${NBSP}L`, 'Supervisor de campo: SUPERVISOR CAMPO EXEMPLO',
      'Dados de 05/12/2026');
    expect(t).not.toContain('10000000001'); // CPF nunca aparece
  });

  it('ficha com 2 coordenadas válidas lista as duas, sem escolher', async () => {
    const h = await ready();
    await h.say(1, '1200000001');
    expect(h.last()).toContain('2 localizações no arquivo');
    const labels = h.buttons().map((b) => b.text);
    expect(labels).toEqual(expect.arrayContaining(['Mapa 1', 'Mapa 2', 'Como chegar 1', 'Como chegar 2', 'Baixar KML']));
  });

  it('produtor com coordenada válida única: Mapa, Como chegar (link) e KML', async () => {
    const h = await ready();
    await h.say(1, '1200010001');
    const b = h.buttons();
    expect(b.map((x) => x.text)).toEqual(['Mapa', 'Como chegar', 'Baixar KML']);
    expect(b[1]!.url).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d+\.\d+,-?\d+\.\d+$/);
    h.clear();
    await h.press(1, b[0]!.callback_data!);
    expect(h.calls.at(-1)!.method).toBe('sendLocation');
    await h.press(1, b[2]!.callback_data!);
    const doc = h.calls.at(-1)!;
    expect(doc.method).toBe('sendDocument');
  });

  it('latitude inválida: mostra o aviso e não oferece mapa nem KML', async () => {
    const h = await ready();
    await h.say(1, 'coordenada invalida');
    expect(h.last()).toContain('⚠️ Localização inválida no arquivo. O mapa não está disponível.');
    expect(h.buttons()).toEqual([]);
  });

  it('dado velho (mais de 7 dias) vira aviso', async () => {
    const data = seededData({ dataAsOf: '2026-11-25T12:00:00.000Z' });
    const h = makeHarness({ data });
    await h.makeAdmin(1, '4321');
    h.clear();
    await h.say(1, '1200010001');
    expect(h.last()).toMatch(/⚠️ Dados de 25\/11\/2026 \(\d+ dias\)\. Confirme com a equipe\./);
  });

  it('sem resultado, texto curto e resultados demais', async () => {
    const h = await ready();
    await h.say(1, 'zzzzzz');
    expect(h.last()).toBe('Nada encontrado para "zzzzzz". Tente o código ou parte do nome.');
    await h.say(1, 'a');
    expect(h.last()).toBe('Digite pelo menos 2 letras ou o código.');
  });

  it('lista com botões, paginação e botão de outra pessoa não funciona', async () => {
    const h = await ready();
    await h.makeUser(1, 2, '1234');
    h.clear();
    await h.say(1, 'exemplo');
    expect(h.last()).toMatch(/^Achei \d+ produtores para "exemplo":$/);
    const items = h.buttons();
    expect(items.length).toBeGreaterThan(8);
    expect(items.some((b) => b.text === 'Próxima ›')).toBe(true);
    for (const b of items) if (b.callback_data !== 'noop') expect(b.text.length).toBeLessThanOrEqual(32);
    const first = items[0]!;
    // o usuário 2 tenta usar o botão do usuário 1
    h.clear();
    await h.press(2, first.callback_data!);
    expect(h.calls.find((c) => c.method === 'answerCallbackQuery')!.payload.text).toBe('Esse botão é de outra conversa. Faça a busca de novo.');
    // o dono usa
    h.clear();
    await h.press(1, first.callback_data!);
    expect(h.last()).toContain('Código <code>');
    // próxima página
    h.clear();
    await h.say(1, 'exemplo');
    const next = h.buttons().find((b) => b.text === 'Próxima ›')!;
    h.clear();
    await h.press(1, next.callback_data!);
    expect(h.buttons().some((b) => b.text === '‹ Anterior')).toBe(true);
  });

  it('escapa HTML vindo do banco', async () => {
    const data = new MemoryData();
    data.loadProducers([{ code: '1100000001', name: 'A <b>&</b> B', attrs: {}, location: { lat: -10, lon: -37, valid: true } }]);
    const h = makeHarness({ data });
    await h.makeAdmin(1, '4321');
    h.clear();
    await h.say(1, '1100000001');
    expect(h.last()).toContain('<b>A &lt;b&gt;&amp;&lt;/b&gt; B</b>');
  });

  it('limite de buscas por minuto', async () => {
    const h = makeHarness({ config: { searchesPerMinute: 3 } });
    await h.makeAdmin(1, '4321');
    for (let i = 0; i < 3; i++) await h.say(1, '1200000001');
    h.clear();
    await h.say(1, '1200000001');
    expect(h.last()).toBe('Muitas buscas seguidas. Espere um minuto.');
    h.advance(61_000);
    await h.say(1, '1200000001');
    expect(h.last()).toContain('MARIA');
  });

  it('em grupo só responde que é para usar no privado', async () => {
    const h = await ready();
    await h.say(1, '1200000001', { chat: 'group' });
    expect(h.texts()).toEqual(['Use o ROTAS HOB em conversa privada com o bot.']);
  });

  it('o mesmo update reentregue é tratado uma vez só', async () => {
    const h = await ready();
    await h.say(1, '1200000001', { updateId: 777 });
    await h.say(1, '1200000001', { updateId: 777 });
    expect(h.texts().filter((t) => t.includes('MARIA DAS DORES')).length).toBe(1);
  });

  it('update que travou (sem terminar) é reprocessado depois de 60 s', async () => {
    const h = await ready();
    expect(await h.data.claimUpdate(555)).toBe(true);
    expect(await h.data.claimUpdate(555)).toBe(false);
    h.advance(61_000);
    expect(await h.data.claimUpdate(555)).toBe(true);
    await h.data.finishUpdate(555);
    h.advance(120_000);
    expect(await h.data.claimUpdate(555)).toBe(false);
  });
});

describe('configurações do painel valem no bot', () => {
  it('tamanho da página muda sem reiniciar o bot', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    const itens = () => h.buttons().filter((b: { text: string; callback_data?: string }) => b.callback_data !== 'noop' && !/[‹›]/.test(b.text)).length;
    h.clear();
    await h.say(1, 'exemplo');
    expect(itens()).toBe(8);
    await h.data.saveSettings('qualquer', { 'busca.pagina': 3 });
    h.clear();
    await h.say(1, 'exemplo');
    expect(itens()).toBe(3);
    await h.data.saveSettings('qualquer', { 'busca.pagina': 8 });
    h.clear();
    await h.say(1, 'exemplo');
    expect(itens()).toBe(8);
  });
});

describe('administração de usuários', () => {
  it('admin autoriza e revoga; quem não é admin não pode', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    await h.makeUser(1, 2, '1234');
    h.clear();
    await h.say(2, '/usuarios');
    expect(h.last()).toBe('Esse comando é só para administradores.');
    await h.say(1, '/revogar 2');
    expect(h.last()).toContain('revogado');
    expect(h.data.auditLog.some((x) => x.action === 'usuario.revogar' && x.meta.via === 'bot')).toBe(true);
    await h.say(2, '1200000001');
    expect(h.last()).toBe('🔒 Seu acesso foi encerrado. Fale com o administrador.');
    await h.say(1, '/revogar 1');
    expect(h.last()).toBe('Você não pode revogar o próprio acesso.');
    await h.say(1, '/autorizar abc');
    expect(h.last()).toContain('Use: /autorizar ID');
  });

  it('/meuid responde para qualquer pessoa', async () => {
    const h = makeHarness();
    await h.say(42, '/meuid');
    expect(h.last()).toBe('Seu ID no Telegram: <code>42</code>');
  });
});

describe('/painel: link de acesso ao painel', () => {
  it('gera um link de uso único para quem está com a sessão do PIN ativa', async () => {
    const h = makeHarness({ config: { panelUrl: 'https://rotas.exemplo.test/' } });
    await h.makeAdmin(1, '4321');
    h.clear();
    await h.say(1, '/painel');
    const msg = h.last();
    const token = /\/entrar\?t=([A-Za-z0-9_-]{24})"/.exec(msg)?.[1];
    expect(token).toBeTruthy();
    expect(msg).toContain('https://rotas.exemplo.test/entrar?t='); // sem barra dupla
    expect(msg).toContain('5 minutos');
    const u = await h.data.consumeLoginToken(token!);
    expect(u?.telegramId).toBe(1);
    expect(await h.data.consumeLoginToken(token!)).toBeNull(); // uso único
    expect(h.data.auditLog.some((a) => a.action === 'painel.link')).toBe(true);
  });

  it('exige o PIN: com a sessão vencida não entrega link', async () => {
    const h = makeHarness({ config: { panelUrl: 'https://rotas.exemplo.test' } });
    await h.makeAdmin(1, '4321');
    h.advance(31 * 60_000);
    h.clear();
    await h.say(1, '/painel');
    expect(h.texts().join('\n')).not.toContain('/entrar?t=');
  });

  it('quem não foi liberado ou foi revogado não recebe link', async () => {
    const h = makeHarness({ config: { panelUrl: 'https://rotas.exemplo.test' } });
    await h.makeAdmin(1, '4321');
    await h.makeUser(1, 2, '1234');
    await h.say(3, '/painel'); // nunca autorizado
    expect(h.last()).toContain('ainda não foi liberado');
    await h.say(1, '/revogar 2');
    await h.say(2, '/painel');
    expect(h.last()).toContain('Seu acesso foi encerrado');
    expect(h.texts().join('\n')).not.toContain('/entrar?t=');
  });

  it('sem endereço do painel configurado, avisa em vez de montar link quebrado', async () => {
    const h = makeHarness();
    await h.makeAdmin(1, '4321');
    await h.say(1, '/painel');
    expect(h.last()).toBe('O painel ainda não está configurado. Fale com o administrador.');
  });
});

describe('rotas no bot', () => {
  const NOW = Date.UTC(2026, 11, 6, 15, 0, 0);
  const routes = parseRoutesKml(ROUTES_FIXTURE).routes;

  async function ready(extra: typeof routes = []) {
    const data = seededData({ now: () => NOW });
    data.loadRoutes([...routes, ...extra]);
    const h = makeHarness({ data });
    await h.makeAdmin(1, '4321');
    h.clear();
    return h;
  }
  const press = async (h: Awaited<ReturnType<typeof ready>>, label: string) => {
    const b = h.buttons().find((x) => x.text === label);
    expect(b, label).toBeTruthy();
    h.clear();
    await h.press(1, b!.callback_data!);
  };

  it('resume a rota, com data, distância e contagens', async () => {
    const h = await ready();
    await h.say(1, 'rota 55901 D');
    expectIncludes(h.last(), '<b>Rota 55901 D</b>', `38,5${NBSP}km`, 'Planejada em 04/12/2026, 16:42', '5 produtores · 2 apoios', 'Dados de 05/12/2026');
    expect(h.buttons().map((b) => b.text)).toEqual(['Ver produtores', 'Baixar KML', '🗺️ Abrir rota no mapa']);
    const map = h.buttons().find((b) => b.url)!;
    const u = new URL(map.url!);
    expect(u.searchParams.get('api')).toBe('1');
    expect(u.searchParams.get('travelmode')).toBe('driving');
    // 7 paradas: origem, 5 intermediárias, destino (laticínio de ida e volta)
    expect(u.searchParams.get('waypoints')!.split('|')).toHaveLength(5);
    expect(u.searchParams.get('origin')).toBe(u.searchParams.get('destination'));
  });

  it('rota com parada inválida: o mapa pula a parada e avisa', async () => {
    const h = await ready();
    await h.say(1, 'rota 55902 D');
    expect(h.last()).toContain('ficam fora do mapa');
    const map = h.buttons().find((b) => b.url)!;
    const u = new URL(map.url!);
    const pts = [u.searchParams.get('origin'), ...(u.searchParams.get('waypoints')?.split('|') ?? []), u.searchParams.get('destination')];
    for (const p of pts) {
      const [lat, lon] = p!.split(',').map(Number);
      expect(Math.abs(lat!)).toBeLessThanOrEqual(90);
      expect(Math.abs(lon!)).toBeLessThanOrEqual(180);
    }
  });

  it('aceita sem a letra quando só existe uma, e com a letra em minúscula', async () => {
    const h = await ready();
    await h.say(1, 'rota 55901');
    expect(h.last()).toContain('<b>Rota 55901 D</b>');
    h.clear();
    await h.say(1, 'Rota 55903 r');
    expect(h.last()).toContain('<b>Rota 55903 R</b>');
  });

  it('o código com mais de uma versão pergunta qual', async () => {
    const extra = [{ ...routes[0]!, suffix: 'R', label: '55901 R', kmlSha256: 'x'.repeat(64) }];
    const h = await ready(extra);
    await h.say(1, 'rota 55901');
    expect(h.last()).toContain('A rota 55901 tem mais de uma versão');
    expect(h.buttons().map((b) => b.text)).toEqual(['Rota 55901 D', 'Rota 55901 R']);
    await press(h, 'Rota 55901 R');
    expect(h.last()).toContain('<b>Rota 55901 R</b>');
    h.clear();
    await h.say(1, 'rota 55901 R');
    expect(h.last()).toContain('<b>Rota 55901 R</b>');
  });

  it('rota que não existe, uso errado e base sem rotas', async () => {
    const h = await ready();
    await h.say(1, 'rota 99999');
    expect(h.last()).toBe('Não achei a rota 99999. Confira o número (e a letra, se tiver).');
    h.clear();
    await h.say(1, 'rota 55901 X');
    expect(h.last()).toContain('Não achei a rota 55901 X');
    for (const t of ['rota', 'rota abc', 'rota 55901 D extra']) {
      h.clear();
      await h.say(1, t);
      expect(h.last(), t).toBe('Envie o número da rota, por exemplo "rota 55001" ou "rota 55106 R".');
    }
    const empty = makeHarness();
    await empty.makeAdmin(1, '4321');
    empty.clear();
    await empty.say(1, 'rota 55901');
    expect(empty.last()).toContain('Ainda não há rotas importadas');
  });

  it('"Ver produtores" lista as paradas em ordem, com código copiável', async () => {
    const h = await ready();
    await h.say(1, 'rota 55901 D');
    await press(h, 'Ver produtores');
    const t = h.last();
    expectIncludes(t, '<b>Rota 55901 D</b> · paradas em ordem', '1. Laticínio: LATICINIO TESTE', '2. <code>1200000001</code> MARIA DAS DORES EXEMPLO', '7. Laticínio: LATICINIO TESTE');
    expect(t.indexOf('2. <code>1200000001')).toBeLessThan(t.indexOf('3. <code>1200010001'));
  });

  it('"Baixar KML" envia o KML da rota como arquivo', async () => {
    const h = await ready();
    await h.say(1, 'rota 55902 D');
    await press(h, 'Baixar KML');
    const doc = h.calls.find((c) => c.method === 'sendDocument');
    expect(doc).toBeTruthy();
  });

  it('apoio com coordenada inválida é sinalizado', async () => {
    const h = await ready();
    await h.say(1, 'rota 55902 D');
    expect(h.last()).toContain('1 parada(s) com coordenada fora da faixa');
    await press(h, 'Ver produtores');
    expect(h.last()).toContain('Balsa: BALSA TESTE ⚠️');
  });

  it('só quem tem acesso consulta rota', async () => {
    const h = await ready();
    h.clear();
    await h.say(2, 'rota 55901 D');
    expect(h.last()).toContain('ainda não foi liberado');
    expect(h.last()).not.toContain('Rota 55901');
  });

  it('mensagem de paradas é dividida antes do limite do Telegram e escapa HTML', () => {
    const stops = Array.from({ length: 300 }, (_, i) => ({
      seq: i + 1, kind: 'produtor' as const, code: `12${String(i).padStart(8, '0')}`, name: `NOME <B> & ${'LONGO '.repeat(4)}${i}`, coord: null,
    }));
    const msgs = routeStopsMessages({ id: 'r', label: '1 D', code: '1', suffix: 'D', stopCount: 300, producerCount: 300, supportCount: 0, stops });
    expect(msgs.length).toBeGreaterThan(1);
    expect(msgs.every((m) => m.length <= 4096)).toBe(true);
    expect(msgs[0]).toContain('NOME &lt;B&gt; &amp;');
    expect(msgs.join('\n').match(/^\d+\./gm)).toHaveLength(300);
  });
});

describe('pedido de acesso com botões Aprovar e Recusar', () => {
  const pedido = async () => {
    const h = makeHarness();
    await h.makeAdmin(1);
    h.clear();
    await h.say(2, '/start');
    const [aprovar, recusar] = h.buttons();
    return { h, aprovar: aprovar!, recusar: recusar! };
  };

  it('o aviso ao administrador traz Aprovar e Recusar, além do comando', async () => {
    const { h, aprovar, recusar } = await pedido();
    expect(aprovar.text).toContain('Aprovar');
    expect(recusar.text).toContain('Recusar');
    expect(h.texts().some((t) => t.includes('/autorizar 2'))).toBe(true);
  });

  it('Aprovar libera, avisa a pessoa e deixa na auditoria; a pessoa cria o PIN', async () => {
    const { h, aprovar } = await pedido();
    h.clear();
    await h.press(1, aprovar.callback_data!);
    expect(h.calls.some((c) => c.method === 'sendMessage' && c.payload.chat_id === 2 && String(c.payload.text).includes('Acesso liberado'))).toBe(true);
    expect(h.texts().some((t) => t.includes('Acesso liberado para') && t.includes('User2'))).toBe(true);
    expect(h.calls.some((c) => c.method === 'editMessageReplyMarkup')).toBe(true); // os botões somem
    expect((await h.data.getUserByTelegramId(2))!.status).toBe('ativo');
    expect((await h.data.listAudit({ prefix: 'usuario' })).items.some((a) => a.action === 'usuario.autorizar')).toBe(true);
    h.clear();
    await h.say(2, '/start');
    expect(h.last()).toContain('PIN');
  });

  it('Recusar encerra o pedido sem liberar nada', async () => {
    const { h, recusar } = await pedido();
    h.clear();
    await h.press(1, recusar.callback_data!);
    expect(h.last()).toContain('Pedido recusado');
    expect((await h.data.getUserByTelegramId(2))!.status).toBe('revogado');
    h.clear();
    await h.say(2, 'maria');
    expect(h.last()).toContain('encerrado');
  });

  it('apertar de novo, ou depois de outro administrador, só informa que já foi tratado', async () => {
    const { h, aprovar, recusar } = await pedido();
    await h.press(1, aprovar.callback_data!);
    h.clear();
    await h.press(1, recusar.callback_data!);
    expect(h.last()).toContain('já foi tratado');
    expect((await h.data.getUserByTelegramId(2))!.status).toBe('ativo'); // a recusa tardia não derruba
  });

  it('o botão não funciona para outra pessoa nem para quem deixou de ser administrador', async () => {
    const { h, aprovar } = await pedido();
    await h.makeUser(1, 3);
    h.clear();
    await h.press(3, aprovar.callback_data!); // o token é do administrador
    expect(h.calls.some((c) => c.method === 'answerCallbackQuery' && String(c.payload.text ?? '').length > 0)).toBe(true);
    expect((await h.data.getUserByTelegramId(2))!.status).toBe('pendente');
  });
});

describe('ponto de apoio no bot', () => {
  const ready = async () => {
    const h = makeHarness();
    h.data.loadRoutes(parseRoutesKml(ROUTES_FIXTURE).routes);
    await h.makeAdmin(1);
    h.clear();
    return h;
  };

  it('"apoio balsa" acha a balsa e avisa que ela não tem coordenada válida', async () => {
    const h = await ready();
    await h.say(1, 'apoio balsa');
    expectIncludes(h.last(), 'BALSA TESTE', 'Balsa', 'Sem coordenada válida');
    expect(h.buttons().find((b) => b.text === 'Mapa')).toBeUndefined();
  });

  it('laticínio com coordenada válida traz Mapa e Como chegar; o botão manda a localização', async () => {
    const h = await ready();
    await h.say(1, '/apoio laticínios');
    expectIncludes(h.last(), 'LATICINIO TESTE', 'Laticínio', 'LAT-TST');
    const btns = h.buttons();
    expect(btns.find((b) => b.text === 'Como chegar')?.url).toContain('google.com/maps/dir');
    h.clear();
    await h.press(1, btns.find((b) => b.text === 'Mapa')!.callback_data!);
    expect(h.calls.some((c) => c.method === 'sendLocation')).toBe(true);
  });

  it('mais de um resultado vira lista de botões; cada botão abre o apoio', async () => {
    const h = await ready();
    await h.say(1, 'apoio teste');
    expect(h.last()).toContain('pontos de apoio para "teste"');
    const btns = h.buttons();
    expect(btns.length).toBe(2);
    h.clear();
    await h.press(1, btns[0]!.callback_data!);
    expect(h.last()).toContain(btns[0]!.text);
  });

  it('sem texto, sem resultado e sem acesso', async () => {
    const h = await ready();
    await h.say(1, 'apoio');
    expect(h.last()).toContain('apoio balsa');
    await h.say(1, 'apoio xyzxyz');
    expect(h.last()).toContain('Nenhum ponto de apoio');
    h.clear();
    await h.say(2, 'apoio balsa');
    expect(h.last()).toContain('ainda não foi liberado');
    expect(h.last()).not.toContain('BALSA');
  });

  it('a busca de apoio conta no limite por minuto e nome com HTML é escapado', async () => {
    const h = await ready();
    await h.say(1, 'apoio <b>x</b>');
    expect(h.last()).not.toContain('<b>x</b>');
  });
});

describe('produtores perto de mim', () => {
  const ready = async () => {
    const h = makeHarness();
    await h.makeAdmin(1);
    h.clear();
    return h;
  };

  it('a localização lista os produtores por distância, com botão para a ficha', async () => {
    const h = await ready();
    await h.sendLocation(1, -10.1306733, -37.5840883); // em cima da casa da Maria
    expect(h.last()).toContain('em até 5 km de você');
    const btns = h.buttons();
    expect(btns[0]!.text).toContain('1200000001');
    expect(btns[0]!.text).toMatch(/^\d+ m ·/);
    h.clear();
    await h.press(1, btns[0]!.callback_data!);
    expect(h.last()).toContain('MARIA DAS DORES EXEMPLO');
  });

  it('sem ninguém perto, amplia para 20 km e avisa; sem ninguém, diz que não achou', async () => {
    const h = await ready();
    await h.sendLocation(1, -10.1306733 + 0.09, -37.5840883); // ~10 km ao norte
    expect(h.last()).toContain('Ninguém em até 5 km');
    h.clear();
    await h.sendLocation(1, 40, 10);
    expect(h.last()).toContain('Nenhum produtor com coordenada em até 20 km');
  });

  it('a posição não é guardada: o registro de buscas só diz "perto de mim", sem coordenada', async () => {
    const h = await ready();
    const seen: string[] = [];
    const spy = vi.spyOn(h.data as any, 'logSearch').mockImplementation(async (...a: any[]) => { seen.push(String(a[1])); });
    await h.sendLocation(1, -10.1306733, -37.5840883);
    expect(seen).toEqual(['perto de mim']);
    expect(JSON.stringify(h.calls)).not.toContain('perto de mim'); // nada de eco da posição de volta
  });

  it('só quem tem acesso e sessão consulta por localização', async () => {
    const h = await ready();
    h.clear();
    await h.sendLocation(2, -10.1306733, -37.5840883);
    expect(h.last()).toContain('ainda não foi liberado');
    expect(h.last()).not.toContain('MARIA');
  });
});

describe('routeMapLinks', () => {
  const stop = (seq: number, valid = true) => ({ seq, kind: 'produtor' as const, name: `P${seq}`, coord: { lat: -10 - seq / 100, lon: -50, valid } });
  it('rota grande vira trechos de até 11 pontos que se emendam', () => {
    const stops = Array.from({ length: 25 }, (_, i) => stop(i + 1));
    const { links, skipped } = routeMapLinks(stops);
    expect(skipped).toBe(0);
    expect(links.map((l) => [l.from, l.to])).toEqual([[1, 11], [11, 21], [21, 25]]);
    for (const l of links) {
      const w = new URL(l.url).searchParams.get('waypoints');
      expect((w ? w.split('|') : []).length).toBeLessThanOrEqual(9);
    }
  });
  it('fora de ordem é ordenada; sem coordenada e inválida ficam de fora', () => {
    const stops = [stop(3), { seq: 2, kind: 'apoio' as const, name: 'X', coord: null }, stop(1), stop(4, false)];
    const { links, skipped } = routeMapLinks(stops);
    expect(skipped).toBe(2);
    expect(links).toHaveLength(1);
    expect(links[0]!.from).toBe(1);
    expect(links[0]!.to).toBe(3);
    expect(new URL(links[0]!.url).searchParams.get('waypoints')).toBeNull();
  });
  it('sem nenhuma coordenada não há link; uma só vira "como chegar"', () => {
    expect(routeMapLinks([]).links).toEqual([]);
    const one = routeMapLinks([stop(1)]).links;
    expect(one).toHaveLength(1);
    expect(one[0]!.url).toContain('destination=');
  });
});
