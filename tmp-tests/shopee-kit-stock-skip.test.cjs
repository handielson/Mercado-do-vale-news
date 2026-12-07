// shopee-kit-stock-skip-v1 (07/12/2026): anúncio "Kit" da Shopee (tag.kit = true) não aceita update_stock
// ("model_id=... is not mpsku", code 350700014): o estoque do kit a Shopee calcula sozinha pelo avulso.
// Caso real: CBHDMI15MK2/MK5 (lojas MV e Gláucia) e RCVP2K2/K5/K10 (MV) — 39 avisos parados na fila do Bling.
// Regras: kit = pula sem falha e diz "pulado: kit (estoque vem do avulso <SKU>)"; produto normal igual;
// sem a informação de kit = comportamento atual (manda o update_stock).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createShopeeKitStockSkip } = require('../services/shopeeKitStockSkip.cjs');
const { patch, MARK } = require('../scripts/deploy-shopee-kit-stock.cjs');
const { createBlingStockWebhookQueue } = require('../services/blingStockWebhookQueue.cjs');

const KIT_ITEM = 22699315389;
const NORMAL_ITEM = 23697504618;
const SEM_TAG_ITEM = 11111111111;
const ERRO_ITEM = 22222222222;
const shopeeBase = {
  [KIT_ITEM]: { item_id: KIT_ITEM, item_sku: 'CBHDMI15MK', tag: { kit: true } },
  [NORMAL_ITEM]: { item_id: NORMAL_ITEM, item_sku: 'CBHDMI15M', tag: { kit: false } },
  58203135715: { item_id: 58203135715, item_sku: 'CBHDMI15M', tag: { kit: false } },
  [SEM_TAG_ITEM]: { item_id: SEM_TAG_ITEM, item_sku: 'X' },
};
const kitInfo = { model_list: [
  { model_id: 169724057365, component_list: [{ component_item_id: 58203135715, quantity: 2, main_component: true, component_item_or_model_sku: '' }] },
  { model_id: 169724057366, component_list: [{ component_item_id: 58203135715, quantity: 5, main_component: true, component_item_or_model_sku: '' }] },
] };

function fakeShopee() {
  const calls = [];
  return {
    calls,
    getItemBaseInfo: async (_creds, ids) => {
      calls.push(['base', ids.join(',')]);
      if (ids.includes(ERRO_ITEM)) return { ok: false, status: 500, data: { error: 'error_server' } };
      return { ok: true, status: 200, data: { response: { item_list: ids.map((id) => shopeeBase[id]).filter(Boolean) } } };
    },
    getKitItemInfo: async (_creds, id) => {
      calls.push(['kit', String(id)]);
      return { ok: true, status: 200, data: { response: { product_info: kitInfo } } };
    },
  };
}

test('kit: identifica pelo tag.kit e acha o SKU do avulso', async () => {
  const s = fakeShopee();
  const k = createShopeeKitStockSkip({ ...s, logger: { warn() {} } });
  const r = await k.check({ connectionId: 'gl', itemId: KIT_ITEM, creds: {} });
  assert.equal(r.kit, true);
  assert.deepEqual(r.componentSkus, ['CBHDMI15M']);
  assert.equal(r.note, 'pulado: kit (estoque vem do avulso CBHDMI15M)');
});

test('cache de 6 h por loja e item; depois do prazo consulta de novo', async () => {
  const s = fakeShopee();
  let agora = 0;
  const k = createShopeeKitStockSkip({ ...s, now: () => agora, logger: { warn() {} } });
  await k.check({ connectionId: 'gl', itemId: KIT_ITEM, creds: {} });
  const n = s.calls.length;
  agora = 6 * 60 * 60 * 1000 - 1;
  await k.check({ connectionId: 'gl', itemId: KIT_ITEM, creds: {} });
  assert.equal(s.calls.length, n, 'dentro de 6 h usa o cache');
  await k.check({ connectionId: 'primary', itemId: KIT_ITEM, creds: {} });
  assert.ok(s.calls.length > n, 'outra loja é outra chave');
  const m = s.calls.length;
  agora = 6 * 60 * 60 * 1000 + 1;
  await k.check({ connectionId: 'gl', itemId: KIT_ITEM, creds: {} });
  assert.ok(s.calls.length > m, 'depois de 6 h consulta de novo');
});

