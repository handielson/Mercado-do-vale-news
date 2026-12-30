'use strict';
// outras-marcas-v1: caso real de 30/12/2026 (execução 84327: pediu os modelos da Xiaomi e recebeu só a lista dela).
// Roda os nós reais do workflow (MDV_N8N_SALES_SNAPSHOT) com catálogo fictício, no WhatsApp e no Meta.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, NODES, MARK, pedidoOutrasMarcas } = require('../scripts/n8n-outras-marcas.cjs');
const { assertParidadeCanais } = require('../scripts/lib/n8n-paridade-canais.cjs');
const file = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !file && 'sem snapshot do n8n';
const CAT = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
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

const produto = (id, model, brand, ram, storage, color, price, stock) => ({ id, sku: id, model_id: model + storage, model_name: model, name: `${model} - ${color} / ${ram}GB / ${storage}GB`, brand, status: 'active',
  category_id: CAT, category: 'Smartphones', stock_quantity: stock, price_retail: price, images: [], specs: { ram: ram + 'GB', storage: storage + 'GB', color } });
const LINHAS = [
  produto('n17', 'Redmi Note 17', 'Xiaomi', 6, 128, 'Preto', 149900, 1), produto('r15p', 'Redmi 15', 'Xiaomi', 8, 256, 'Preto', 134900, 2), produto('r15r', 'Redmi 15', 'Xiaomi', 8, 256, 'Roxo', 134900, 1),
  produto('c95', 'Poco C95 Pro', 'Xiaomi', 8, 256, 'Verde', 155900, 3), produto('a07', 'A07', 'Samsung', 4, 128, 'Verde', 85000, 2), produto('a17z', 'A17', 'Samsung', 4, 128, 'Preto', 99900, 0),
  produto('c17', 'C17 Plus', 'Oukitel', 6, 256, 'Preto', 130000, 2), produto('n80', 'Note 80', 'Realme', 4, 128, 'Azul', 114900, 1), produto('m35', 'Moto G35', 'Motorola', 4, 128, 'Preto', 99900, 0),
];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
function conversa(w, { meta = false, linhas = LINHAS } = {}) {
  const jid = 'teste@s.whatsapp.net', sd = {}, rows = []; let n = 0;
  const no = (nome) => w.nodes.find((x) => x.name === nome);
  const roda = async (nome, json, dados, todos = [json]) => {
    const $ = (k) => { if (!(k in dados)) throw Error('sem ' + k); const v = [].concat(dados[k]); return { first: () => ({ json: v[0] }), all: () => v.map((j) => ({ json: j })) }; };
    const helpers = { httpRequest: async ({ url }) => { if (/\/products(?:\?|$)/.test(String(url))) return linhas; throw Error('sem rede'); } };
    return (await new AsyncFunction('$json', '$input', '$', '$getWorkflowStaticData', '$execution', '$runIndex', 'helpers', no(nome).parameters.jsCode)(json,
      { all: () => todos.map((j) => ({ json: j })), first: () => ({ json }) }, $, () => sd, { id: '900001' }, 0, helpers)).map((i) => i.json);
  };
  const taxa = { channel: 'presencial', installments: 12, applied_fee_pct: 11.9 };
  const fala = (text) => rows.push({ direction: 'outbound', role: 'Loja', text: text.replace(/\s+/g, ' ').trim().slice(0, 500), source_node: 'bot', created_at: new Date().toISOString() });
  return { sd, rows, fala, async diz(texto, cls = {}) {
    n += 1; const messageId = 'M' + n;
    rows.push({ direction: 'inbound', role: 'Cliente', text: texto, wa_message_id: messageId, created_at: new Date().toISOString() });
    const src = { remoteJid: jid, messageId, conversation: texto, classificacaoMensagem: texto, intencao: 'fallback', salesFlowAction: 'indefinido', recentMessages: structuredClone(rows), n8nBotControl: {},
      ...(meta ? { metaAttendance: { channel: 'instagram', eventKey: 'k', conversationKey: 'c' } } : {}), ...cls };
    const d = { 'switc Mensagens': src, 'Parse Classificacao': src, 'Controle Bot - Aplicar Controle': src };
    const [pos] = await roda('Vendas - Verificar Pos Lista', {}, d); d['Vendas - Verificar Pos Lista'] = pos;
    let r = pos;
    if (!pos.salesPostListHandled) {
      const [res] = await roda('Resolver Acao de Conversacao', pos, d); d['Resolver Acao de Conversacao'] = res;
      if (!['listar_catalogo', 'buscar_produto'].includes(res.conversationAction)) { fala('Certo!'); return { acao: res.conversationAction, msgs: [] }; }
      const [busca] = await roda('Vendas - Preparar Busca', res, d); d['Vendas - Preparar Busca'] = busca; d['Vendas - Buscar Produtos'] = linhas;
      const [ctx] = await roda('Vendas - Contexto Produtos', taxa, d); d['Vendas - Contexto Produtos'] = ctx;
      const regra = no('Vendas - Catalogo pronto?').parameters.conditions.conditions[0].leftValue.replace(/^=\{\{|\}\}$/g, '');
      [r] = new Function('$json', 'return (' + regra + ')')(ctx) ? await roda('Vendas - Catalogo sem IA', ctx, d) : await roda('Vendas - Compor Resposta IA', { output: 'Temos sim!' }, d);
    }
    const [ep] = await roda('Estado Conversa - Preparar', r, d);
    sd.salesPostList = JSON.parse(JSON.stringify({ [jid]: ep.conversationStatePersistRequest.conversationState.salesPostList })); // ida e volta pela API
    const msgs = (await roda('Dividir mensagens', ep, d)).map((m) => m.message);
    msgs.forEach(fala); sd.catalogDeliveryAcceptedV1 = { [jid]: { [messageId]: Date.now() } };
    return { acao: d['Resolver Acao de Conversacao']?.conversationIntent, msgs, estado: sd.salesPostList[jid] };
  } };
}
const pede = (q) => ({ intencao: 'vendas_produtos', salesRequestKind: 'busca', salesSearchQuery: q });
const cat = { intencao: 'vendas_produtos', salesRequestKind: 'categoria', salesCategoryName: 'smartphones', salesCategoryId: CAT };
const escolhe = (i) => ({ intencao: 'vendas_produtos', salesFlowAction: 'escolher_item', salesFlowItemNumber: i });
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
    assert.match(a.msgs[i - 1], /🏷️ \*POCO\*/); assert.equal(a.msgs[i + 1], 'Qual modelo voce quer ver em mais detalhes? 😊');
    assert.deepEqual(a.estado.options.map((o) => o.number), [1, 2, 3]);
    await c.diz('Tudo bem sim! Obrigado', { intencao: 'saudacao' });
    const b = await c.diz('Sim'); const texto = b.msgs.join('\n');
    assert.equal(b.acao, 'catalogo_outras_marcas'); assert.match(b.msgs.find((m) => m.includes('Orçamento')), /^Seguem os celulares das outras marcas\. 📱/);
    assert.doesNotMatch(texto, /Redmi|Poco|A17|Moto/); assert.match(texto, /4\. A07[\s\S]*5\. Note 80[\s\S]*6\. C17 Plus/); assert.equal(ofertas(b).length, 0);
    assert.deepEqual(b.estado.options.map((o) => [o.number, o.name]), [[1, 'Redmi 15'], [2, 'Redmi Note 17'], [3, 'Poco C95 Pro'], [4, 'A07'], [5, 'Note 80'], [6, 'C17 Plus']]);
    const d = await c.diz('5', escolhe(5)); assert.match(d.msgs.join('\n'), /Note 80/);
    // o número da primeira lista continua valendo depois do complemento
    const o = conversa(w, { meta }); await o.diz('me envia os modelos do xiaomi', pede('Xiaomi')); await o.diz('sim');
    assert.match((await o.diz('1', escolhe(1))).msgs.join('\n'), /Redmi 15/);
  });
  await t.test('lista completa quando pede tudo', async () => {
    for (const x of ['manda a lista completa', 'quero ver todos os celulares']) {
      const c = conversa(w); await c.diz('modelos da xiaomi', pede('Xiaomi')); const r = await c.diz(x, cat);
      assert.match(r.msgs.join('\n'), /1\. A07[\s\S]*Redmi 15[\s\S]*Poco C95 Pro[\s\S]*C17 Plus/); assert.equal(r.estado.options.length, 6); assert.equal(ofertas(r).length, 0);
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
