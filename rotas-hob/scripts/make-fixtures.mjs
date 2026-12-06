// Gera fixtures/producers/*.kml com produtores FICTÍCIOS na mesma estrutura do export do
// SmartQuestion (descrição em HTML escapado, campos com rótulo, cidade e tipo no fim).
// Os CPFs são inventados e existem só para provar que o importador não os guarda.
// Dados reais NUNCA entram neste repositório.
import { mkdirSync, writeFileSync } from 'node:fs';

const first = ['MARIA', 'JOSE', 'ANA', 'JOAO', 'LUCIA', 'PEDRO', 'RITA', 'CARLOS', 'TEREZA', 'PAULO', 'ELZA', 'MANOEL'];
const mid = ['DAS DORES', 'DA SILVA', 'DE JESUS', 'DOS SANTOS', 'DE OLIVEIRA', 'APARECIDA', 'ALVES', 'GOMES'];
const kinds = ['GRANEL', 'GRANEL', 'GRANEL', 'COOP. GRANEL INDIV.', 'COLETIVO', 'AJUNTADOR'];
const cities = ['Cidade Exemplo', 'Vila Modelo', 'Povoado Teste'];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let seed = 7;
const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];

const meta = {};   // n → { code, name, lat, lon } da primeira geração (as rotas de exemplo reutilizam)

function producer(n, o = {}) {
  const supplier = 120000 + (n - 1);
  const code = `${supplier}0001`;
  // nomes únicos e determinísticos: primeiro nome varia com n, sobrenome com n/12
  const name = o.name ?? `${first[n % first.length]} ${mid[Math.floor(n / first.length) % mid.length]} EXEMPLO`;
  const lat = o.lat ?? -10.13 + (rnd() - 0.5) * 0.4;
  const lon = o.lon ?? -37.58 + (rnd() - 0.5) * 0.4;
  const kind = o.kind ?? pick(kinds);
  meta[n] ??= { code, name, lat, lon };
  const day = String(1 + (n % 27)).padStart(2, '0');
  const lines = [
    `FAZENDA EXEMPLO ${n} ZONA RURAL 49000-000`,
    `Código da Região: 900.0`,
    `Código Fornecedor: ${supplier}.0`,
    `Volume médio SAP: 0.0`,
    `CPF: ${String(10000000000 + n)}`,
    `Nome do fornecedor SAP: ${name}`,
    `Código da sub-região: 9001`,
    `Descrição da Região: REGIAO EXEMPLO`,
    `Capacidade do tanque: ${[500, 1000, 2000][n % 3]}.0`,
    `Usuário sup. de qualidade: SUPQ`,
    `Código sup. qualidade: 0900`,
    `Descrição sup. de qualidade: SUPERVISORA QUALIDADE EXEMPLO`,
    `Data do último atendimento: ${day}/10/2026 10:27:44`,
    `Volume médio: ${200 + (n % 100) * 7}.0`,
    `Último atendimento: Coleta\nVolume coletado: ${150 + (n % 100) * 5} lts\nSobra no tanque:  lts\nData: ${day}/10/2026 10:25:09`,
    `Análise 1: `,
    `Volume planejado: ${210 + (n % 100) * 7}.0`,
    `Código Sup. De Campo: 0901`,
    `Descrição sup. de campo: SUPERVISOR CAMPO EXEMPLO`,
    `Usuário sup. de campo: SUPC`,
    `Descrição da sub-região: SUB EXEMPLO`,
    `Amostra coletada no período?: false`,
    o.city ?? pick(cities),
    kind,
  ];
  const html = esc(lines.join('<br>'));
  return `    <Placemark><name>${code} - ${esc(name)}</name>
      <description>${html}</description>
      <Point><coordinates>${lon.toFixed(7)},${lat.toFixed(7)},0 </coordinates></Point>
    </Placemark>`;
}

const wrap = (title, body) => `<?xml version='1.0' encoding='UTF-8'?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${title}</name>
${body}
  </Document>
</kml>
`;

