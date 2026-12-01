// zj-comprovantes-v1
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const { linhasDe, rodada, DIVISOR } = require('../scripts/zj-comprovantes.cjs');
const cfgMod = require('../scripts/impressao-config.cjs');

const texto = (L) => L.map((l) => [l.esq, l.dir].filter(Boolean).join(' | ')).join('\n');

test('via de venda PDV: itens, desconto, troco, total e divisor no fim', () => {
  const t = texto(linhasDe({ tipo: 'pdv', ref: 'pdv:abc', id: 'abcdef12-3', at: '2026-12-01T14:10:00Z', caixa: 7, cliente: 'Ana', vendedor: 'Beto',
    itens: [{ nome: 'Capa', qtd: 2, unitario: 5000, desconto: 500, total: 9000, imei: '3550' }], subtotal: 10000, desconto: 1000, total: 9000,
    pagamentos: [{ forma: 'money', valor: 9000, recebido: 10000, troco: 1000 }] }));
  assert.match(t, /VENDA PDV · CAIXA 7/);
  assert.match(t, /01\/12\/2026, 11:10/); // horário de Recife
  assert.match(t, /2x Capa/); assert.match(t, /IMEI 3550/);
  assert.match(t, /desconto \| -R\$ 10,00/);
  assert.match(t, /TOTAL \| R\$ 90,00/); assert.match(t, /Dinheiro \| R\$ 100,00/); assert.match(t, /Troco \| R\$ 10,00/);
  assert.ok(t.trim().endsWith(DIVISOR));
});

test('via de marketplace e de fechamento de caixa', () => {
  const m = texto(linhasDe({ tipo: 'marketplace', canal: 'shopee', conexao: 'g1', pedido: 'S1', criadoEm: '2026-12-01T13:00:00Z', cliente: 'Duda', cidade: 'Recife/PE',
    itens: [{ nome: 'Fone', variacao: 'Preto', qtd: 1, total: 3990, sku: 'F1' }], total: 3990 }));
  assert.match(m, /VENDA SHOPEE G/); assert.match(m, /Pedido: S1/); assert.match(m, /Fone \(Preto\)/);
  const c = texto(linhasDe({ tipo: 'caixa', evento: 'fechamento', caixa: 7, at: '2026-12-01T21:00:00Z', operador: 'Beto', fundo: 10000, esperado: 20990, contado: 20900, diferenca: -90,
    justificativa: 'troco', resumo: { vendas: 3, totalVendas: 15000, porForma: { money: 10990, pix: 4010 }, movimentos: [{ tipo: 'sangria', direcao: 'out', valor: 5000 }] } }));
  assert.match(c, /FECHAMENTO DE CAIXA\nCaixa nº 7 · /); assert.match(c, /Vendas \(3\) \| R\$ 150,00/); assert.match(c, /Pix \| R\$ 40,10/);
  assert.match(c, /Sangria \| -R\$ 50,00/); assert.match(c, /Diferença \| -R\$ 0,90/); assert.match(c, /Justificativa: troco/);
  assert.match(texto(linhasDe({ tipo: 'caixa', evento: 'abertura', caixa: 8, fundo: 15000 })), /ABERTURA DE CAIXA\nCaixa nº 8[\s\S]*Fundo de troco \| R\$ 150,00/);
});

const pastas = [];
test.after(() => { for (const d of pastas) fs.rmSync(d, { recursive: true, force: true }); }); // não deixa lixo em /tmp
function ambiente(rotas = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zj-'));
  pastas.push(dir);
  const cfgFile = path.join(dir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ impressoras: { 'ZJ-9200': { fila: 'ZJ9200', driver: 'tspl', papelAtivo: 'bobina-58' } }, rotas }));
  const env = { MDV_IMPRESSORAS_CONFIG: cfgFile };
  return { dir, estadoArq: path.join(dir, 'estado.json'), config: () => cfgMod.carregar(env), copiasLigadas: cfgMod.copiasLigadas };
}
const quieto = { log() {}, warn() {} };

test('primeira vez não imprime histórico; depois imprime cada evento uma vez só, só dos itens ligados', async () => {
  const a = ambiente({ 'venda-site': { ligado: false } });
  let t = Date.parse('2026-12-01T14:00:00Z');
  const impressos = []; const pedidos = [];
  const eventos = [{ tipo: 'pdv', ref: 'pdv:1', at: '2026-12-01T14:01:00Z' }, { tipo: 'site', ref: 'site:1', at: '2026-12-01T14:01:30Z' }, { tipo: 'caixa', ref: 'caixa:1', at: '2026-12-01T14:02:00Z' }];
  const buscar = async (since, feeds) => { pedidos.push({ since, feeds }); return { agora: new Date(t).toISOString(), eventos: eventos.filter((e) => feeds.includes(e.tipo)) }; };
  const imprimir = async (e) => { impressos.push(e.ref); };
  const base = { estadoArq: a.estadoArq, buscar, imprimir, config: a.config, copiasLigadas: a.copiasLigadas, agora: () => t, log: quieto };
  assert.equal((await rodada(base)).primeira, true);
  assert.equal(pedidos.length, 0);
  t += 180e3;
  await rodada(base);
  assert.deepEqual(impressos, ['pdv:1', 'caixa:1']);
  assert.deepEqual(pedidos[0].feeds.sort(), ['caixa', 'marketplace', 'pdv']);
  assert.equal(pedidos[0].since, '2026-12-01T13:50:00.000Z'); // 10 min de sobreposição
  t += 30e3;
  await rodada(base);
  assert.deepEqual(impressos, ['pdv:1', 'caixa:1']); // não repete
});