test('normal = kit false; sem tag ou erro = null (sem informação, não guarda no cache)', async () => {
  const s = fakeShopee();
  const k = createShopeeKitStockSkip({ ...s, logger: { warn() {} } });
  assert.deepEqual(await k.check({ connectionId: 'p', itemId: NORMAL_ITEM, creds: {} }), { kit: false });
  assert.equal(await k.check({ connectionId: 'p', itemId: SEM_TAG_ITEM, creds: {} }), null);
  assert.equal(await k.check({ connectionId: 'p', itemId: ERRO_ITEM, creds: {} }), null);
  const n = s.calls.length;
  await k.check({ connectionId: 'p', itemId: ERRO_ITEM, creds: {} });
  assert.equal(s.calls.length, n + 1, 'erro não fica no cache');
  const quebra = createShopeeKitStockSkip({ getItemBaseInfo: async () => { throw Error('rede'); }, getKitItemInfo: async () => ({}), logger: { warn() {} } });
  assert.equal(await quebra.check({ connectionId: 'p', itemId: 1, creds: {} }), null);
});

test('kit sem SKU do avulso continua pulado, com texto genérico', async () => {
  const k = createShopeeKitStockSkip({
    getItemBaseInfo: async (_c, ids) => ({ ok: true, data: { response: { item_list: ids.map((id) => ({ item_id: id, tag: { kit: true } })) } } }),
    getKitItemInfo: async () => ({ ok: false, data: { error: 'x' } }), logger: { warn() {} } });
  const r = await k.check({ connectionId: 'p', itemId: 5, creds: {} });
  assert.equal(r.kit, true);
  assert.equal(r.note, 'pulado: kit (estoque vem do avulso)');
});

