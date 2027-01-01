// agentes-identificados-v1 (02/12/2026): toda mensagem de agente para grupo do WhatsApp começa com o nome de quem manda.
// Pedido do dono: "quando algum agente mandar mensagem no grupo, quero que se identifique".
// Este teste falha se alguma mensagem para grupo sair sem a identificação (ou com o agente errado).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createMarketplaceSalesGroup, AGENTES, comAgente, temAgente, DIVISOR } = require('../services/marketplaceSalesGroup.cjs');
const { createStockAuditor } = require('../services/stockAuditServer.cjs');
const { createBlingStockWebhookQueue } = require('../services/blingStockWebhookQueue.cjs');
const miguel = require('../services/marketplaceStockCheckCore.cjs');

// avisos-organizados-v1 (05/12/2026): cabeçalho do agente + linha em branco antes do aviso.
const MARTA = '🛒 *Marta dos Marketplaces*\n\n';
const ESTELA = '📦 *Estela do Estoque*\n\n';
const MIGUEL = '🔎 *Miguel do Mercado*\n\n';
const CELULARES = '📱 *Sincronização de celulares*\n\n';
const JID = '120363412156936763@g.us';
const evolution = { url: 'https://e', key: 'k', instance: 'i' };
const umaVez = (t, head) => assert.equal(t.split(head.trim()).length - 1, 1, `cabeçalho repetido: ${t}`);
// divisor-separado-v1 (05/12/2026): cada aviso sai sem o divisor e o divisor vem logo depois, numa mensagem só dele.
// avisos(sent) confere a ordem [aviso, divisor, aviso, divisor...] e devolve só os avisos.
const avisos = (sent) => {
  assert.equal(sent.length % 2, 0, `faltou divisor: ${JSON.stringify(sent)}`);
  sent.forEach((t, i) => (i % 2 ? assert.equal(t, DIVISOR) : assert.ok(!t.includes(DIVISOR), `divisor colado no aviso: ${t}`)));
  return sent.filter((_, i) => i % 2 === 0);
};

function salesPool(state) {
  return { query: async (sql, args = []) => {
    if (/CREATE TABLE/.test(sql)) return [[]];
    if (/SELECT k, v FROM marketplace_group_config/.test(sql)) return [Object.entries(state.cfg).map(([k, v]) => ({ k, v }))];
    if (/INSERT INTO marketplace_group_config/.test(sql)) { state.cfg[args[0]] = args[1]; return [[]]; }
    if (/SELECT 1 FROM marketplace_group_sent/.test(sql)) return [state.sent.has(args[0]) ? [{ 1: 1 }] : []];
    if (/INSERT IGNORE INTO marketplace_group_sent/.test(sql)) { state.sent.add(args[0]); return [[]]; }
    if (/FROM marketplace_sales_cache WHERE channel = \? AND external_id IN/.test(sql)) return [[]];
    if (/FROM marketplace_sales_cache/.test(sql)) return [state.sales];
    if (/FROM mercado_livre_print_jobs/.test(sql)) return [state.ml || []];
    if (/FROM tiktok_shop_print_jobs/.test(sql)) return [[]];
    if (/FROM shopee_shop_connections/.test(sql)) return [[]];
    if (/FROM products WHERE sku IN/.test(sql)) return [[]];
    throw new Error('sql inesperado: ' + sql);
  } };
}
const sale = (id) => ({ channel: 'shopee', connection_id: 'primary', external_id: id, occurred_at: new Date(), status: 'READY_TO_SHIP',
  sale_json: JSON.stringify({ external_id: id, total_cents: 2990, details: { items: [{ name: 'Capa A03', sku: 'X1', quantity: 1 }] } }) });

function salesGroup(state, sent) {
  return createMarketplaceSalesGroup({ pool: salesPool(state), delayMs: 0, evolution,
    fetchImpl: async (u, o) => { sent.push(JSON.parse(o.body).text); return { ok: true }; } });
}

