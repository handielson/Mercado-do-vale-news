'use strict';
// cancel-after-print-v1 (07/12/2026, pedido do dono): pedido de marketplace cancelado DEPOIS da etiqueta impressa
// sai nas impressoras (feed para o servidor de casa) e no WhatsApp (Marta), uma vez por pedido; estoque: informa se voltou
// sozinho ou vira proposta da Estela (aba Aprovar).
const test = require('node:test');
const assert = require('node:assert/strict');
const { createCancelAfterPrint, mensagemCancelamento, codigoReserva, ESPERA_ESTOQUE_MS, ESPERA_IMPRESSAO_MS } = require('../services/marketplaceCancelAfterPrint.cjs');
const { emendadas } = require('../services/agentText.cjs');

function world() {
  const w = { t: Date.parse('2026-12-07T13:00:00Z'), sales: [], alerts: new Map(), cfg: {}, mlJobs: [], ttJobs: [], groupSent: new Set(), moves: [], gmoves: [],
    products: [{ id: '4d3c754f-e628-4025-9f2a-88cce15ee27d', sku: 'AX900', bling_id: '16656358114', category_id: 'cat-acess' }, { id: '22222222-2222-4222-8222-222222222222', sku: 'CEL1', bling_id: '999', category_id: '8b7c4852-c195-4527-8fd7-c3cc2debda42' }],
    units: [], notes: [] };
  const sel = (fields, a) => Object.fromEntries(fields.map((f) => [f, a[f]]));
  w.pool = { query: async (sql, p = []) => {
    if (/CREATE TABLE/.test(sql)) return [{}];
    if (/SELECT v FROM marketplace_cancel_print_config/.test(sql)) return [[w.cfg.baseline_done ? { v: '1' } : undefined]];
    if (/INSERT IGNORE INTO marketplace_cancel_print_config/.test(sql)) { w.cfg.baseline_done = '1'; return [{}]; }
    if (/FROM marketplace_sales_cache c/.test(sql)) return [w.sales.filter((s) => !w.alerts.has(`cancel:${s.channel}:${s.connection_id}:${s.external_id}`) && /^cancel/i.test(s.status))];
    if (/INSERT IGNORE INTO marketplace_cancel_print_alerts/.test(sql)) {
      if (!w.alerts.has(p[0])) w.alerts.set(p[0], { ref: p[0], channel: p[1], connection_id: p[2], external_id: p[3], estado: p[4], info: p[5], detectado_ms: p[6], estoque: null, codigo: null, pronto_ms: null, impresso_ms: null, zj_ms: null, whatsapp_ms: null });
      return [{}];
    }
    if (/FROM mercado_livre_print_jobs/.test(sql)) return [w.mlJobs.filter((j) => j.label_printed_at && (p[0].includes(j.order_id) || p[1].includes(j.pack_id)))];
    if (/FROM tiktok_shop_print_jobs/.test(sql)) return [w.ttJobs.filter((j) => j.order_id === p[0] && j.label_printed_at)];
    if (/FROM marketplace_group_sent WHERE ref = \?/.test(sql)) return [w.groupSent.has(p[0]) ? [{ sent_at: new Date(w.t - 3600e3) }] : []];
    if (/SELECT action FROM marketplace_cancel_moves/.test(sql) || /SELECT action, bling_pedido FROM marketplace_cancel_moves/.test(sql)) return [[w.moves.find((m) => m.channel === p[0] && m.id === p[1])]];
    if (/INSERT INTO marketplace_cancel_moves/.test(sql)) { w.moves = w.moves.filter((m) => !(m.channel === p[0] && m.id === p[1])); w.moves.push({ channel: p[0], id: p[1], action: p[2] }); return [{}]; }
    if (/FROM products WHERE sku IN/.test(sql)) return [w.products.filter((x) => p[0].includes(x.sku))];
    if (/FROM units WHERE product_id IN/.test(sql)) return [[]];
    if (/FROM units WHERE order_id = \?/.test(sql)) return [w.units.filter((u) => u.order_id === p[0] && ['sold', 'reserved'].includes(u.status))];
    if (/FROM shopee_g_stock_moves/.test(sql)) return [w.gmoves.filter((m) => m.connection_id === p[0] && m.order_sn === p[1])];
    if (/FROM marketplace_cancel_print_alerts WHERE estado IN \('esperando', 'proposta'\)/.test(sql)) return [[...w.alerts.values()].filter((a) => ['esperando', 'proposta'].includes(a.estado))];
    if (/UPDATE marketplace_cancel_print_alerts SET estado = \?, estoque = \?, pronto_ms = \?/.test(sql)) {
      const a = w.alerts.get(p[3]); if (a && a.estado === p[4]) Object.assign(a, { estado: p[0], estoque: p[1], pronto_ms: p[2] }); return [{ affectedRows: 1 }];
    }
    if (/UPDATE marketplace_cancel_print_alerts SET estado = \? WHERE ref = \? AND estado = \?/.test(sql)) { const a = w.alerts.get(p[1]); if (a && a.estado === p[2]) a.estado = p[0]; return [{ affectedRows: 1 }]; }
    if (/whatsapp_ms IS NULL AND pronto_ms IS NOT NULL/.test(sql)) return [[...w.alerts.values()].filter((a) => ['pronto', 'proposta'].includes(a.estado) && !a.whatsapp_ms && a.pronto_ms)];
    if (/SET whatsapp_ms = \? WHERE ref = \? AND whatsapp_ms IS NULL/.test(sql)) { const a = w.alerts.get(p[1]); if (!a || a.whatsapp_ms) return [{ affectedRows: 0 }]; a.whatsapp_ms = p[0]; return [{ affectedRows: 1 }]; }
    if (/SET whatsapp_ms = NULL/.test(sql)) { w.alerts.get(p[0]).whatsapp_ms = null; return [{}]; }
    if (/FROM marketplace_cancel_print_alerts\s+WHERE estado IN \('pronto', 'proposta'\) AND pronto_ms IS NOT NULL AND detectado_ms > \?/.test(sql)) return [[...w.alerts.values()].filter((a) => ['pronto', 'proposta'].includes(a.estado) && a.pronto_ms && a.detectado_ms > p[0])];
    if (/UPDATE marketplace_cancel_print_alerts SET (impresso_ms|zj_ms)/.test(sql)) {
      const col = /SET impresso_ms/.test(sql) ? 'impresso_ms' : 'zj_ms'; const a = w.alerts.get(p[2]); if (!a) return [{ affectedRows: 0 }];
      a[col] = a[col] || p[0]; a.codigo = p[1] || a.codigo; return [{ affectedRows: 1 }];
    }
    if (/WHERE estado = 'proposta' OR/.test(sql)) return [[...w.alerts.values()].filter((a) => a.estado === 'proposta' || (a.estado === 'pronto' && JSON.parse(a.estoque || '{}').estado === 'aviso'))];
    if (/SELECT info, detectado_ms FROM marketplace_cancel_print_alerts WHERE ref = \?/.test(sql)) return [[w.alerts.get(p[0])]];
    if (/DELETE FROM marketplace_cancel_print_alerts/.test(sql)) { const a = w.alerts.get(p[0]); if (a && a.estado === 'baseline') { w.alerts.delete(p[0]); return [{ affectedRows: 1 }]; } return [{ affectedRows: 0 }]; }
    throw new Error('sql inesperado: ' + sql);
  } };
  w.cap = () => createCancelAfterPrint({ pool: w.pool, now: () => w.t, logger: {}, notify: async (t) => { w.notes.push(t); return true; } });
  return w;
}
const mlSale = (id, sku = 'AX900', status = 'cancelled') => ({ channel: 'mercado_livre', connection_id: '', external_id: id, status, changed_at: new Date('2026-12-06T08:56:49Z'),
  sale_json: JSON.stringify({ details: { items: [{ name: 'Adaptador Wifi AX900', sku, quantity: 1 }], shipment_id: '48743725652' } }) });
