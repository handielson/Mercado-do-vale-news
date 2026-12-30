// brand-order-v1 (13/12/2026): a lista do WhatsApp segue a ordem única das marcas (Samsung primeiro).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const code = () => JSON.parse(fs.readFileSync(snapshot, 'utf8')).nodes.find((n) => n.name === 'Vendas - Contexto Produtos').parameters.jsCode;

test('brand-order-v1: lista do WhatsApp com Samsung primeiro e o resto como era', { skip: !snapshot && 'sem snapshot do n8n' }, async () => {
  const c = code();
  assert.match(c, /brand-order-v1: ordem única das marcas/);
  assert.match(c, /url: 'https:\/\/api\.xiaomipetrolina\.com\.br\/public\/brand-order'/);
  // roda só a parte da ordem (do padrão até o rank), com a API fora do ar → usa o padrão
  const ini = c.indexOf('const brandOrderPadraoV1'); const fim = c.indexOf('const quoteBrandGroupV227 =', ini);
  const base = c.slice(c.indexOf('const quoteBrandGroupBaseV1 = (product) => {'));
  const baseFn = base.slice(0, base.indexOf('\n};') + 3);
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const chaveIni = c.indexOf('const marcaChaveV1 ='); const chaves = c.slice(chaveIni, c.indexOf('const searchText =', chaveIni));
  const run = new AsyncFunction('$getWorkflowStaticData', 'helpers', 'normalize',
    'const base = {}, sortedProducts = [], marcaNomesV1 = new Map();' + chaves + c.slice(ini, fim) + baseFn.replace('const quoteBrandGroupBaseV1', 'const quoteBrandGroupBaseV1') + '\nreturn { brandOrderRankV1, quoteBrandGroupBaseV1 };');
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const { brandOrderRankV1, quoteBrandGroupBaseV1 } = await run(() => ({}), { httpRequest: async () => { throw new Error('fora'); } }, norm);
  const marca = { Redmi: 'Xiaomi', Poco: 'Xiaomi', iPhone: 'Apple', Galaxy: 'Samsung', Moto: 'Motorola' }; // a marca vem do cadastro
  const doCadastro = (name) => ({ name, brand: marca[name.split(' ')[0]] || name.split(' ')[0] });
  const rank = (name) => { const g = quoteBrandGroupBaseV1(doCadastro(name)); return brandOrderRankV1(g.label, g.rank); };
  const ordem = ['Redmi 15C', 'Poco C85', 'iPhone 15', 'Galaxy A17', 'Moto G35', 'Realme C75', 'Infinix Hot 50', 'Oukitel C1'].sort((a, b) => rank(a) - rank(b));
  assert.deepEqual(ordem, ['Galaxy A17', 'Redmi 15C', 'Poco C85', 'iPhone 15', 'Moto G35', 'Realme C75', 'Infinix Hot 50', 'Oukitel C1']);
  // com a ordem do MdV guardada na memória do fluxo, ela manda; e a leitura em segundo plano guarda a nova
  const sd = {}; await run(() => sd, { httpRequest: async () => ({ marcas: ['Motorola', 'Samsung'] }) }, norm); await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(sd.brandOrderV1.marcas, ['Motorola', 'Samsung']);
  const r2 = await run(() => sd, { httpRequest: async () => { throw new Error('não deve ler de novo'); } }, norm);
  const rk = (name) => { const g = r2.quoteBrandGroupBaseV1(doCadastro(name)); return r2.brandOrderRankV1(g.label, g.rank); };
  assert.ok(rk('Moto G35') < rk('Galaxy A17') && rk('Galaxy A17') < rk('Redmi 15C'));
});