test('falhou a impressão: não marca e o cursor não passa dela (tenta de novo)', async () => {
  const a = ambiente();
  let t = Date.parse('2026-12-01T14:00:00Z');
  let quebrada = true; const impressos = [];
  const buscar = async () => ({ agora: new Date(t).toISOString(), eventos: [{ tipo: 'pdv', ref: 'pdv:9', at: '2026-12-01T13:30:00Z' }] });
  const imprimir = async (e) => { if (quebrada) throw new Error('fila sumiu'); impressos.push(e.ref); };
  const base = { estadoArq: a.estadoArq, buscar, imprimir, config: a.config, copiasLigadas: a.copiasLigadas, agora: () => t, log: quieto };
  await rodada(base); // primeira vez
  t += 3600e3;
  const r = await rodada(base);
  assert.equal(r.falhou, true);
  const est = JSON.parse(fs.readFileSync(a.estadoArq, 'utf8'));
  assert.ok(Date.parse(est.cursor) < Date.parse('2026-12-01T13:30:00Z'));
  quebrada = false;
  await rodada(base);
  assert.deepEqual(impressos, ['pdv:9']);
});

test('venda de marketplace antiga que muda de status depois que o serviço começou não sai', async () => {
  const a = ambiente();
  let t = Date.parse('2026-12-01T14:00:00Z');
  const impressos = [];
  const buscar = async () => ({ agora: new Date(t).toISOString(), eventos: [
    { tipo: 'marketplace', ref: 'marketplace:shopee:p:VELHA', at: '2026-12-01T14:01:00Z', criadoEm: '2026-11-30T10:00:00Z' },
    { tipo: 'marketplace', ref: 'marketplace:shopee:p:NOVA', at: '2026-12-01T14:01:00Z', criadoEm: '2026-12-01T14:00:30Z' }] });
  const base = { estadoArq: a.estadoArq, buscar, imprimir: async (e) => impressos.push(e.ref), config: a.config, copiasLigadas: a.copiasLigadas, agora: () => t, log: quieto };
  await rodada(base); t += 120e3; await rodada(base);
  assert.deepEqual(impressos, ['marketplace:shopee:p:NOVA']);
});

test('zj-local-v1: quadro LOCAL com peças por local e estoque total (última peça)', () => {
  const L = linhasDe({ tipo: 'marketplace', canal: 'mercado_livre', pedido: 'M1', total: 100, itens: [
    { nome: 'Cabo', qtd: 1, total: 100, sku: 'LE-6628', local: 'A1 (3 un.) | B2 (1 un.)', estoqueTotal: 4 },
    { nome: 'Capa', qtd: 1, total: 100, sku: 'X', local: '', estoqueTotal: 0 }] });
  const q = L.filter((l) => l.tipo === 'quadro');
  assert.deepEqual(q.map((l) => [l.esq, l.dir]), [['LOCAL: A1 (3 un.) | B2 (1 un.)', 'Estoque total: 4 un.'], ['LOCAL: Não cadastrado', 'Estoque total: 0 un. · ÚLTIMA PEÇA']]);
  assert.equal(linhasDe({ tipo: 'pdv', itens: [{ nome: 'x', qtd: 1, total: 1 }] }).filter((l) => l.tipo === 'quadro').length, 0);
});

test('zj-local-v1: consulta os locais como a Comprovante (resposta com items direto) e avisa quando falha', async () => {
  const { locaisDoEstoque } = require('../scripts/zj-comprovantes.cjs');
  const pedidos = [];
  const fetchImpl = async (url, op) => { pedidos.push({ url, op }); return { ok: true, json: async () => ({ success: true, items: [{ sku: 'LE-6628',
    location_details: [{ label: 'Deposito / Caixa 33', quantity: 2 }, { label: 'Loja', quantity: 0 }], stock_total: 2 }] }) }; };
  const ev = await locaisDoEstoque({ tipo: 'marketplace', itens: [{ sku: 'le-6628' }, { sku: 'SEM' }] }, { vpsUrl: 'https://api', chave: 'k', fetchImpl });
  assert.equal(pedidos[0].url, 'https://api/api/shopee-actions');
  assert.equal(pedidos[0].op.headers['x-sync-key'], 'k');
  assert.deepEqual(JSON.parse(pedidos[0].op.body), { action: 'get_stock_locations', payload: { skus: ['le-6628', 'SEM'], connection_id: 'primary' } });
  assert.equal(ev.itens[0].local, 'Deposito / Caixa 33 (2 un.)'); assert.equal(ev.itens[0].estoqueTotal, 2);
  assert.equal(ev.itens[1].local, '');
  const quieto2 = { warn() {} };
  const falha = await locaisDoEstoque({ tipo: 'site', itens: [{ sku: 'A' }] }, { vpsUrl: 'https://api', chave: 'k', fetchImpl: async () => { throw new Error('rede'); }, log: quieto2 });
  assert.equal(falha.itens[0].local, 'indisponível agora');
  const pdv = { tipo: 'pdv', itens: [{ sku: 'A' }] };
  assert.equal(await locaisDoEstoque(pdv, { vpsUrl: 'x', chave: 'k', fetchImpl }), pdv);
});
