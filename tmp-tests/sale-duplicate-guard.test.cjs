// sale-duplicate-guard-v1: venda duplicada bloqueada na API (mesma chave, mesmo aparelho) e aviso de venda parecida.
// Casos reais: 15/06 (4 vendas com o mesmo celular), 19/08 e 25/08 (clique duplo), 18/07 (venda refeita = só aviso).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const guard = require('../services/saleDuplicateGuard.cjs');

function fakeDb({ sales = [], items = [], units = [], returned = [] } = {}) {
  const log = [];
  return {
    log,
    async query(sql, params = []) {
      log.push(sql.replace(/\s+/g, ' ').trim());
      if (/FROM sale_items si JOIN sales s/.test(sql)) {
        const [saleId, ...rest] = params;
        const ids = /serialized_unit_id IN/.test(sql) ? rest.shift() : [];
        const imeis = /si\.imei IN/.test(sql) ? rest.shift() : [];
        return [items.filter((item) => item.sale_id !== saleId
          && (ids.includes(item.serialized_unit_id) || imeis.includes(item.imei))
          && sales.some((sale) => sale.id === item.sale_id && sale.payment_status === 'paid')
          && !(/sale_return_items/.test(sql) && returned.includes(item.id)))];
      }
      if (/FROM units WHERE id IN/.test(sql)) return [units.filter((unit) => params[0].includes(unit.id))];
      if (/SELECT \* FROM sales WHERE id = \?/.test(sql)) return [sales.filter((sale) => sale.id === params[0])];
      if (/SELECT id FROM sales WHERE id IN/.test(sql)) return [sales.filter((sale) => params[0].includes(sale.id))];
      if (/COUNT\(\*\) AS n FROM sale_items WHERE sale_id/.test(sql)) return [[{ n: items.filter((item) => item.sale_id === params[0]).length }]];
      if (/TIMESTAMPDIFF/.test(sql)) {
        const [customerId, , excludeId] = params;
        return [sales.filter((sale) => sale.payment_status === 'paid' && sale.customer_id === customerId && sale.id !== excludeId && sale.age_seconds <= params[1] * 60)];
      }
      if (/SELECT sale_id, product_id, quantity FROM sale_items/.test(sql)) return [items.filter((item) => params[0].includes(item.sale_id))];
      throw new Error('SQL inesperado: ' + sql);
    },
  };
}

const phone = { id: 'unit-927129', imei_1: '350000000927129', imei_2: null, status: 'available', sale_id: null };
const paidWithPhone = {
  sales: [{ id: 'cc27f233-real', customer_id: 'cli', total: '164493.00', payment_status: 'paid', age_seconds: 60 }],
  items: [{ id: 'it1', sale_id: 'cc27f233-real', product_id: 'p-phone', quantity: 1, serialized_unit_id: 'unit-927129', imei: '350000000927129' }],
};

test('15/06: o mesmo celular não entra numa segunda venda paga (venda com IMEI)', async () => {
  const db = fakeDb(paidWithPhone);
  await assert.rejects(() => guard.assertUnitsNotInOtherPaidSale(db, { saleId: 'nova', units: [phone] }),
    (error) => error.statusCode === 409 && /927129/.test(error.message) && /CC27F233/.test(error.message));
});

test('aparelho devolvido (sale_return_items) pode ser vendido de novo', async () => {
  const db = fakeDb({ ...paidWithPhone, returned: ['it1'] });
  await guard.assertUnitsNotInOtherPaidSale(db, { saleId: 'nova', units: [phone] });
});

test('venda cancelada não prende o aparelho', async () => {
  const db = fakeDb({ ...paidWithPhone, sales: [{ ...paidWithPhone.sales[0], payment_status: 'cancelled' }] });
  await guard.assertUnitsNotInOtherPaidSale(db, { saleId: 'nova', units: [phone] });
});

test('rota genérica de itens: IMEI já vendido é recusado; mesma venda passa', async () => {
  const db = fakeDb({ ...paidWithPhone, units: [{ ...phone, status: 'sold', sale_id: 'cc27f233-real' }] });
  const blocked = await guard.guardTableInsert(db, 'sale_items', [{ sale_id: 'dup', product_id: 'p-phone', imei: '350000000927129', quantity: 1 }], { bulk: true });
  assert.equal(blocked.statusCode, 409);
  const byUnit = await guard.guardTableInsert(db, 'sale_items', [{ sale_id: 'dup', serialized_unit_id: 'unit-927129', quantity: 1 }]);
  assert.equal(byUnit.statusCode, 409);
  assert.equal(await guard.guardTableInsert(db, 'sale_items', [{ sale_id: 'x', product_id: 'capa', quantity: 1 }]), null);
});

test('mesma chave (id da venda) devolve a venda já criada e não cria outra', async () => {
  const db = fakeDb(paidWithPhone);
  const replay = await guard.guardTableInsert(db, 'sales', [{ id: 'cc27f233-real', customer_id: 'cli', total: 164493 }]);
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.body.idempotent_replay, true);
  assert.equal(replay.body.idempotent_items_count, 1);
  assert.ok(!db.log.some((sql) => /^INSERT/.test(sql)));
  const other = await guard.guardTableInsert(db, 'sales', [{ id: 'cc27f233-real', customer_id: 'outro', total: 164493 }]);
  assert.equal(other.statusCode, 409);
  assert.equal(await guard.guardTableInsert(db, 'sales', [{ id: 'nova', customer_id: 'cli', total: 1 }]), null);
});

