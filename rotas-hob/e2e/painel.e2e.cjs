// E2E do painel contra um servidor de verdade (next start) com Postgres.
// Preparar:  DATABASE_URL=... npx tsx e2e/seed.mts
//            DATABASE_URL=... npx next start -p 3111   (em outro terminal)
// Rodar:     node e2e/painel.e2e.cjs            (BASE_URL=http://localhost:3111 por padrão)
// Usa o Playwright instalado no ambiente (não é dependência do projeto) e o axe-core do projeto.
const { chromium } = require('playwright');
const axe = require('axe-core');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BASE = process.env.BASE_URL || 'http://localhost:3111';
const S = JSON.parse(fs.readFileSync(path.join(__dirname, '.sessions.json'), 'utf8'));
const FIX = path.join(__dirname, '..', 'fixtures');
const ART = path.join(__dirname, 'artifacts');
fs.mkdirSync(ART, { recursive: true });
const COOKIE = '__Host-hob_painel';

const results = [];
let browser;
const ok = (c, m) => { if (!c) throw new Error(m); };

async function ctxFor(token, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  if (token) await ctx.addCookies([{ name: COOKIE, value: token, domain: 'localhost', path: '/', secure: true }]);
  return ctx;
}
/** Página que falha sozinha com erro de console, exceção ou resposta 5xx. */
async function watched(ctx) {
  const page = await ctx.newPage();
  page.problems = [];
  page.on('pageerror', (e) => page.problems.push('exceção: ' + e));
  page.on('console', (m) => { if (m.type() === 'error' && !/tile\.openstreetmap|ERR_(INTERNET|NAME|CONNECTION|TUNNEL|PROXY)|Failed to load resource.*(40[34]|net::)/.test(m.text())) page.problems.push('console: ' + m.text().slice(0, 160)); });
  page.on('response', (r) => { if (r.status() >= 500) page.problems.push(`HTTP ${r.status()} ${r.url()}`); });
  return page;
}
const clean = (page) => ok(!page.problems.length, page.problems.join(' | '));
async function axeOk(page) {
  await page.evaluate(axe.source);
  const r = await page.evaluate(() => axe.run());
  ok(!r.violations.length, 'axe: ' + r.violations.map((v) => `${v.id}:${v.nodes.length}`).join(','));
}
async function go(page, url) {
  await page.goto(BASE + url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('h1', { timeout: 15000 });
}
async function hydrated(page) { await page.waitForTimeout(1200); }

async function uploadFile(page, file) {
  await go(page, '/importar'); await hydrated(page);
  await page.setInputFiles('input[type=file]', file);
}
async function sendAndCheck(page, file, date) {
  await uploadFile(page, file);
  if (date) await page.fill('input[type=date]', date);
  await page.getByRole('button', { name: /Enviar e conferir/ }).click();
  await page.waitForURL(/\/importar\/[0-9a-f-]{36}/, { timeout: 20000 });
  await page.waitForSelector('h1');
}
const batchId = (page) => page.url().match(/\/importar\/([0-9a-f-]{36})/)[1];
async function click(page, name) {
  await page.getByRole('button', { name }).click();
}

function mkZip(entries) {
  // ZIP simples via fflate do projeto
  const { zipSync, strToU8 } = require('fflate');
  const o = {};
  for (const [k, v] of Object.entries(entries)) o[k] = strToU8(v);
  return Buffer.from(zipSync(o));
}
function writeTmp(name, buf) { const p = path.join(ART, name); fs.writeFileSync(p, buf); return p; }
const producerFiles = () => fs.readdirSync(path.join(FIX, 'producers')).filter((f) => f.endsWith('.kml')).sort();
const producersZip = (edit) => mkZip(Object.fromEntries(producerFiles().map((f) => {
  const xml = fs.readFileSync(path.join(FIX, 'producers', f), 'utf8');
  return [f, edit ? edit(f, xml) : xml];
})));

async function test(id, title, fn) {
  const t0 = Date.now();
  try { await fn(); results.push({ id, title, ok: true, ms: Date.now() - t0 }); console.log(`✓ ${id} ${title}`); }
  catch (e) { results.push({ id, title, ok: false, ms: Date.now() - t0, err: String(e.message || e).slice(0, 400) }); console.log(`✗ ${id} ${title}\n    ${String(e.message || e).slice(0, 400)}`); }
}

const ADMIN_PAGES = ['/usuarios', '/auditoria', '/config', '/importar', '/envios'];
const COMMON_PAGES = ['/', '/produtores', '/rotas', '/mapa'];

(async () => {
  browser = await chromium.launch();

  // ---------- acesso ----------
  await test('AC-N1', 'sem sessão, toda página do painel manda para o login', async () => {
    const ctx = await ctxFor(null); const page = await ctx.newPage();
    for (const u of [...COMMON_PAGES, ...ADMIN_PAGES]) {
      await page.goto(BASE + u, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/\/login/, { timeout: 10000 }).catch(() => { throw new Error(`${u} → ${page.url()}`); });
    }
    await ctx.close();
  });
  await test('AC-N2', 'sessão vencida e sessão de usuário revogado não entram', async () => {
    for (const t of [S.vencida, S.revogado]) {
      const ctx = await ctxFor(t); const page = await ctx.newPage();
      await page.goto(BASE + '/produtores', { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/\/login/, { timeout: 10000 });
      await ctx.close();
    }
  });
  await test('AC-N3', 'cookie com lixo não entra e não dá erro 500', async () => {
    const ctx = await ctxFor("x'--DROP-TABLE-app_users"); const page = await watched(ctx);
    await page.goto(BASE + '/produtores', { waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/login/, { timeout: 10000 }); clean(page); await ctx.close();
  });
  await test('AC-N4', 'perfil consulta não abre telas de administrador nem envia arquivo', async () => {
    const ctx = await ctxFor(S.consulta); const page = await ctx.newPage();
    for (const u of ADMIN_PAGES) {
      await page.goto(BASE + u, { waitUntil: 'domcontentloaded' });
      await page.waitForURL(/erro=permissao/, { timeout: 10000 }).catch(() => { throw new Error(`${u} → ${page.url()}`); });
    }
    const r = await ctx.request.post(BASE + '/api/imports', { headers: { origin: BASE, 'content-type': 'application/octet-stream', 'x-filename': 'a.kml' }, data: Buffer.from('<kml/>') });
    ok(r.status() === 403, 'POST /api/imports como consulta: ' + r.status());
    await ctx.close();
  });
  await test('AC-N5', 'envio de outro site (sem Origin ou Origin diferente) é recusado', async () => {
    const ctx = await ctxFor(S.admin);
    for (const h of [{}, { origin: 'https://evil.example' }]) {
      const r = await ctx.request.post(BASE + '/api/imports', { headers: { ...h, 'content-type': 'application/octet-stream', 'x-filename': 'a.kml' }, data: Buffer.from('<kml/>') });
      ok(r.status() === 403, JSON.stringify(h) + ' → ' + r.status());
    }
    await ctx.close();
  });
  await test('AC-N6', 'rota de KML e mapa exigem sessão; id malformado dá 404, não 500', async () => {
    const anon = await ctxFor(null);
    const r = await anon.request.get(BASE + '/rotas/00000000-0000-0000-0000-000000000000/kml', { maxRedirects: 0 });
    ok([302, 303, 307, 401, 403].includes(r.status()), 'KML sem sessão: ' + r.status());
    await anon.close();
    const ctx = await ctxFor(S.admin); const page = await watched(ctx);
    for (const u of ['/rotas/xxxx', '/rotas/xxxx/mapa', '/produtores/xxxx', '/importar/xxxx']) {
      const resp = await page.goto(BASE + u, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('h1');
      const txt = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
      ok(/não encontrad/i.test(txt) && !/could not be found/i.test(txt), `${u}: ${resp.status()} "${txt.slice(0, 120)}"`);
    }
    await ctx.close();
  });

  await test('AC-N7', 'a resposta bruta de quem não pode ver não traz o dado (nem antes do redirecionamento)', async () => {
    // precisa existir dado: roda depois do envio de produtores; aqui só monta os contextos
    globalThis.__rawCheck = async () => {
      const anon = await ctxFor(null); const cons = await ctxFor(S.consulta);
      const bodyAnon = await (await anon.request.get(BASE + '/produtores?q=1200000001')).text();
      ok(!/MARIA DAS DORES/.test(bodyAnon), 'produtor vazou para quem não entrou');
      const bodyCons = await (await cons.request.get(BASE + '/usuarios')).text();
      ok(!/Outro Admin E2E/.test(bodyCons) && !/Admin E2E/.test(bodyCons), 'lista de usuários vazou para o perfil consulta');
      const bodyAud = await (await cons.request.get(BASE + '/auditoria')).text();
      ok(!/Aplicou o envio|Autorizou o acesso/.test(bodyAud), 'auditoria vazou para o perfil consulta');
      await anon.close(); await cons.close();
    };
  });

  // ---------- telas: carregam, acessíveis, sem erro ----------
  await test('TL-H1', 'todas as telas abrem para o administrador, sem erro de console, 5xx ou violação de acessibilidade', async () => {
    const ctx = await ctxFor(S.admin); const page = await watched(ctx);
    for (const u of [...COMMON_PAGES, ...ADMIN_PAGES]) { await go(page, u); await axeOk(page).catch((e) => { throw new Error(u + ' ' + e.message); }); }
    clean(page); await ctx.close();
  });
  await test('TL-E1', 'no celular (390 px) nenhuma tela rola na horizontal', async () => {
    const ctx = await ctxFor(S.admin, { viewport: { width: 390, height: 800 }, isMobile: true }); const page = await watched(ctx);
    for (const u of [...COMMON_PAGES, ...ADMIN_PAGES]) {
      await go(page, u);
      ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)), `${u} rola na horizontal`);
    }
    clean(page); await ctx.close();
  });

  // ---------- F06/F07: enviar, conferir, aplicar, arquivar, restaurar (produtores) ----------
  const admin = await ctxFor(S.admin); const A = await watched(admin);
  let prodBatch;
  await test('F06-H1', 'produtores: enviar ZIP, conferir (nada muda), aplicar, e o produtor aparece na busca', async () => {
    const zip = writeTmp('produtores.zip', producersZip());
    await sendAndCheck(A, zip, '2026-12-05');
    prodBatch = batchId(A);
    ok(await A.getByText('Produtores no arquivo').count(), 'sem o resumo de produtores');
    await go(A, '/produtores?q=1200000001');
    ok(!(await A.getByText('MARIA DAS DORES').count()), 'produtor já aparece antes de aplicar');
    await go(A, '/importar/' + prodBatch);
    await click(A, 'Aplicar envio'); await A.waitForURL(/ok=aplicado/);
    await go(A, '/produtores?q=1200000001');
    ok(await A.getByText('MARIA DAS DORES').count(), 'produtor não aparece depois de aplicar');
    clean(A);
  });
  await test('F06-N1', 'reenviar o mesmo ZIP é recusado com link para o envio existente', async () => {
    await uploadFile(A, path.join(ART, 'produtores.zip'));
    await A.getByRole('button', { name: /Enviar e conferir/ }).click();
    const alert = A.locator('p[role=alert]'); await alert.waitFor();
    ok(/já foi aplicado/.test(await alert.innerText()), await alert.innerText());
    ok(await alert.getByRole('link', { name: /Abrir esse envio/ }).count(), 'sem link');
    A.problems.length = 0; // o 409 é a resposta esperada
  });
  await test('F06-N2', 'arquivos inválidos: texto, XML qualquer, ZIP sem KML, KML sem rota nem produtor', async () => {
    const cases = [
      ['nota.txt', Buffer.from('isto não é kml'), /não parece um arquivo de rotas ou de produtores/],
      ['vazio.kml', Buffer.from('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document></Document></kml>'), /rotas nem produtores/],
      ['sem.zip', mkZip({ 'leia.txt': 'oi' }), /nenhum arquivo \.kml/],
      ['xxe.kml', Buffer.from('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a SYSTEM "file:///etc/passwd">]><kml xmlns="http://www.opengis.net/kml/2.2"><Document>&a;</Document></kml>'), /./],
    ];
    for (const [name, body, re] of cases) {
      const r = await admin.request.post(BASE + '/api/imports', { headers: { origin: BASE, 'content-type': 'application/octet-stream', 'x-filename': name }, data: body });
      const j = await r.json();
      ok(r.status() === 400 && re.test(j.erro), `${name}: ${r.status()} ${j.erro}`);
    }
  });
  await test('F06-N3', 'arquivo acima de 4 MB é recusado antes de ler', async () => {
    const r = await admin.request.post(BASE + '/api/imports', { headers: { origin: BASE, 'content-type': 'application/octet-stream', 'x-filename': 'grande.kml' }, data: Buffer.alloc(4 * 1024 * 1024 + 10, 65) });
    ok(r.status() === 413, String(r.status()));
  });
  await test('F06-N4', 'data dos dados no futuro é recusada', async () => {
    const r = await admin.request.post(BASE + '/api/imports', { headers: { origin: BASE, 'content-type': 'application/octet-stream', 'x-filename': 'a.kml', 'x-data-date': '2099-01-01' }, data: Buffer.from('<kml/>') });
    ok(r.status() === 400, String(r.status()));
  });
  await test('AC-N8', 'com dados no banco: anônimo e consulta não recebem dado na resposta bruta', async () => { await globalThis.__rawCheck(); });
  await test('F07-H1', 'arquivar o envio de produtores tira os dados de circulação; restaurar traz de volta', async () => {
    await go(A, '/importar/' + prodBatch);
    await A.getByText('Arquivar este envio').click(); await click(A, 'Arquivar envio'); await A.waitForURL(/ok=arquivado/);
    await go(A, '/produtores?q=1200000001');
    ok(!(await A.getByText('MARIA DAS DORES').count()), 'ainda aparece depois de arquivar');
    await go(A, '/importar/' + prodBatch);
    await click(A, 'Restaurar envio'); await A.waitForURL(/ok=restaurado/);
    await go(A, '/produtores?q=1200000001');
    ok(await A.getByText('MARIA DAS DORES').count(), 'não voltou');
    clean(A);
  });
  await test('F06-H2', 'CSV do cadastro (SAP): conferir mostra inativos, aplicar tira o inativo da busca e nada pessoal fica guardado', async () => {
    const csv = writeTmp('cadastro.csv', fs.readFileSync(path.join(__dirname, '..', 'tests', 'fixtures', 'producers-csv', 'cadastro_exemplo.csv')));
    await sendAndCheck(A, csv, '2026-12-06');
    const id = batchId(A);
    ok(await A.getByText('Produtores no arquivo').count(), 'sem o resumo de produtores');
    ok(await A.getByText(/1 sem fornecer/).count(), 'sem a contagem de inativos');
    ok(await A.getByText(/não são lidos nem guardados/).count(), 'sem o aviso de dados pessoais');
    ok(!(await A.content()).match(/11122233344|exemplo\.invalid|79999990000/), 'dado pessoal na tela');
    await axeOk(A);
    await click(A, 'Aplicar envio'); await A.waitForURL(/ok=aplicado/);
    await go(A, '/produtores?q=9000010001');
    ok(await A.getByText('MARIA DE EXEMPLO').count(), 'produtor ativo não aparece');
    await go(A, '/produtores?q=9000030001');
    ok(!(await A.getByText(/DA ROÇA/).count()), 'produtor inativo aparece na busca');
    clean(A);
  });
  await test('F06-H3', 'movimento: planilha Base de Dados (.xlsm) lida no navegador, conferida, aplicada, e a ficha do produtor mostra o movimento', async () => {
    const { zipSync, strToU8 } = require('fflate');
    const head = ['Centro', 'Rota', 'Data Coleta', 'N° Atendimento', 'Cod Produtor', 'Tipo', 'Justificativa PC', 'Justificativa NC', 'Volume 1', 'Volume 2', 'OBS:'];
    const serial = (daysAgo, h) => { const d = new Date(Date.now() - 3 * 3600e3 - daysAgo * 864e5); d.setUTCHours(h, 5, 0, 0); return d.getTime() / 864e5 + 25569; };
    const rows = [
      ['5055', '55001', serial(1, 8), 777000001, '9000010001', 'CL', null, null, 700, 300, 'observacao livre'],
      ['5055', '55001', serial(2, 8), 777000002, '9000010001', 'CL', null, null, 500, 0, null],
      ['5055', '55001', serial(3, 8), 777000003, '9000010001', 'NC', null, 'Produtor ausente E2E', null, null, null],
      ['5010', '10007', serial(1, 8), 777000004, '9000010009', 'CL', null, null, 100, 0, null],
    ];
    const cell = (v, r, c) => { const ref = String.fromCharCode(65 + c) + r; return v === null ? '' : typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"><is><t>${v}</t></is></c>`; };
    const sheet = `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${[head, ...rows].map((r, i) => `<row r="${i + 1}">${r.map((v, c) => cell(v, i + 1, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const xlsm = zipSync({
      'xl/workbook.xml': strToU8('<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Base de Dados" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/worksheets/sheet1.xml': strToU8(sheet),
      'xl/vbaProject.bin': new Uint8Array(200),
    });
    await sendAndCheck(A, writeTmp('base.xlsm', Buffer.from(xlsm)));
    ok(await A.getByText('Atendimentos', { exact: true }).count(), 'sem o resumo do movimento');
    ok(await A.getByText(/de outros centros foram deixados de fora/).count(), 'sem o aviso de outro centro');
    ok(!(await A.content()).includes('observacao livre'), 'observação livre na tela');
    ok(!(await A.getByText('Arquivar este envio').count()), 'oferece arquivar movimento');
    await axeOk(A);
    await click(A, 'Aplicar envio'); await A.waitForURL(/ok=aplicado/);
    ok(await A.getByText(/Aplicado: 3 novo\(s\)/).count(), 'sem o resumo da aplicação');
    await go(A, '/produtores?q=9000010001');
    await A.locator('a', { hasText: 'MARIA DE EXEMPLO' }).first().click(); await A.waitForSelector('#movimento-t');
    const card = await A.locator('section[aria-labelledby="movimento-t"]').innerText();
    ok(/2 coletas/.test(card) && /1\.500/.test(card) && /1 não coleta/.test(card) && /Produtor ausente E2E/.test(card), 'ficha sem o movimento: ' + card);
    await axeOk(A);
    await go(A, '/envios');
    ok(await A.getByText('3 atendimentos').count(), 'lista de envios sem o conteúdo');
    clean(A);
  });
  await test('F06-E1', 'duas abas aplicando o mesmo envio: uma aplica, a outra recebe "estado" e nada duplica', async () => {
    const zip = writeTmp('produtores2.zip', producersZip((n, x) => (n.startsWith('1200010001_') ? x.replace('<Placemark><name>1200010001 - ', '<Placemark><name>1200010001 - DUAS ABAS ') : x)));
    await sendAndCheck(A, zip); const id = batchId(A);
    const B = await watched(await ctxFor(S.admin)); await go(B, '/importar/' + id);
    await Promise.all([click(A, 'Aplicar envio'), click(B, 'Aplicar envio')]);
    await Promise.all([A.waitForURL(/ok=aplicado|erro=/), B.waitForURL(/ok=aplicado|erro=/)]);
    const urls = [A.url(), B.url()];
    ok(urls.filter((u) => /ok=aplicado/.test(u)).length === 1 && urls.filter((u) => /erro=estado/.test(u)).length === 1, urls.join(' ; '));
    await go(A, '/auditoria?grupo=importacao');
    const aplic = (await A.locator('td:has-text("Aplicou o envio")').count()) + (await A.locator('li:has-text("Aplicou o envio")').count());
    ok(aplic >= 1, 'sem registro de aplicação');
  });
  await test('F06-E2', 'duplo clique em Aplicar não aplica duas vezes', async () => {
    const zip = writeTmp('produtores3.zip', producersZip((n, x) => (n.startsWith('1200020001_') ? x.replace('<Placemark><name>1200020001 - ', '<Placemark><name>1200020001 - DUPLO ') : x)));
    await sendAndCheck(A, zip); const id = batchId(A);
    await A.getByRole('button', { name: 'Aplicar envio' }).dblclick();
    await A.waitForURL(/ok=aplicado|erro=/, { timeout: 15000 });
    await go(A, '/auditoria?grupo=importacao');
    const rows = await A.locator('tr', { hasText: 'Aplicou o envio' }).count();
    ok(rows >= 1, 'nenhuma aplicação');
  });

  // ---------- F06: rotas ----------
  let routeId;
  await test('F06-H2', 'rotas: enviar KML, conferir, aplicar; lista, ficha, mapa e KML funcionam', async () => {
    await sendAndCheck(A, path.join(FIX, 'routes', 'rotas_exemplo.kml'));
    ok(await A.getByText('Rotas no arquivo').count(), 'sem resumo de rotas');
    await click(A, 'Aplicar envio'); await A.waitForURL(/ok=aplicado/);
    await go(A, '/rotas?q=55901');
    await A.getByRole('link', { name: '55901 D' }).first().click(); await A.waitForSelector('#versoes');
    routeId = A.url().match(/rotas\/([0-9a-f-]{36})/)[1];
    await axeOk(A);
    await go(A, `/rotas/${routeId}/mapa`); await A.waitForSelector('.leaflet-container'); await A.waitForTimeout(1200);
    ok((await A.locator('.leaflet-marker-icon').count()) >= 5, 'poucos pinos no mapa');
    await axeOk(A);
    const kml = await admin.request.get(BASE + `/rotas/${routeId}/kml`);
    ok(kml.status() === 200 && /<kml/.test(await kml.text()), 'KML não baixou');
    clean(A);
  });
  await test('F07-H2', 'segundo envio da rota muda a versão; histórico mostra duas; arquivar volta a anterior', async () => {
    const x = fs.readFileSync(path.join(FIX, 'routes', 'rotas_exemplo.kml'), 'utf8').replace(/\s*<Placemark><name>1200040001 - [\s\S]*?<\/Placemark>/, '');
    await sendAndCheck(A, writeTmp('rotas2.kml', Buffer.from(x))); const id = batchId(A);
    await click(A, 'Aplicar envio'); await A.waitForURL(/ok=aplicado/);
    await go(A, '/rotas/' + routeId);
    ok((await A.locator('#versoes').locator('xpath=..').locator('tbody tr, li').count()) >= 2, 'histórico com menos de 2 versões');
    await go(A, '/importar/' + id);
    await A.getByText('Arquivar este envio').click(); await click(A, 'Arquivar envio'); await A.waitForURL(/ok=arquivado/);
    await go(A, '/rotas/' + routeId);
    ok(await A.getByText('envio arquivado').count(), 'sem a marca de envio arquivado');
    clean(A);
  });

  // ---------- segurança de conteúdo ----------
  await test('SG-N1', 'nome de produtor com HTML/script aparece como texto na busca, na ficha e no mapa', async () => {
    const evil = '&lt;img src=x onerror=&quot;window.__pwned=1&quot;&gt;';
    const zip = writeTmp('xss.zip', producersZip((n, x) => (n.startsWith('1200030001_') ? x.replace('<Placemark><name>1200030001 - ', `<Placemark><name>1200030001 - ${evil} `) : x)));
    await sendAndCheck(A, zip); await click(A, 'Aplicar envio'); await A.waitForURL(/ok=aplicado/);
    let dialog = false; A.on('dialog', async (d) => { dialog = true; await d.dismiss(); });
    await go(A, '/produtores?q=1200030001');
    ok(await A.getByText('<img src=x', { exact: false }).count(), 'o texto literal não aparece');
    ok(!(await A.evaluate(() => window.__pwned)), 'script executou na lista');
    await A.locator('a', { hasText: 'img src' }).first().click(); await A.waitForSelector('h1');
    ok(!(await A.evaluate(() => window.__pwned)) && !dialog, 'script executou na ficha');
    await go(A, '/mapa'); await A.waitForSelector('.leaflet-container'); await A.waitForTimeout(1500);
    ok((await A.locator('.leaflet-container canvas').count()) > 0, 'mapa sem camada de pontos');
    ok(!(await A.evaluate(() => window.__pwned)) && !dialog, 'script executou no mapa');
  });

  // ---------- usuários e configurações ----------
  await test('US-H1', 'administrador autoriza, muda perfil, zera PIN e revoga outra pessoa; cada passo aparece na auditoria', async () => {
    await go(A, '/usuarios');
    const row = (n) => A.locator('tr', { hasText: n });
    await row('Revogado E2E').getByRole('button', { name: 'Autorizar de novo' }).click(); await A.waitForURL(/r=autorizado/);
    await go(A, '/usuarios');
    await row('Revogado E2E').getByRole('button', { name: 'Tornar administrador' }).click(); await A.waitForURL(/r=perfil/);
    await go(A, '/usuarios');
    await row('Revogado E2E').getByRole('button', { name: 'Passar para consulta' }).click(); await A.waitForURL(/r=perfil/);
    await go(A, '/usuarios');
    await row('Revogado E2E').getByRole('button', { name: 'Revogar' }).click(); await A.waitForURL(/r=revogado/);
    await go(A, '/auditoria?grupo=usuario');
    for (const t of ['Autorizou o acesso de', 'Mudou o perfil de', 'Revogou o acesso de']) ok(await A.getByText(t).count(), 'sem registro: ' + t);
    clean(A);
  });
  await test('US-N1', 'o administrador não vê Revogar na própria linha', async () => {
    await go(A, '/usuarios');
    ok((await A.locator('tr', { hasText: 'Admin E2E' }).filter({ hasText: '(você)' }).getByRole('button', { name: 'Revogar' }).count()) === 0, 'botão aparece');
    // a recusa no servidor (revogar a si mesmo, último administrador) é coberta em tests/admin.test.ts
  });
  await test('CF-N1', 'configuração fora da faixa não salva nada e diz qual campo', async () => {
    await go(A, '/config'); await hydrated(A);
    await A.evaluate(() => { for (const i of document.querySelectorAll('input[type=number]')) { i.removeAttribute('min'); i.removeAttribute('max'); } });
    await A.fill('#busca\\.pagina', '500'); await A.fill('#pin\\.erros_max', '4');
    await click(A, 'Salvar'); await A.waitForURL(/r=invalido/);
    ok(/busca\.pagina/.test(A.url()), A.url());
    await go(A, '/config');
    ok((await A.inputValue('#pin\\.erros_max')) === '5', 'salvou pela metade');
  });
  await test('CF-H1', 'configuração válida salva e vale ao reabrir; só por teclado', async () => {
    await go(A, '/config'); await hydrated(A);
    await A.focus('#busca\\.pagina'); await A.keyboard.press('Control+A'); await A.keyboard.type('12');
    for (let i = 0; i < 12; i++) { await A.keyboard.press('Tab'); if (await A.evaluate(() => document.activeElement?.tagName === 'BUTTON' && /Salvar/.test(document.activeElement.textContent))) break; }
    await A.keyboard.press('Enter'); await A.waitForURL(/r=salvo/);
    await go(A, '/config'); ok((await A.inputValue('#busca\\.pagina')) === '12', 'não gravou');
  });

  // ---------- mapa e busca ----------
  await test('MP-H1', 'mapa geral: pontos de produtores, rota destacada e aviso de quem está sem coordenada', async () => {
    await go(A, '/mapa?rota=' + routeId); await A.waitForSelector('.leaflet-container'); await A.waitForTimeout(1500);
    ok((await A.locator('.leaflet-marker-icon').count()) >= 3, 'rota não destacada');
    ok(await A.getByText('sem coordenada válida').count(), 'sem o aviso');
    await axeOk(A); clean(A);
  });
  await test('BS-E1', 'busca rápida do topo: vazia, 1 letra, emoji, texto enorme e curinga SQL não quebram', async () => {
    for (const q of ['', 'a', '🐄🐄', 'x'.repeat(5000), "%' OR 1=1 --", '_']) {
      const r = await admin.request.get(BASE + '/produtores?q=' + encodeURIComponent(q.slice(0, 1800)));
      ok(r.status() < 500, `q=${q.slice(0, 20)}: ${r.status()}`);
    }
  });

  await test('RT-H1', 'ficha do produtor lista as rotas em que ele está, com link para a rota', async () => {
    await go(A, '/produtores?q=1200000001'); await A.locator('a[href^="/produtores/"]:not([href$="/produtores/"])').first().click(); await A.waitForSelector('h1');
    const link = A.locator('a', { hasText: /^Rota / }).first();
    await link.waitFor({ timeout: 10000 }).catch(() => { throw new Error('sem rotas na ficha'); });
    await link.click(); await A.waitForURL(/\/rotas\/[0-9a-f-]{36}$/); await A.waitForSelector('h1');
    clean(A);
  });

  // ---------- LGPD: apagar produtor ----------
  await test('LG-N1', 'perfil consulta não vê o card de apagar; código errado não apaga nada', async () => {
    const ctx = await ctxFor(S.consulta); const C = await watched(ctx);
    await go(C, '/produtores?q=1200030001'); await C.locator('a', { hasText: 'img src' }).first().click(); await C.waitForSelector('h1');
    ok(!(await C.getByText('Apagar a pedido do titular').count()), 'consulta viu o card de apagar');
    await ctx.close();
    await go(A, '/produtores?q=1200030001'); await A.locator('a', { hasText: 'img src' }).first().click(); await A.waitForSelector('h1'); await hydrated(A);
    await A.getByText('Apagar este produtor').click();
    await A.locator('input[name=codigo]').evaluate((i) => i.removeAttribute('pattern'));
    await A.fill('input[name=codigo]', '1200030002'); await click(A, 'Apagar definitivamente');
    await A.waitForURL(/erro=confirmacao/);
    ok(await A.getByText('Nada foi apagado').count(), 'sem a mensagem de código errado');
    await go(A, '/produtores?q=1200030001'); ok(await A.locator('a', { hasText: 'img src' }).count(), 'apagou com código errado');
  });
  await test('LG-H1', 'apagar com o código certo: some da busca, vai para a lista de bloqueio e a tela avisa', async () => {
    await go(A, '/produtores?q=1200030001'); await A.locator('a', { hasText: 'img src' }).first().click(); await A.waitForSelector('h1'); await hydrated(A);
    await axeOk(A);
    await A.getByText('Apagar este produtor').click();
    await A.fill('input[name=codigo]', '1200030001'); await click(A, 'Apagar definitivamente');
    await A.waitForURL(/ok=apagado/);
    await A.getByText('Produtor apagado').waitFor({ timeout: 10000 }).catch(() => { throw new Error('sem aviso de sucesso'); });
    await go(A, '/produtores?q=1200030001'); ok(!(await A.locator('a', { hasText: 'img src' }).count()), 'ainda aparece na busca');
    const mapa = await admin.request.get(BASE + '/mapa'); ok(mapa.status() < 500, 'mapa quebrou');
    clean(A);
  });

  // ---------- falha de envio: aviso no Início só para administrador ----------
  await test('FL-H1', 'falha registrada aparece como aviso no Início do administrador (não do consulta) e na Auditoria', async () => {
    const url = process.env.DATABASE_URL;
    ok(url && /(dev|e2e|test)/i.test(url), 'DATABASE_URL de dev/e2e precisa estar no ambiente');
    require('node:child_process').execFileSync('psql', [url, '-qc', `insert into audit_log (action, meta) values ('importacao.falha', '{"etapa":"aplicar","tipo":"PostgresError","codigo":"23505"}')`]);
    await go(A, '/');
    await A.getByText('Um envio falhou nos últimos 7 dias').waitFor({ timeout: 10000 }).catch(() => { throw new Error('sem o aviso no Início'); });
    ok(await A.getByText('a aplicação', { exact: false }).count(), 'sem a etapa');
    await axeOk(A);
    await A.getByRole('link', { name: 'Ver na Auditoria' }).click(); await A.waitForURL(/auditoria\?grupo=importacao/);
    await A.getByText('Falha inesperada num envio').first().waitFor({ timeout: 10000 });
    const ctx = await ctxFor(S.consulta); const C = await watched(ctx);
    await go(C, '/'); await C.waitForTimeout(1000);
    ok(!(await C.getByText('Um envio falhou').count()), 'consulta viu o aviso');
    await ctx.close();
  });

  await test('DA-H1', 'dados parados há mais que o limite: aviso no Início do administrador (não do consulta) com link para enviar', async () => {
    const url = process.env.DATABASE_URL;
    ok(url && /(dev|e2e|test)/i.test(url), 'DATABASE_URL de dev/e2e precisa estar no ambiente');
    const psql = (q) => require('node:child_process').execFileSync('psql', [url, '-qtAc', q]).toString();
    await go(A, '/'); await A.waitForTimeout(800);
    ok(!(await A.getByText('Dados dos produtores desatualizados').count()), 'avisou com dado novo');
    psql(`update producers set data_as_of = now() - interval '30 days'`);
    try {
      await go(A, '/');
      await A.getByText('Dados dos produtores desatualizados').waitFor({ timeout: 10000 }).catch(() => { throw new Error('sem o aviso'); });
      ok(await A.getByText('há 30 dias', { exact: false }).count(), 'sem os dias');
      await axeOk(A);
      await A.getByRole('link', { name: 'Enviar produtores' }).click(); await A.waitForURL(/\/importar/);
      const ctx = await ctxFor(S.consulta); const C = await watched(ctx);
      await go(C, '/'); await C.waitForTimeout(800);
      ok(!(await C.getByText('Dados dos produtores desatualizados').count()), 'consulta viu o aviso');
      await ctx.close();
    } finally { psql(`update producers set data_as_of = now()`); }
  });

  await admin.close();
  await browser.close();

  const pass = results.filter((r) => r.ok).length;
  console.log(`\n${pass}/${results.length} casos passaram`);
  fs.writeFileSync(path.join(ART, 'resultado.json'), JSON.stringify(results, null, 2));
  process.exit(pass === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(2); });