mkdirSync('fixtures/producers', { recursive: true });
const files = {};
for (let n = 1; n <= 28; n++) {
  const o = n === 1 ? { name: 'MARIA DAS DORES EXEMPLO', lat: -10.1306733, lon: -37.5840883, city: 'Cidade Exemplo', kind: 'GRANEL' } : {};
  const p = producer(n, o);
  const code = `${120000 + n - 1}0001`;
  files[`${code}_PRODUTOR_${n}.kml`] = wrap(`${code} - produtor ${n}`, p);
}
// mesmo código, outra coordenada (o arquivo de rotas traz o produtor em outro ponto)
files['1200000001_segunda_coordenada.kml'] = wrap('1200000001 - outra coordenada',
  producer(1, { name: 'MARIA DAS DORES EXEMPLO', lat: -10.2, lon: -37.6, city: 'Cidade Exemplo', kind: 'GRANEL' }));
// latitude inválida: gravada como veio, marcada inválida
files['produtor_latitude_invalida.kml'] = wrap('1299990001 - latitude inválida',
  producer(9999, { name: 'JOAO COORDENADA INVALIDA EXEMPLO', lat: -310.5, lon: -37.1 }));
for (const [f, c] of Object.entries(files)) writeFileSync(`fixtures/producers/${f}`, c);
console.log(Object.keys(files).length, 'arquivos em fixtures/producers');

// ---- Rotas (export combinado): uma pasta por rota, com trajeto e pontos planejados.
// Tudo inventado: apoios, códigos e trajetos. O produtor 1 aparece na rota 55903 R em OUTRA
// coordenada, e há um produtor que não existe na base (código 1299990099).
const apoios = {
  lat: ['LAT-TST - LATICINIO TESTE', -37.5, -10.2],
  lvd: ['TST001-LVD', -37.51, -10.21],
  balsa: ['BALSA TESTE', -37.52, -310.5],   // latitude fora da faixa: gravada como veio
  garagem: ['GARAGEM EXEMPLO', -37.53, -10.22],
};
const stop = (name, lon, lat, desc = '') => `        <Placemark><name>${esc(name)}</name>
          <description>${esc(desc)}</description>
          <Point><coordinates>${lon},${lat},0 </coordinates></Point>
        </Placemark>`;
const ap = (k) => stop(apoios[k][0], apoios[k][1], apoios[k][2]);
const pr = (n, o = {}) => {
  const m = meta[n];
  return stop(`${m.code} - ${m.name}`, o.lon ?? m.lon.toFixed(7), o.lat ?? m.lat.toFixed(7), `Ordem de visita ${o.ord ?? n}`);
};
function route(label, planned, ended, km, stops, coords) {
  return `    <Folder><name>${label} - ${label} - ${planned} - ${ended}</name>
      <Folder><name>Trajeto Planejado</name>
        <Placemark><name>Trajeto Planejado</name>
          <description>${esc(`Distância: ${km} km`)}</description>
          <LineString><tessellate>1</tessellate><coordinates>${coords.join(' ')}</coordinates></LineString>
        </Placemark>
      </Folder>
      <Folder><name>Pontos Planejados</name>
${stops.join('\n')}
      </Folder>
    </Folder>`;
}
const trk = (...ns) => ns.map((n) => `${meta[n].lon.toFixed(7)},${meta[n].lat.toFixed(7)},0`);
const rotas = [
  route('55901 D', '04/12/2026 16:42', 'Sem dt. fim', '38.5',
    [ap('lat'), pr(1), pr(2), pr(3), pr(4), pr(5), ap('lat')],
    ['-37.5,-10.2,0', ...trk(1, 2, 3, 4, 5), '-37.5,-10.2,0']),
  route('55902 D', '04/12/2026 17:05', '05/12/2026 03:30', '51.2',
    [ap('lat'), pr(6), pr(7), ap('balsa'), pr(8), pr(9), pr(10), ap('lvd')],
    ['-37.5,-10.2,0', ...trk(6, 7, 8, 9, 10), '-37.51,-10.21,0']),
  route('55903 R', '05/12/2026 06:10', 'Sem dt. fim', '12.8',
    [ap('garagem'), pr(1, { lon: '-37.6000000', lat: '-10.2000000' }), pr(11), stop('1299990099 - PRODUTOR FORA DA BASE EXEMPLO', '-37.55', '-10.15'), ap('lat')],
    ['-37.53,-10.22,0', '-37.6,-10.2,0', ...trk(11), '-37.5,-10.2,0']),
];
mkdirSync('fixtures/routes', { recursive: true });
writeFileSync('fixtures/routes/rotas_exemplo.kml', `<?xml version='1.0' encoding='UTF-8'?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Rotas de exemplo</name>
${rotas.join('\n')}
  </Document>
</kml>
`);
console.log(rotas.length, 'rotas em fixtures/routes');