const mlJob = (orderId, shipment, extra = {}) => ({ shipment_id: shipment, order_id: orderId, pack_id: null, shipment_status: 'cancelled', tracking_number: '888003010899885',
  label_printed_at: new Date('2026-12-06T08:36:31Z'), ...extra });

test('1ª rodada só marca; depois: ML cancelado com etiqueta impressa → espera o estoque, fica pronto, feed, ack e WhatsApp uma vez', async () => {
  const w = world(); const c = w.cap();
  w.sales.push(mlSale('OLD1')); w.mlJobs.push(mlJob('OLD1', '11111111111'));
  assert.equal((await c.tick()).baseline, 1);
  assert.equal((await c.feed()).avisos.length, 0, 'baseline não imprime');
  w.sales.push(mlSale('2000020020394436'), mlSale('SEMETIQ')); w.mlJobs.push(mlJob('2000020020394436', '48743725652'));
  let r = await c.tick();
  assert.equal(r.novos, 1);
  assert.equal((await c.feed()).avisos.length, 0, 'esperando o cancel-stock devolver no Bling');
  w.moves.push({ channel: 'mercado_livre', id: '2000020020394436', action: 'cancelado', bling_pedido: '11684' });
  r = await c.tick();
  assert.equal(r.prontos, 1);
  const f = (await c.feed()).avisos;
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].canal_codigo, f[0].pedido_codigo, f[0].codigo_base, f[0].codigo_reserva, f[0].envio], ['mercado-livre', '2000020020394436', '48743725652', 'ML 25652', '48743725652']);
  assert.equal(f[0].estoque.estado, 'voltou');
  assert.ok(f[0].estoque.linhas.some((l) => /Estoque já voltou no sistema/.test(l)));
  assert.equal(w.notes.length, 0, 'WhatsApp espera a impressão');
  await c.ack({ ref: f[0].ref, codigo: 'ML 25652', impressora: 'comprovante' });
  await c.tick();
  assert.equal(w.notes.length, 1);
  const msg = w.notes[0];
  assert.match(msg, /CANCELADO · NÃO ENVIAR · Mercado Livre/);
  assert.match(msg, /Código: \*ML 25652\*/);
  assert.match(msg, /Pedido: 2000020020394436/);
  assert.match(msg, /1x\* Adaptador Wifi AX900/);
  assert.match(msg, /NÃO ENVIAR — devolver estoque/);
  assert.match(msg, /Estoque já voltou no sistema/);
  assert.match(msg, /Aviso impresso na Comprovante/);
  assert.deepEqual(emendadas(msg), [], 'uma ideia por linha');
  await c.tick(); await c.tick();
  assert.equal(w.notes.length, 1, 'uma vez por pedido');
  assert.equal(w.alerts.get('cancel:mercado_livre::SEMETIQ').estado, 'sem_etiqueta', 'sem etiqueta: não avisa');
});