test('Marta: venda nova, etiqueta impressa e etiqueta NÃO impressa saem com "🛒 *Marta dos Marketplaces*"', async () => {
  const state = { cfg: { group_jid: JID, baseline_done: '1' }, sent: new Set(), sales: [sale('B2')], ml: [
    { shipment_id: 's1', order_id: 'o1', status: 'printed', tracking_number: 'T1' },
    { shipment_id: 's2', order_id: 'o2', status: 'intervention', last_error: 'sem NF' }] };
  const sent = [];
  const g = salesGroup(state, sent);
  assert.equal((await g.tick()).sent, 3);
  await g.printEvent({ order: 'SH9', ok: false, reason: 'impressora offline', stage: 'Imprimir' });
  const msgs = avisos(sent);
  assert.equal(msgs.length, 4);
  for (const t of msgs) { assert.ok(t.startsWith(MARTA), t); umaVez(t, MARTA); }
  assert.match(msgs[0], /^🛒 \*Marta dos Marketplaces\*\n\n🛒 \*Venda nova · Shopee MV\*/);
  assert.match(msgs[1], /Etiqueta impressa/);
  assert.match(msgs[2], /Etiqueta NÃO impressa/);
  assert.match(msgs[3], /Etiqueta NÃO impressa/);
});

test('notice: sem agente = Marta; com agente (opção ou objeto) usa o agente; texto já assinado não duplica; agente desconhecido falha', async () => {
  const sent = [];
  const g = salesGroup({ cfg: { group_jid: JID }, sent: new Set(), sales: [] }, sent);
  await g.notice('aviso solto');
  await g.notice('estoque dos anúncios', { agente: 'miguel' });
  await g.notice({ agente: 'celulares', texto: 'celular parado' });
  await g.notice(comAgente('miguel', 'já assinado'));
  await g.notice(`algo\n${DIVISOR}`, { agente: 'estela' });
  assert.deepEqual(avisos(sent), [
    `${MARTA}aviso solto`,
    `${MIGUEL}estoque dos anúncios`,
    `${CELULARES}celular parado`,
    `${MIGUEL}já assinado`,
    `${ESTELA}algo`, // veio com divisor no fim: o divisor sai do texto e vai separado (não duplica)
  ]);
  await assert.rejects(() => g.notice('x', { agente: 'fulano' }), /Agente desconhecido/);
  assert.equal(sent.length, 10, 'nada sai sem identificação');
});

test('Estela: tudo o que sai pelo envio do grupo dela começa com "📦 *Estela do Estoque*"', async () => {
  const cfg = { group_jid: JID };
  const pool = { query: async (sql) => (/SELECT k, v FROM stock_audit_config/.test(sql) ? [Object.entries(cfg).map(([k, v]) => ({ k, v }))] : [[]]) };
  const sent = [];
  const fetchImpl = async (u, o) => { sent.push(JSON.parse(o.body).text); return { ok: true, text: async () => '{}' }; };
  const estela = createStockAuditor({ pool, evolution, fetchImpl, divisorDelayMs: 0, logger: { warn() {}, info() {}, log() {} } });
  await estela.notice('✅ Correção aplicada');
  await estela.notice(comAgente('estela', 'já assinado'));
  const msgs = sent; // estela-telegram-v1: o divisor é do caminho dos avisos
  assert.equal(msgs.length, 2);
  for (const t of msgs) { assert.ok(t.startsWith(ESTELA), t); umaVez(t, ESTELA); }
});

test('"Estoque do Bling não repassado" sai assinado pela Marta', async () => {
  const notices = [];
  const pool = { query: async (sql) => {
    if (/SELECT id, payload, last_error FROM bling_stock_webhook_inbox WHERE status='failed'/.test(sql)) return [[{ id: 1, payload: '{"data":{"produto":{"id":"99"}}}', last_error: 'timeout' }]];
    return [[]];
  } };
  const q = createBlingStockWebhookQueue({ pool, processEvent: async () => {}, notify: (t) => notices.push(t), logger: { warn() {}, info() {}, error() {} } });
  assert.equal((await q.report()).sent, 1);
  assert.ok(notices[0].startsWith(`${MARTA}⚠️ *Estoque do Bling não repassado*`), notices[0]);
});