test('18/07: venda quase igual com chave diferente só gera aviso (não bloqueia)', async () => {
  const db = fakeDb({
    sales: [{ id: '7d4fb67a-old', customer_id: 'cli', total: '200000.00', payment_status: 'paid', age_seconds: 70 }],
    items: [{ id: 'a', sale_id: '7d4fb67a-old', product_id: 'c71-verde', quantity: 2 }],
  });
  const similar = await guard.findSimilarRecentSales(db, { customer_id: 'cli', total: 200000, items: [{ product_id: 'c71-verde', quantity: 1 }, { product_id: 'c71-verde', quantity: 1 }] });
  assert.equal(similar.length, 1);
  assert.equal(similar[0].short_id, '7D4FB67A');
  assert.equal(similar[0].minutes_ago, 1);
  assert.equal((await guard.findSimilarRecentSales(db, { customer_id: 'cli', total: 200000, items: [{ product_id: 'c71-verde', quantity: 3 }] })).length, 0);
  assert.equal((await guard.findSimilarRecentSales(db, { customer_id: 'cli', total: 150000, items: [{ product_id: 'c71-verde', quantity: 2 }] })).length, 0);
  assert.equal((await guard.findSimilarRecentSales(db, { customer_id: 'cli', total: 200000, exclude_sale_id: '7d4fb67a-old', items: [{ product_id: 'c71-verde', quantity: 2 }] })).length, 0);
});

test('API: deploy liga a trava nas rotas de venda e itens', () => {
  const deploy = require('../scripts/deploy-sale-duplicate-guard.cjs');
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  assert.match(read('services/serializedSaleFinalization.cjs'), /assertUnitsNotInOtherPaidSale/);
  assert.equal(deploy.MARK, 'sale-duplicate-guard-v1');
  const fake = [
    "// INSERT individual\nfastify.post('/sales/finalize-serialized', { preHandler: requireSyncKeyOrAdmin }, async (req, reply) => {\n  return result.sale;\n});\n",
    "  if (pk === 'id' && !insertBody.id) insertBody.id = crypto.randomUUID();\n  if (name === 'products') {\n",
    "  } else {\n    await pool.query(\n      `INSERT INTO \\`${name}\\` (${colList}) VALUES (${placeholders})`,\n      vals\n    );\n  }\n",
    "    if (pk === 'id' && !next.id) next.id = crypto.randomUUID();\n    return next;\n  });\n",
  ].join('\n');
  const patched = deploy.patch(fake);
  assert.match(patched, /registerSaleDuplicateRoutes/);
  assert.match(patched, /idempotent_replay: true/);
  assert.match(patched, /guardTableInsert\(pool, name, \[insertBody\]\)/);
  assert.match(patched, /guardTableInsert\(pool, name, insertRows, \{ bulk: true \}\)/);
  assert.match(patched, /ER_DUP_ENTRY/);
  assert.equal(deploy.patch(patched), patched);
});

test('PDV: botão travado desde o clique, chave por carrinho e aviso de venda igual', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const page = read('pages/pdv/PDVPage.tsx');
  const start = page.indexOf('const handleFinalizeSale = async () => {');
  const firstAwait = page.indexOf('await ', start);
  const lock = page.indexOf('isFinalizingRef.current = true;', start);
  assert.ok(lock > start && lock < firstAwait, 'a trava precisa vir antes do primeiro await');
  assert.match(page, /saleAttemptKeyRef/);
  assert.match(page, /idempotency_key: saleAttemptKey/);
  assert.match(page, /findSimilarRecentSales/);
  assert.match(page, /É outra venda mesmo\?/);
  const service = read('services/saleService.ts');
  assert.match(service, /saleInput\.idempotency_key \|\| createLocalId\(\)/);
  assert.match(service, /idempotent_replay/);
  assert.match(service, /'\/sales\/similar-recent'/);
});

test('Bling: celular não vai pelo navegador; acessório vai uma vez, com resultado no log da venda', () => {
  const service = fs.readFileSync(path.join(__dirname, '..', 'services/saleService.ts'), 'utf8');
  assert.match(service, /SMARTPHONES_CATEGORY_ID = '8b7c4852-c195-4527-8fd7-c3cc2debda42'/);
  assert.match(service, /item\.track_inventory && item\.product_id && !isPhoneSaleItem\(item\)/);
  // cancelamento: aparelho volta só no MdV (sem entrada no Bling pelo navegador)
  assert.doesNotMatch(service, /for \(const \[productId, quantity\] of releasedQuantities\)/);
  assert.match(service, /bling_stock_sync/);
  // repetição da mesma chave sai antes de qualquer lançamento (itens, estoque, Bling)
  const replay = service.indexOf('if (idempotentReplay &&');
  assert.ok(replay > 0 && replay < service.indexOf('/table-data/sale_items/bulk'));
  assert.ok(replay < service.indexOf('const blingStockResultsPromise'));
});