test('sem resposta do servidor de casa em 5 min: WhatsApp sai com o código de reserva e o aviso de não impresso', async () => {
  const w = world(); const c = w.cap(); await c.tick();
  w.sales.push(mlSale('A1')); w.mlJobs.push(mlJob('A1', '48743332501'));
  w.moves.push({ channel: 'mercado_livre', id: 'A1', action: 'cancelado', bling_pedido: '11683' });
  await c.tick();
  assert.equal(w.notes.length, 0);
  w.t += ESPERA_IMPRESSAO_MS + 1000; await c.tick();
  assert.equal(w.notes.length, 1);
  assert.match(w.notes[0], /Código: \*ML 32501\*/);
  assert.match(w.notes[0], /ainda não impresso/);
});

test('pacote enviado fica de fora; Shopee pelo aviso de etiqueta; TikTok pela fila; estoque não voltou em 8 min → proposta da Estela', async () => {
  const w = world(); const c = w.cap(); await c.tick();
  w.sales.push(mlSale('ENV')); w.mlJobs.push(mlJob('ENV', '1', { shipment_status: 'shipped' }));
  w.sales.push({ channel: 'shopee', connection_id: 'primary', external_id: '2612SHOP', status: 'CANCELLED', changed_at: new Date(w.t), sale_json: JSON.stringify({ details: { items: [{ name: 'Capa', sku: 'AX900', quantity: 2 }] } }) });
  w.groupSent.add('print:shopee:primary:2612SHOP:printed');
  w.sales.push({ channel: 'tiktok', connection_id: '', external_id: '5875', status: 'CANCELLED', changed_at: new Date(w.t), sale_json: JSON.stringify({ details: { items: [{ name: 'Fone', sku: 'AX900', quantity: 1 }] } }) });
  w.ttJobs.push({ package_id: '1221', order_id: '5875', tracking_number: '642191569', summary: JSON.stringify({ trackingNumber: 'TT123456', orderSn: '5875' }), label_printed_at: new Date(w.t) });
  assert.equal((await c.tick()).novos, 2);
  assert.equal(w.alerts.get('cancel:mercado_livre::ENV').estado, 'enviado');
  w.moves.push({ channel: 'tiktok', id: '5875', action: 'cancelado', bling_pedido: '9' });
  await c.tick();
  assert.equal(w.alerts.get('cancel:tiktok::5875').estado, 'pronto');
  assert.equal(w.alerts.get('cancel:shopee:primary:2612SHOP').estado, 'esperando', 'ainda dentro dos 8 min');
  w.t += ESPERA_ESTOQUE_MS + 1000; await c.tick();
  const shopee = w.alerts.get('cancel:shopee:primary:2612SHOP');
  assert.equal(shopee.estado, 'proposta');
  const feed = (await c.feed()).avisos;
  assert.deepEqual(feed.map((a) => a.codigo_reserva).sort(), ['SM SHOP', 'TK 3456']);
  const props = await c.propostas();
  assert.equal(props.length, 1);
  const p = props[0];
  assert.equal(p.id, 'estela:cancelamento-shopee-2612SHOP');
  assert.equal(p.acao.tipo, 'devolver_estoque_cancelamento');
  assert.deepEqual(p.acao.parametros, { canal: 'shopee', conexao: 'primary', pedido: '2612SHOP', itens: [{ product_id: '4d3c754f-e628-4025-9f2a-88cce15ee27d', quantidade: 2, bling_id: '16656358114' }] });
  assert.match(p.acao.texto, /^Correção: entrada de 2x AX900 no Bling/);
  assert.match(p.resumo, /Por quê:/);
  const core = require('../services/stockProposalsCore.cjs');
  const n = core.normalizar(p);
  assert.ok(n && n.acao && n.acao.tipo === 'devolver_estoque_cancelamento', 'passa pela lista fechada');
  w.t += ESPERA_IMPRESSAO_MS + 1000; await c.tick();
  assert.ok(w.notes.some((t) => /Proposta de devolução enviada ao dono/.test(t)), 'WhatsApp diz que virou proposta');
  // aprovada → registra devolução → sai da lista e o aviso fica pronto
  await c.marcarDevolvido('shopee', '2612SHOP');
  await c.tick();
  assert.equal(w.alerts.get('cancel:shopee:primary:2612SHOP').estado, 'pronto');
  assert.equal((await c.propostas()).length, 0);
});