test('Miguel: primeira rodada, novidade e resumo do dia começam com "🔎 *Miguel do Mercado*" (mesmo indo pelo grupo da Marta)', async () => {
  const summary = { total: 1, por_tipo: {}, por_canal: {}, conferidos: { total: 3 } };
  const msgs = [miguel.firstMessage(summary), miguel.newsMessage([{ type: 'anuncio_acima', diz: 'Capa X: anúncio acima' }]), miguel.dailyMessage(summary)];
  const sent = [];
  const g = salesGroup({ cfg: { group_jid: JID }, sent: new Set(), sales: [] }, sent);
  for (const m of msgs) { assert.ok(m.startsWith(MIGUEL), m); await g.notice(m); } // a ligação no server.js é (text) => marketplaceSalesGroupVps.notice(text)
  const enviados = avisos(sent);
  assert.equal(enviados.length, 3);
  for (const t of enviados) { assert.ok(t.startsWith(MIGUEL), t); umaVez(t, MIGUEL); assert.ok(!t.includes(MARTA), 'não pode sair como Marta'); }
});

test('sincronização de celulares com o Bling: aviso começa com "📱 *Sincronização de celulares*"', () => {
  const src = fs.readFileSync(path.join(__dirname, '../services/phoneBlingStockSync.cjs'), 'utf8');
  const calls = src.match(/notify\(/g) || [];
  const signed = src.match(/notify\(comAgente\('celulares', /g) || [];
  assert.ok(calls.length >= 1);
  assert.equal(signed.length, calls.length, 'toda chamada de notify do phoneBlingStockSync precisa de comAgente(\'celulares\', ...)');
});

test('trava geral: todo módulo que manda texto para grupo pela Evolution passa pelo comAgente', () => {
  const dir = path.join(__dirname, '../services');
  // Fora do escopo deste pedido (robô de atendimento/alertas do robô, não são agentes de grupo da loja):
  const FORA = new Set(['botErrorAlerts.cjs', 'botMonitorApi.cjs']);
  const semAssinatura = [];
  for (const f of fs.readdirSync(dir).filter((x) => /\.c?js$/.test(x))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (!/\/message\/sendText\//.test(src) || FORA.has(f)) continue;
    // divisor-separado-v1: o envio ao grupo passa pela função única sendWithDivisor (aviso assinado + divisor separado).
    if (!/sendWithDivisor\([^;]*semMeioEmoji\(comAgente\(/.test(src)) semAssinatura.push(f);
  }
  // botMonitorApi não assina (alertas do robô), mas o envio ao grupo também passa pela mesma função do divisor.
  assert.match(fs.readFileSync(path.join(dir, 'botMonitorApi.cjs'), 'utf8'), /sendWithDivisor\(post, jid, text/);
  for (const f of fs.readdirSync(dir).filter((x) => /\.c?js$/.test(x))) {
    assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /text: comDivisor\(/, `${f} ainda cola o divisor no fim do aviso`);
  }
  assert.deepEqual(semAssinatura, [], `módulos que mandam para grupo sem identificação: ${semAssinatura.join(', ')}`);
  assert.deepEqual(Object.keys(AGENTES).sort(), ['celulares', 'estela', 'marta', 'miguel']);
  assert.ok(temAgente(`${MARTA}x`) && !temAgente('x'));
});

test('deploy: não muda o server.js, confere as âncoras e sobe os 5 módulos', () => {
  const d = require('../scripts/deploy-agentes-identificados.cjs');
  const src = 'a\n// marketplace-sales-group-v1: x\n// stock-auditor-v1: y\n';
  assert.equal(d.patch(src), src);
  assert.throws(() => d.patch('sem nada'), /falta marketplace-sales-group-v1/);
  assert.deepEqual(d.MODULES.slice().sort(), ['services/blingStockWebhookQueue.cjs', 'services/marketplaceSalesGroup.cjs',
    'services/marketplaceStockCheckCore.cjs', 'services/phoneBlingStockSync.cjs', 'services/stockAuditServer.cjs']);
});
