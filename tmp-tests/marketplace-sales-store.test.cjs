'use strict';
// Integracao opcional: MDV_MYSQL_TEST_URL=mysql://... roda contra um banco descartavel.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createMarketplaceSalesStore, toMysqlDate, fromMysqlDate } = require('../services/marketplaceSalesStore.cjs');

test('datas MySQL sao UTC e reversiveis', () => {
  const stamp = toMysqlDate('2026-11-03T12:34:56.789Z');
  assert.equal(stamp, '2026-11-03 12:34:56.789');
  assert.equal(fromMysqlDate(stamp).toISOString(), '2026-11-03T12:34:56.789Z');
  assert.equal(toMysqlDate('lixo'), null);
});

function fakePool() {
  const state = new Map();
  const queries = [];
  return {
    queries,
    state,
    async query(sql, params = []) {
      queries.push(sql.replace(/\s+/g, ' ').trim().slice(0, 60));
      if (/^SELECT \* FROM marketplace_sales_sync_state/.test(sql)) return [[state.get(params[0])].filter(Boolean)];
      if (/INSERT INTO marketplace_sales_sync_state \(source_key, last_success_at/.test(sql)) {
        const [key, success, deep, full] = params;
        const prev = state.get(key) || {};
        state.set(key, { ...prev, last_success_at: success, last_deep_at: deep || prev.last_deep_at, last_full_at: full || prev.last_full_at, last_error: null });
      } else if (/INSERT INTO marketplace_sales_sync_state \(source_key, last_error/.test(sql)) {
        state.set(params[0], { ...(state.get(params[0]) || {}), last_error: params[1] });
      }
      if (/INSERT INTO marketplace_sales_cache/.test(sql)) return [{ affectedRows: params[0].length }];
      return [[]];
    },
  };
}

test('primeira sincronizacao e completa, depois profunda periodica, depois so recente', async () => {
  let clock = Date.parse('2026-11-03T12:00:00Z');
  const calls = [];
  const pool = fakePool();
  const source = { channel: 'shopee', connectionId: 'primary', label: 'Shopee MV', load: async (args) => { calls.push(args); return [{ external_id: 'A', occurred_at: '2026-11-03T10:00:00Z', status: 'READY' }]; } };
  const store = createMarketplaceSalesStore({ pool, listSources: async () => [source], now: () => clock, logger: { warn() {} } });
  assert.equal((await store.syncSource(source)).mode, 'full');
  assert.equal(calls[0].limit, 3000, 'historico de 1 ano precisa caber (Shopee MV passa de 500 pedidos)');
  assert.equal(calls[0].startDate, new Date(clock - 366 * 86400000).toISOString());
  clock += 2 * 60 * 1000;
  assert.equal((await store.syncSource(source)).mode, 'recent');
  assert.equal(calls[1].limit, 150);
  assert.equal(calls[1].startDate, new Date(clock - 3 * 86400000).toISOString());
  clock += 6 * 60 * 60 * 1000;
  assert.equal((await store.syncSource(source)).mode, 'deep');
  assert.equal(calls[2].startDate, new Date(clock - 60 * 86400000).toISOString());
});

test('falha de um canal fica registrada e nao derruba os outros', async () => {
  const pool = fakePool();
  const ok = { channel: 'tiktok', connectionId: '', label: 'TikTok Shop', load: async () => [] };
  const bad = { channel: 'mercado_livre', connectionId: '', label: 'Mercado Livre', load: async () => { throw new Error('Conecte a conta'); } };
  const store = createMarketplaceSalesStore({ pool, listSources: async () => [ok, bad], logger: { warn() {} } });
  const results = await store.syncAll();
  assert.deepEqual(results.map((r) => r.ok), [true, false]);
  assert.equal(pool.state.get('mercado_livre:').last_error, 'Conecte a conta');
});

test('chamadas simultaneas do mesmo canal reaproveitam a mesma sincronizacao', async () => {
  const pool = fakePool();
  let loads = 0;
  const source = { channel: 'tiktok', connectionId: '', label: 'TikTok', load: async () => { loads += 1; await new Promise((r) => setTimeout(r, 20)); return []; } };
  const store = createMarketplaceSalesStore({ pool, listSources: async () => [source], logger: { warn() {} } });
  await Promise.all([store.syncSource(source), store.syncSource(source), store.syncAll()]);
  assert.equal(loads, 1);
});

test('servidor expoe leitura do cache e sincroniza so em segundo plano', () => {
  for (const file of ['vps_server.js', 'vps_server.cjs']) {
    const server = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.match(server, /marketplace-sales-store-v1/);
    assert.match(server, /fastify\.get\('\/admin\/marketplace-sales'/);
    assert.match(server, /syncInBackgroundIfStale\(\);\s*const result = await marketplaceSalesStoreVps\.listSales/);
    assert.match(server, /fastify\.post\('\/admin\/marketplace-sales\/sync'/);
  }
  for (const file of ['vps_server.js', 'vps_server.cjs']) {
    const server = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.equal((server.match(/Math\.min\(5000, Number\(limit\) \|\| 50\)/g) || []).length, 2, 'loaders Shopee/TikTok aceitam o limite da sincronizacao');
    assert.match(server, /const limit = Math\.max\(1, Math\.min\(500, Number\(request\.query\?\.limit\) \|\| 50\)\);\s*const connectionId/, 'rota /admin/mobile-sales continua limitada a 500');
  }
  const ml = fs.readFileSync(path.join(__dirname, '..', 'services', 'mercadoLivreServer.cjs'), 'utf8');
  assert.match(ml, /loadMercadoLivreSales\(pool, Math\.min\(500, Number\(request\.query\?\.limit\) \|\| 500\)/, 'rota /mercado-livre/orders continua limitada a 500');
  const page = fs.readFileSync(path.join(__dirname, '..', 'pages', 'admin', 'sales', 'SalesPage.tsx'), 'utf8');
  assert.match(page, /sort\(\(a, b\) => saleInstant\(b\.occurredAt\) - saleInstant\(a\.occurredAt\)\)/, 'lista ordenada pelo instante real, nao pelo texto da data');
  assert.doesNotMatch(page, /occurredAt\)\.localeCompare/, 'datas de canais diferentes nao podem ser comparadas como texto');
  const deploy = fs.readFileSync(path.join(__dirname, '..', 'deploy-vps-server-only.cjs'), 'utf8');
  assert.match(deploy, /services\/marketplaceSalesStore\.cjs/, 'deploy precisa enviar o servico do cache');
});

test('SQL real (opcional)', { skip: !process.env.MDV_MYSQL_TEST_URL }, async () => {
  const mysql = require('mysql2/promise');
  const pool = mysql.createPool(process.env.MDV_MYSQL_TEST_URL);
  try {
    let clock = Date.parse('2026-11-03T12:00:00Z');
    let payload = [{ external_id: 'X1', occurred_at: '2026-11-02T10:00:00Z', status: 'READY', total_cents: 100 }, { external_id: 'X2', occurred_at: '2026-10-01T10:00:00Z', status: 'COMPLETED' }];
    const source = { channel: 'shopee', connectionId: 'primary', label: 'Shopee MV', load: async () => payload };
    const store = createMarketplaceSalesStore({ pool, listSources: async () => [source], now: () => clock, logger: { warn() {} } });
    await store.syncSource(source);
    let listed = await store.listSales({});
    assert.equal(listed.sales.length, 2);
    assert.equal(listed.sales[0].external_id, 'X1');
    assert.equal(listed.sales[0].source_channel, 'shopee');
    assert.equal(listed.sources[0].initial_sync_done, true);
    const since = listed.server_time;
    clock += 60_000;
    payload = [{ ...payload[0], status: 'CANCELLED' }, payload[1]];
    await store.syncSource(source);
    listed = await store.listSales({ changedSince: since });
    assert.deepEqual(listed.sales.map((s) => [s.external_id, s.status]), [['X1', 'CANCELLED']], 'delta traz so o que mudou');
    listed = await store.listSales({ startDate: '2026-10-15T00:00:00Z' });
    assert.deepEqual(listed.sales.map((s) => s.external_id), ['X1']);
  } finally {
    await pool.end();
  }
});

test('Bancada usa o código registrado inclusive em colisão, isolando lojas', async () => {
  const pool = fakePool();
  const query = pool.query.bind(pool);
  let requests = 0;
  pool.query = async (sql, params) => {
    if (sql.includes('SELECT channel, connection_id, sale_json')) return [[
      {channel:'shopee', connection_id:'primary', sale_json:'{"external_id":"110000"}'},
      {channel:'shopee', connection_id:'secondary', sale_json:'{"external_id":"110000"}'},
      {channel:'mercado_livre', sale_json:'{"external_id":"001"}'}
    ]];
    if (sql.includes('FROM marketplace_group_codigo')) {
      requests++;
      assert.deepEqual(params, ['shopee:110000','mercado-livre:001']);
      return [[{ref:'shopee:110000',codigo:'SM 10000'}, {ref:'mercado-livre:001',codigo:'ML 00999'}]];
    }
    return query(sql, params);
  };
  const store = createMarketplaceSalesStore({pool,listSources:async()=>[]});
  await store.listSales();
  assert.equal(requests,0);
  const result = await store.listSales({packingCodes:true});
  assert.deepEqual(result.sales.map(s=>s.packing_code),['SM 10000',undefined,'ML 00999']);
});

test('Bancada separa impressão de envio, erros, pacotes parciais e falta de confirmação', async () => {
  const pool=fakePool(), query=pool.query.bind(pool);
  pool.query=async (sql,params)=>{
    if(sql.includes('SELECT channel, connection_id, sale_json')) return [[
      ...['A','B','C'].map(external_id=>({channel:'shopee',connection_id:'primary',sale_json:JSON.stringify({external_id,status:'PROCESSED'})})),
      ...['1','2','3','4'].map(external_id=>({channel:'tiktok',sale_json:JSON.stringify({external_id,status:'AWAITING_COLLECTION'})})),
      {channel:'mercado_livre',sale_json:JSON.stringify({external_id:'5',status:'paid',details:{shipment_id:'55'}})}
    ]];
    if(sql.includes('FROM marketplace_group_sent')) return [[{ref:'print:shopee:primary:A:printed',ok:1,printed_epoch:1700000000},{ref:'print:shopee:primary:B:err:x',ok:0}]];
    if(sql.includes('FROM tiktok_shop_print_jobs')) return [[
      {ref:'1',label_printed_at:'2026-12-20',printed_epoch:1700000002},{ref:'1',label_printed_at:'2026-12-20',printed_epoch:1700000001}, {ref:'2',last_error:'paper'},
      {ref:'3',label_printed_at:'2026-12-20'},{ref:'3',status:'ready'}]];
    if(sql.includes('FROM mercado_livre_print_jobs')) return [[{ref:'55',label_printed_at:'2026-12-20',last_error:'summary'}]];
    return query(sql,params);
  };
  const store=createMarketplaceSalesStore({pool,listSources:async()=>[]});
  assert.ok((await store.listSales()).sales.every(s=>!s.label_state));
  const {sales}=await store.listSales({packingLive:true});
  assert.deepEqual(sales.map(s=>s.label_state),['printed','error','unknown','printed','error','partial','pending','printed']);
  assert.equal(Date.parse(sales[0].label_printed_at),1700000000000);
  assert.equal(Date.parse(sales[3].label_printed_at),1700000002000);
  assert.equal(sales[5].label_printed_at,undefined);
  assert.equal(sales[4].label_reason,'Verificar papel');
});

test('bancada-nota-pendente-v1: pedido sem nota vai identificado; impresso ou enviado não', async () => {
  const pool = fakePool(), query = pool.query.bind(pool);
  const shopee = (external_id, status, extra) => ({ channel: 'shopee', connection_id: 'primary', sale_json: JSON.stringify({ external_id, status, ...extra }) });
  pool.query = async (sql, params) => {
    if (sql.includes('SELECT channel, connection_id, sale_json')) return [[
      shopee('A', 'READY_TO_SHIP', { invoice_pending: true }),
      shopee('B', 'READY_TO_SHIP'),
      shopee('C', 'INVOICE_PENDING', { invoice_pending: true }),
      shopee('D', 'READY_TO_SHIP', { invoice_pending: true }),
      shopee('E', 'CANCELLED', { invoice_pending: true }),
      { channel: 'mercado_livre', sale_json: JSON.stringify({ external_id: '5', status: 'paid', details: { shipment_id: '55' } }) },
      { channel: 'tiktok', sale_json: JSON.stringify({ external_id: '7', status: 'AWAITING_SHIPMENT' }) },
      { channel: 'tiktok', sale_json: JSON.stringify({ external_id: '8', status: 'AWAITING_COLLECTION' }) },
    ]];
    if (sql.includes('FROM marketplace_group_sent')) return [[{ ref: 'print:shopee:primary:A:err:x', ok: 0 }, { ref: 'print:shopee:primary:D:printed', ok: 1, printed_epoch: 1700000000 }]];
    if (sql.includes('FROM mercado_livre_print_jobs')) return [[{ ref: '55', status: 'awaiting_dce' }]];
    if (sql.includes('FROM tiktok_shop_fulfillment_jobs')) { assert.deepEqual(params, [['7']]); return [[{ order_id: '7' }]]; }
    return query(sql, params);
  };
  const { sales } = await createMarketplaceSalesStore({ pool, listSources: async () => [] }).listSales({ packingLive: true });
  assert.deepEqual(sales.filter((s) => s.invoice_pending).map((s) => s.external_id), ['A', 'C', '5', '7']);
  for (const s of sales.filter((x) => x.invoice_pending)) assert.equal(s.label_reason, 'Pendente de nota fiscal');
});

test('bancada-nota-pendente-v1: o servidor lê a nota da Shopee e só marca loja que emite NF-e', async () => {
  for (const file of ['vps_server.js', 'vps_server.cjs']) {
    const server = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const body = server.slice(server.indexOf('async function loadMobileShopeeSalesVps'), server.indexOf('function normalizeMobileTikTokOrderVps'));
    const load = (seller, connection, orders) => new Function('getShopeeCatalogCredentialsVps', 'shopeeCatalogGetVps', 'encodeShopeeCatalogParamsVps', 'normalizeMobileShopeeOrderVps', 'pool',
      `${body}; return loadMobileShopeeSalesVps(1, 'X', '${connection}');`)(
      async () => ({}), async (_p, _c, params) => { assert.match(params.response_optional_fields, /invoice_data/); return { data: { response: { order_list: orders } } }; },
      (p) => p, (o) => ({ external_id: o.order_sn, occurred_at: '2026-12-26T00:00:00Z' }), { query: async () => [[{ seller_type: seller }]] });
    const pend = { order_sn: 'X', order_status: 'READY_TO_SHIP', invoice_data: { status: 'pending', access_key: '' } };
    await Promise.all([
      load('', 'primary', [pend]).then((r) => assert.equal(r[0].invoice_pending, true)),
      load('individual', 'g', [pend]).then((r) => assert.equal(r[0].invoice_pending, undefined)),
      load('business', 'g', [pend]).then((r) => assert.equal(r[0].invoice_pending, true)),
      load('', 'primary', [{ ...pend, invoice_data: { status: 'valid', access_key: '1' } }]).then((r) => assert.equal(r[0].invoice_pending, undefined)),
    ]);
  }
});