test('celular: aparelho preso ao pedido vira proposta para voltar a disponível; sem aparelho preso, informa que continua disponível', async () => {
  const w = world(); const c = w.cap(); await c.tick();
  w.sales.push(mlSale('CEL-A', 'CEL1')); w.mlJobs.push(mlJob('CEL-A', '48700000001'));
  w.units.push({ id: '11111111-1111-4111-8111-111111111111', product_id: '22222222-2222-4222-8222-222222222222', imei: '350000000123456', status: 'sold', order_id: 'CEL-A' });
  w.sales.push(mlSale('CEL-B', 'CEL1')); w.mlJobs.push(mlJob('CEL-B', '48700000002'));
  await c.tick();
  assert.equal(w.alerts.get('cancel:mercado_livre::CEL-A').estado, 'proposta');
  assert.equal(w.alerts.get('cancel:mercado_livre::CEL-B').estado, 'pronto');
  assert.match(JSON.parse(w.alerts.get('cancel:mercado_livre::CEL-B').estoque).linhas.join('\n'), /continua disponível no MdV/);
  const [p] = await c.propostas();
  assert.deepEqual(p.acao.parametros.itens, [{ product_id: '22222222-2222-4222-8222-222222222222', quantidade: 1, unit_id: '11111111-1111-4111-8111-111111111111' }]);
  assert.match(p.acao.texto, /IMEI final 123456 volta a disponível/);
});

