'use strict';
// outras-marcas-v1: caso real de 30/12/2026 (execução 84327: pediu os modelos da Xiaomi e recebeu só a lista dela).
// Roda os nós reais do workflow (MDV_N8N_SALES_SNAPSHOT) com catálogo fictício, no WhatsApp e no Meta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, NODES, MARK, pedidoOutrasMarcas } = require('../scripts/n8n-outras-marcas.cjs');
const { assertParidadeCanais } = require('../scripts/lib/n8n-paridade-canais.cjs');
const { LINHAS, conversa, pede, cat, escolhe } = require('./n8n-conversa-fixture.cjs');
const file = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !file && 'sem snapshot do n8n';
const OFERTA = 'Também temos celulares de outras marcas: ';
const min = (m) => new Date(Date.now() - m * 60000).toISOString();

test('lê a resposta à oferta', () => {
  const lista = { flow: 'sales_post_list', step: 'awaiting_product_choice', expiresAt: Date.now() + 1e6, outrasMarcasV1: { marca: 'xiaomi', em: Date.now() - 5000 } };
  const oferta = { direction: 'outbound', text: '📱 Também temos celulares de outras marcas: Samsung. Quer ver? É só responder *SIM* que eu envio. 😊', created_at: min(2) };
  const fim = { direction: 'outbound', text: 'Qual modelo voce quer ver em mais detalhes? 😊', created_at: min(1) };
  const le = (t, l = lista, r = [oferta, fim], pj) => pedidoOutrasMarcas(t, l, r, Date.now(), pj);
  for (const t of ['Sim', 'sim!', 's', 'ss', 'Sim, quero', 'quero ver', 'pode mandar', 'manda aí', 'sim por favor', 'claro', 'ok', 'quero ver as outras', 'manda as outras marcas', 'tem outras marcas?', 'Quais outros modelos vocês tem?'])
    assert.equal(le(t), 'outras', t);
  for (const t of ['lista completa', 'me manda a lista completa', 'quero ver todos os celulares', 'manda todos', 'tudo', 'todas as marcas']) assert.equal(le(t), 'todas', t);
  for (const t of ['não', 'não quero outras marcas', 'Tudo bem sim! Obrigado', 'sim, o 3', '3', 'tem samsung?', 'outras cores?', 'tem outros mais baratos?', 'quero falar com atendente', 'sim, no cartão', 'obrigado', 'bom dia', 'quero o redmi', 'tem capa?'])
    assert.equal(le(t), '', t);
  // "sim" sem a oferta entregue, com outra pergunta de sim/não depois, com oferta encerrada, com aparelho escolhido ou PayJoy mais nova
  assert.equal(le('sim', lista, [fim]), '');
  assert.equal(le('sim', lista, [oferta, fim, { direction: 'outbound', text: 'Oi 😊 Gostou de algum dos modelos? Está procurando algum em especial? Me diz que eu te ajudo a escolher.' }]), '');
  assert.equal(le('sim', lista, [oferta, fim, { direction: 'outbound', text: 'Que bom! Qual modelo Xiaomi você quer conhecer melhor?' }]), 'outras');
  assert.equal(le('sim', { ...lista, outrasMarcasV1: { em: 1, encerrada: true } }), '');
  assert.equal(le('sim', { ...lista, orderDraft: { productId: 'x' } }), '');
  assert.equal(le('sim', { ...lista, step: 'awaiting_purchase_confirmation' }), '');
  assert.equal(le('manda as outras marcas', { ...lista, step: 'awaiting_color' }), 'outras');
  assert.equal(le('sim', lista, undefined, { status: 'awaiting_link_confirmation', updatedAt: Date.now() }), '');
  assert.equal(le('sim', { ...lista, expiresAt: 1 }), '');
  assert.equal(le('sim', null), '');
});

const ofertas = (r) => r.msgs.filter((m) => m.includes(OFERTA));

