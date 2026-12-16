const test = require('node:test');
const assert = require('node:assert/strict');
const { decidirFlex, createMlFlex } = require('../services/agentMercadoLivreFlex.cjs');

test('ml-flex-conta-v1: R$ 5 da entrega e 20% decidem liga/desliga; kit passa onde o avulso não passa', () => {
  // capinha R$ 29,90, taxa 5,38, custo 12: Flex sobra 7,52 (25%) → liga
  assert.equal(decidirFlex({ precoCents: 2990, taxaCents: 538, custoCents: 1200, freteNormalCents: 0, temFlex: false }).acao, 'ligar');
  // R$ 19,90, taxa 3,58, custo 9: com Flex 2,32 (11,7%) < 20%; sem Flex 7,32 (36,8%) → desliga
  const d = decidirFlex({ precoCents: 1990, taxaCents: 358, custoCents: 900, freteNormalCents: 0, temFlex: true });
  assert.equal(d.acao, 'desligar'); assert.equal(d.motivo, 'so-sem-flex-passa');
  // kit 3x do mesmo: R$ 54,90, taxa 9,88, custo 27 → Flex 13,02 (23,7%) → liga
  assert.equal(decidirFlex({ precoCents: 5490, taxaCents: 988, custoCents: 2700, freteNormalCents: 0, temFlex: false }).acao, 'ligar');
  // acima de R$ 79: frete grátis do vendedor 22 > 5 → Flex é melhor; nenhum passa → fica com Flex e vai para o preço
  const p = decidirFlex({ precoCents: 8990, taxaCents: 1618, custoCents: 6500, freteNormalCents: 2200, temFlex: true });
  assert.equal(p.acao, 'manter'); assert.equal(p.motivo, 'preco-baixo');
  // custo >= preço = cadastro errado: não mexe
  assert.equal(decidirFlex({ precoCents: 1499, taxaCents: 270, custoCents: 2500, freteNormalCents: 0, temFlex: true }).motivo, 'custo-suspeito');
  assert.equal(decidirFlex({ precoCents: 2990, taxaCents: 538, custoCents: 2990, freteNormalCents: 0, temFlex: true }).acao, 'manter');
  // sem custo não mexe
  assert.equal(decidirFlex({ precoCents: 2990, taxaCents: 538, custoCents: 0, freteNormalCents: 0, temFlex: true }).motivo, 'sem-custo');
});

test('ml-flex-conta-v1: simular não chama POST/DELETE; aplicar chama; a combinar e prazo de produção ficam fora', async () => {
  const chamadas = [];
  const itens = {
    A: { id: 'A', title: 'Barato', price: 19.9, category_id: 'C', listing_type_id: 'gold_special', shipping: { mode: 'me2' }, sale_terms: [] },
    B: { id: 'B', title: 'Combinar', price: 19.9, category_id: 'C', listing_type_id: 'gold_special', shipping: { mode: 'not_specified' } },
    D: { id: 'D', title: 'Régua', price: 29.9, category_id: 'C', listing_type_id: 'gold_special', shipping: { mode: 'me2' }, sale_terms: [{ id: 'MANUFACTURING_TIME', value_struct: { number: 1 } }] },
  };
  const request = async (r, o = {}) => {
    chamadas.push(`${o.method || 'GET'} ${r.split('?')[0]}`);
    if (r.startsWith('/users/9/items/search')) return { results: ['A', 'B', 'D'], paging: { total: 3 } };
    if (r.startsWith('/flex/') && !o.method) return { has_flex: true };
    if (r.startsWith('/flex/')) return null;
    if (r.startsWith('/items/')) return itens[r.split('/')[2].split('?')[0]];
    if (r.startsWith('/sites/MLB/listing_prices')) return [{ listing_type_id: 'gold_special', sale_fee_amount: 3.58 }];
    return {};
  };
  const pool = { query: async (sql) => (/mercado_livre_settings/.test(sql) ? [[{ user_id: '9' }]] : /mercado_livre_products/.test(sql) ? [[{ item_id: 'A', id: 'p', sku: 'X', price_cost: 900 }, { item_id: 'D', id: 'q', sku: 'R', price_cost: 500 }]] : [[]]) };
  const f = createMlFlex({ pool, request });
  const sim = await f.rodar({ aplicar: false });
  assert.deepEqual(sim.desligou.map((x) => x.id), ['A']);
  assert.ok(!chamadas.some((c) => /^(POST|DELETE)/.test(c)));
  assert.ok(!chamadas.includes('GET /flex/sites/MLB/items/B/v2') && !chamadas.includes('GET /flex/sites/MLB/items/D/v2'));
  chamadas.length = 0;
  const ap = await f.rodar({ aplicar: true });
  assert.equal(ap.aplicado, true);
  assert.ok(chamadas.includes('DELETE /flex/sites/MLB/items/A/v2'));
});