test('reabrir só tira da marca da 1ª rodada; ack inválido é recusado', async () => {
  const w = world(); const c = w.cap();
  w.sales.push(mlSale('R1')); w.mlJobs.push(mlJob('R1', '48743725652'));
  await c.tick();
  assert.equal(w.alerts.get('cancel:mercado_livre::R1').estado, 'baseline');
  assert.equal(await c.reabrir('mercado_livre', '', 'R1'), true);
  w.moves.push({ channel: 'mercado_livre', id: 'R1', action: 'cancelado', bling_pedido: '1' });
  await c.tick();
  assert.equal(w.alerts.get('cancel:mercado_livre::R1').estado, 'pronto');
  assert.equal(await c.reabrir('mercado_livre', '', 'R1'), false, 'não reabre o que já foi avisado');
  await assert.rejects(c.ack({ ref: 'x; DROP' }), /ref inválida/);
});

test('mensagem e código de reserva', () => {
  assert.equal(codigoReserva({ canal: 'shopee', conexao: 'g1', codigo_base: '2612054YCHE948' }), 'SG E948');
  const m = mensagemCancelamento({ canal: 'tiktok', pedido: '5875', envio: '1221', codigo: 'TK 1569', itens: [{ nome: 'Fone', qtd: 2, sku: 'F1' }], estoque: { linhas: ['📦 Estoque já voltou no sistema.'] }, impresso: true });
  assert.match(m, /Pacote: 1221/); assert.match(m, /\*2x\* Fone/);
});

test('deploy: só acrescenta o bloco depois das propostas de estoque, uma vez', () => {
  const { patch, MARK, ANCHOR, MODULES } = require('../scripts/deploy-cancel-after-print.cjs');
  const src = `const marketplaceSalesGroupVps = x;\nconst stockProposalsVps = y;\n${ANCHOR}\nrest();`;
  const out = patch(src);
  assert.equal(out.split(MARK).length - 1, 1);
  assert.equal(patch(out), out, 'idempotente');
  assert.ok(out.indexOf("stockProposalsVps.addFonte('cancelamentos', cancelAfterPrintVps)") > out.indexOf(ANCHOR));
  assert.match(out, /notice\(text, \{ agente: 'marta' \}\)/);
  assert.throws(() => patch(src.replace(ANCHOR, '')), /âncora/);
  assert.throws(() => patch(src.replace('const stockProposalsVps = y;', '')), /stock-proposals/);
  assert.deepEqual(MODULES, ['services/marketplaceCancelAfterPrint.cjs', 'services/stockProposalsServer.cjs', 'services/stockProposalsCore.cjs']);
});

test('cancel-via-v1: etiqueta não saiu, mas a via de separação saiu (venda anunciada) → aviso de cancelamento sai igual', async () => {
  const w = world(); const c = w.cap(); await c.tick();
  w.sales.push({ channel: 'shopee', connection_id: 'primary', external_id: '261214UDFRRKGM', status: 'CANCELLED', changed_at: new Date(w.t), sale_json: JSON.stringify({ details: { items: [{ name: 'Capa', sku: 'AX900', quantity: 1 }] } }) });
  w.groupSent.add('sale:shopee:primary:261214UDFRRKGM');
  w.sales.push({ channel: 'shopee', connection_id: 'primary', external_id: 'NUNCAVIU', status: 'CANCELLED', changed_at: new Date(w.t), sale_json: '{}' });
  assert.equal((await c.tick()).novos, 1);
  const a = w.alerts.get('cancel:shopee:primary:261214UDFRRKGM');
  assert.ok(a, 'entrou no aviso');
  const info = typeof a.info === 'string' ? JSON.parse(a.info) : a.info;
  assert.equal(info.so_via, true);
  assert.match(mensagemCancelamento({ ...info, itens: [] }), /Via de separação impressa: .* \(etiqueta não saiu\)/);
  assert.equal(w.alerts.has('cancel:shopee:primary:NUNCAVIU'), false, 'sem via nem etiqueta: ainda não avisa');
});