// ---- a função de produção, já com o patch, rodando com Shopee e banco falsos ----
const repo = path.join(__dirname, '..');
// MDV_VPS_SNAPSHOT = cópia do server.js de produção (diferente do git): roda as mesmas provas nele.
const arquivos = ['vps_server.cjs', 'vps_server.js', ...(process.env.MDV_VPS_SNAPSHOT ? [process.env.MDV_VPS_SNAPSHOT] : [])];
for (const file of arquivos) {
  const source = patch(fs.readFileSync(path.isAbsolute(file) ? file : path.join(repo, file), 'utf8'));
  const fnSrc = source.match(/async function syncShopeeStockFromBlingTargetsVps\([\s\S]*?\n}\n/)[0];
  const groupSrc = source.match(/function groupShopeeStockTargetsByItemVps\([\s\S]*?\n}\n/)[0];
  const safeSrc = source.match(/function safeShopeeStockFromBlingTargetVps\([\s\S]*?\n}\n/)[0];

  function run(links, { kitCheck } = {}) {
    const s = fakeShopee();
    const posts = [];
    const ctx = {
      console: { info() {}, warn() {}, error() {}, log() {} },
      loadShopeeStockLinksForBlingTargetsVps: async () => links,
      getShopeeCatalogCredentialsVps: async () => ({}),
      markShopeeStockLinksSyncedFromBlingVps: async () => {},
      shopeeCatalogPostVps: async (p, _c, body) => {
        posts.push(body);
        if (body.item_id === KIT_ITEM || body.item_id === SEM_TAG_ITEM) return { ok: true, status: 200, data: { error: 'product.error_busi', message: 'is not mpsku' } };
        return { ok: true, status: 200, data: { response: { failure_list: [] } } };
      },
      shopeeKitStockSkipVps: kitCheck || createShopeeKitStockSkip({ ...s, logger: { warn() {} } }),
    };
    const fn = vm.runInNewContext(`${safeSrc}\n${groupSrc}\n${fnSrc}\nsyncShopeeStockFromBlingTargetsVps`, ctx);
    return { fn, posts };
  }
  const alvo = [{ id: 'p1', stock_quantity: 96, sku: 'CBHDMI15MK2' }];

  test(`${file}: kit é pulado sem falha e sem update_stock`, async () => {
    const { fn, posts } = run([{ product_id: 'p1', connection_id: 'gl', shopee_item_id: KIT_ITEM, shopee_model_id: 169724057365 }]);
    const r = await fn(alvo);
    assert.equal(r.ok, true);
    assert.equal(r.errors.length, 0);
    assert.equal(posts.length, 0);
    assert.equal(r.skipped_kits.length, 1);
    assert.equal(r.skipped_kits[0].note, 'pulado: kit (estoque vem do avulso CBHDMI15M)');
  });

  test(`${file}: produto normal continua igual`, async () => {
    const { fn, posts } = run([{ product_id: 'p1', connection_id: 'primary', shopee_item_id: NORMAL_ITEM, shopee_model_id: 0 }]);
    const r = await fn(alvo);
    assert.equal(r.ok, true);
    assert.equal(r.updated, 1);
    assert.equal(JSON.stringify(posts), JSON.stringify([{ item_id: NORMAL_ITEM, stock_list: [{ model_id: 0, seller_stock: [{ stock: 96 }] }] }]));
    assert.equal((r.skipped_kits || []).length, 0);
  });

  test(`${file}: sem informação de kit mantém o comportamento atual (manda e falha)`, async () => {
    const { fn, posts } = run([{ product_id: 'p1', connection_id: 'primary', shopee_item_id: SEM_TAG_ITEM, shopee_model_id: 9 }]);
    const r = await fn(alvo);
    assert.equal(posts.length, 1);
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 1);
  });

  test(`${file}: verificador de kit quebrado não derruba o envio`, async () => {
    const { fn, posts } = run([{ product_id: 'p1', connection_id: 'primary', shopee_item_id: NORMAL_ITEM, shopee_model_id: 0 }],
      { kitCheck: { check: async () => { throw Error('boom'); } } });
    const r = await fn(alvo);
    assert.equal(posts.length, 1);
    assert.equal(r.ok, true);
  });

  test(`${file}: patch idempotente e o aviso do Bling leva o "pulado: kit"`, () => {
    assert.equal(patch(source), source);
    assert.match(source, new RegExp(MARK));
    assert.match(source, /const shopeeKitStockSkipVps = require\('\.\/services\/shopeeKitStockSkip\.cjs'\)/);
    assert.match(source, /note: \(marketplaceStockSync\.shopee\?\.skipped_kits \|\| \[\]\)\.length \? `Shopee: /);
  });
}

test('patch recusa âncora que sumiu', () => {
  assert.throws(() => patch('nada aqui'), /âncora/);
});

test('fila do Bling: sucesso com observação grava o "pulado: kit" e fica done', async () => {
  const row = { id: 'a', attempts: 0, status: 'pending', payload: '{"data":{"produto":{"id":16556836156}}}', request_context: '{}' };
  const conn = {
    async query(sql, args = []) {
      if (/GET_LOCK/.test(sql)) return [[{ acquired: 1 }]];
      if (/RELEASE_LOCK/.test(sql)) return [[]];
      if (/WHERE status='processing'/.test(sql)) return [[]];
      if (/WHERE status='pending' AND next_attempt_at/.test(sql)) return [row.status === 'pending' ? [row] : []];
      if (/SET status='processing'/.test(sql)) { row.status = 'processing'; row.attempts += 1; return [[]]; }
      if (/SET status='done'/.test(sql)) { row.status = 'done'; row.last_error = args[0]; return [[]]; }
      throw Error('sql inesperado ' + sql);
    },
    release() {},
  };
  const pool = { async getConnection() { return conn; }, async query(sql, a) { if (/CREATE TABLE/.test(sql)) return [[]]; return conn.query(sql, a); } };
  const q = createBlingStockWebhookQueue({ pool, logger: { warn() {}, error() {} },
    processEvent: async () => ({ ok: true, note: 'Shopee: loja 9e06ff3a 22699315389 pulado: kit (estoque vem do avulso CBHDMI15M)' }) });
  await q.tick();
  assert.equal(row.status, 'done');
  assert.equal(row.last_error, 'Shopee: loja 9e06ff3a 22699315389 pulado: kit (estoque vem do avulso CBHDMI15M)');
  row.status = 'pending';
  const q2 = createBlingStockWebhookQueue({ pool, logger: { warn() {}, error() {} }, processEvent: async () => ({ ok: true }) });
  await q2.tick();
  assert.equal(row.last_error, null, 'sem observação continua NULL');
});