test('nós reais', { skip }, async (t) => {
  const antes = JSON.parse(fs.readFileSync(file, 'utf8')); const w = patchWorkflow(antes);
  assert.deepEqual(patchWorkflow(w), w); assert.deepEqual(w.connections, antes.connections); assertParidadeCanais(w);
  for (const n of NODES) assert.ok(w.nodes.find((x) => x.name === n).parameters.jsCode.includes(MARK), n);
  for (const meta of [false, true]) await t.test((meta ? 'Meta' : 'WhatsApp') + ': oferta depois da lista e "sim" traz só as outras, com numeração contínua', async () => {
    const c = conversa(w, { meta });
    const a = await c.diz('me envia os modeles do celular xiomi por favor', pede('Xiaomi'));
    assert.equal(ofertas(a).length, 1);
    const i = a.msgs.findIndex((m) => m.includes(OFERTA));
    assert.equal(a.msgs[i], '📱 Também temos celulares de outras marcas: Samsung, Realme e Oukitel.\nQuer ver? É só responder *SIM* que eu envio. 😊');
    assert.match(a.msgs[i - 1], /🏷️ \*Xiaomi\/POCO\*/); assert.equal(a.msgs[i + 1], 'Qual modelo voce quer ver em mais detalhes? 😊');
    assert.deepEqual(a.estado.options.map((o) => o.number), [1, 2, 3]);
    await c.diz('Tudo bem sim! Obrigado', { intencao: 'saudacao' });
    const b = await c.diz('Sim'); const texto = b.msgs.join('\n');
    assert.equal(b.acao, 'catalogo_outras_marcas'); assert.match(b.msgs.find((m) => m.includes('Orçamento')), /^Seguem os celulares das outras marcas\. 📱/);
    assert.doesNotMatch(texto, /Redmi|Poco|A17|Moto/); assert.match(texto, /4\. A07[\s\S]*5\. Note 80[\s\S]*6\. C17 Plus/); assert.equal(ofertas(b).length, 0);
    assert.deepEqual(b.estado.options.map((o) => [o.number, o.name]), [[1, 'Poco C95 Pro'], [2, 'Redmi 15'], [3, 'Redmi Note 17'], [4, 'A07'], [5, 'Note 80'], [6, 'C17 Plus']]);
    const d = await c.diz('5', escolhe(5)); assert.match(d.msgs.join('\n'), /Note 80/);
    // o número da primeira lista continua valendo depois do complemento
    const o = conversa(w, { meta }); await o.diz('me envia os modelos do xiaomi', pede('Xiaomi')); await o.diz('sim');
    assert.match((await o.diz('2', escolhe(2))).msgs.join('\n'), /Redmi 15/);
  });
  await t.test('lista completa quando pede tudo', async () => {
    for (const x of ['manda a lista completa', 'quero ver todos os celulares']) {
      const c = conversa(w); await c.diz('modelos da xiaomi', pede('Xiaomi')); const r = await c.diz(x, cat);
      assert.match(r.msgs.join('\n'), /1\. A07[\s\S]*Poco C95 Pro[\s\S]*Redmi 15[\s\S]*C17 Plus/); assert.equal(r.estado.options.length, 6); assert.equal(ofertas(r).length, 0);
    }
  });
  await t.test('não repete na conversa; "sim" depois do complemento segue o caminho normal', async () => {
    const c = conversa(w); await c.diz('modelos da xiaomi', pede('Xiaomi')); await c.diz('sim');
    assert.equal((await c.diz('sim')).msgs.length, 0);
    assert.equal(ofertas(await c.diz('me manda a lista de modelos da samsung', pede('Samsung'))).length, 0);
  });
  await t.test('sem oferta: lista completa, modelo, filtro, marca sem estoque e só uma marca em estoque', async () => {
    for (const [x, k] of [['me manda a lista de celulares', cat], ['tem poco c95 pro?', pede('Poco C95 Pro')], ['xiaomi de 256gb', pede('Xiaomi 256gb')], ['tem motorola?', pede('Motorola')], ['xiaomi até 1400', pede('Xiaomi')]])
      assert.equal(ofertas(await conversa(w).diz(x, k)).length, 0, x);
    assert.equal(ofertas(await conversa(w, { linhas: LINHAS.filter((p) => p.brand === 'Xiaomi') }).diz('modelos da xiaomi', pede('Xiaomi'))).length, 0);
  });
  await t.test('fora da oferta nada muda na resposta', async () => {
    for (const [x, k] of [['me manda a lista de celulares', cat], ['tem poco c95 pro?', pede('Poco C95 Pro')], ['tem motorola?', pede('Motorola')], ['sim', {}], ['xiaomi de 256gb', pede('Xiaomi 256gb')]])
      assert.deepEqual((await conversa(w).diz(x, k)).msgs, (await conversa(antes).diz(x, k)).msgs, x);
  });
});
