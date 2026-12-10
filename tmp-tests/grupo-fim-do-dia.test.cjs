'use strict';
// grupo-fim-do-dia-v1 (09/12/2026): o que não depende de aprovação sai no fim do dia; o resumo do dia fica.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGrupoLimpeza, resumoDoDia, agenteETitulo } = require('../services/grupoLimpeza.cjs');
const { sendWithDivisor, setGroupSentHook } = require('../services/marketplaceSalesGroup.cjs');

const G = '120363000000000009@g.us';
function fakePool(rows = []) {
  const sqls = []; const daily = new Map();
  return { sqls, rows, daily, async query(sql, p = []) {
    sqls.push(sql);
    if (/^\s*(CREATE|ALTER)/.test(sql)) return [[]];
    if (/INSERT IGNORE INTO agent_group_cleanup/.test(sql)) { rows.push({ id: rows.length + 1, group_jid: p[0], wa_message_id: p[1], from_me: 1, tipo: p[4], nums: p[5], agente: p[6], titulo: p[7], estado: 'aguarda' }); return [{}]; }
    if (/SELECT resumo_ok FROM agent_group_daily/.test(sql)) return [[daily.get(`${p[0]}|${p[1]}`)].filter(Boolean)];
    if (/FROM agent_group_cleanup\s+WHERE group_jid = \?/.test(sql)) return [rows.filter((r) => r.group_jid === p[0])];
    if (/SET estado = 'apagada'/.test(sql)) { rows.find((r) => r.id === p[0]).estado = 'apagada'; return [{}]; }
    if (/INSERT INTO agent_group_daily/.test(sql)) { daily.set(`${p[0]}|${p[1]}`, { resumo_ok: p[4] }); return [{}]; }
    return [[]];
  } };
}
const evo = { url: 'https://e', key: 'k', instance: 'bot' };

test('registrarEnvio: com proposta = aviso (espera a decisão); sem proposta = dia; resumo nunca é registrado', async () => {
  const pool = fakePool();
  const l = createGrupoLimpeza({ pool, evolution: evo, fetchImpl: async () => ({ ok: true }) });
  await l.registrarEnvio({ grupo: G, id: 'A1', texto: '🔔 *Alice dos Alertas*\n\nNova proposta #305: kit', divisorId: 'D1' });
  await l.registrarEnvio({ grupo: G, id: 'B1', texto: '🛒 *Marta dos Marketplaces*\n\n🛍️ Venda nova · Shopee' });
  await l.registrarEnvio({ grupo: G, id: 'C1', texto: '📋 *Resumo do dia 09/12*\nx' });
  await l.registrarEnvio({ grupo: G, id: 'C2', texto: '🌙 *Rosa do Resumo*\n\nHoje…' });
  assert.deepEqual(pool.rows.map((r) => [r.wa_message_id, r.tipo, r.nums]), [['A1', 'aviso', '305'], ['D1', 'divisor', '305'], ['B1', 'dia', '']]);
  assert.equal(pool.rows[2].agente, '🛒 Marta dos Marketplaces');
});

test('limpar (proposta decidida) nunca pega os avisos do dia', async () => {
  const pool = fakePool();
  const l = createGrupoLimpeza({ pool, evolution: evo, fetchImpl: async () => ({ ok: true }) });
  await l.limpar({ decididas: [1] });
  assert.ok(pool.sqls.some((s) => /tipo <> 'dia'/.test(s)));
});

test('fimDoDia: apaga só os do dia, manda o resumo (que fica) e não repete no mesmo dia', async () => {
  const pool = fakePool();
  const apagados = [];
  const l = createGrupoLimpeza({ pool, evolution: evo, fetchImpl: async (url, o) => { apagados.push(JSON.parse(o.body).id); return { ok: true }; } });
  await l.registrarEnvio({ grupo: G, id: 'A1', texto: '🔔 *Alice dos Alertas*\n\nNova proposta #305: kit' });
  await l.registrarEnvio({ grupo: G, id: 'B1', texto: '🛒 *Marta dos Marketplaces*\n\n🛍️ Venda nova · Shopee', divisorId: 'B2' });
  const enviados = [];
  const sim = await l.fimDoDia({ grupos: [{ jid: G, nome: '🎁 Kits e Combos MdV' }], simular: true, sendGroup: async () => {} });
  assert.equal(sim.grupos[0].apagaria, 2);
  assert.deepEqual(apagados, []);
  const r = await l.fimDoDia({ grupos: [{ jid: G, nome: '🎁 Kits e Combos MdV' }], pausaMs: 0, sendGroup: async (j, t) => enviados.push(t) });
  assert.deepEqual(apagados, ['B1', 'B2']); // a proposta #305 continua (depende de aprovação)
  assert.equal(r.grupos[0].resumo, true);
  assert.match(enviados[0], /^📋 \*Resumo do dia /);
  assert.match(enviados[0], /⏳ Esperando você: 1\n#305/);
  const de_novo = await l.fimDoDia({ grupos: [{ jid: G, nome: 'x' }], pausaMs: 0, sendGroup: async (j, t) => enviados.push(t) });
  assert.equal(de_novo.grupos[0].pulado, 'já feito hoje');
  assert.equal(enviados.length, 1);
});

test('resumo do dia: uma ideia por linha, agrupado por agente e assunto', () => {
  const t = resumoDoDia({ nomeGrupo: '🛒 Marketplaces MdV', dia: '09/12', linhas: [
    { tipo: 'dia', agente: '🛒 Marta', titulo: '🛍️ Venda nova · Shopee #12 R$ 45,00' }, { tipo: 'dia', agente: '🛒 Marta', titulo: '🛍️ Venda nova · Shopee #13 R$ 9,90' }] });
  assert.equal(t, ['📋 *Resumo do dia 09/12*', '🛒 Marketplaces MdV', '', '*Avisos do dia*', '• 🛒 Marta: 2', '   – 🛍️ Venda nova · Shopee: 2', '', 'Os avisos do dia foram apagados.', 'Este resumo fica.'].join('\n'));
  assert.deepEqual(agenteETitulo('sem cabeçalho'), { agente: 'Outros', titulo: 'sem cabeçalho' });
});

test('sendWithDivisor avisa o gancho com o id do aviso e do divisor (Response do fetch ou {id})', async () => {
  const vistos = [];
  setGroupSentHook(async (x) => vistos.push(x));
  try {
    let n = 0;
    const resp = (id) => ({ ok: true, clone() { return { json: async () => ({ key: { id } }) }; } });
    await sendWithDivisor(async () => (++n === 1 ? resp('M1') : { ok: true, id: 'M2' }), G, 'aviso', { divisorDelayMs: 0 });
    assert.deepEqual(vistos, [{ grupo: G, id: 'M1', texto: 'aviso', divisorId: 'M2' }]);
  } finally { setGroupSentHook(null); }
});

test('grupo-resultado-fica-v1: resultado com link do anúncio publicado não é registrado (fica no grupo)', async () => {
  const { createGrupoLimpeza, RE_RESULTADO_FICA } = require('../services/grupoLimpeza.cjs');
  assert.ok(RE_RESULTADO_FICA.test('📣 Anúncio #12 publicado no ML: Capa\n🔗 Clássico · R$ 39,90: https://produto.mercadolivre.com.br/MLB-123'));
  assert.ok(RE_RESULTADO_FICA.test('🛍️ #356 na Shopee: Película\n✅ Shopee MV: item 1\n🔗 https://shopee.com.br/product/9/1'));
  assert.ok(!RE_RESULTADO_FICA.test('Evolution API: Fora https://shopee.com.br/x'));
  const sqls = [];
  const g = createGrupoLimpeza({ pool: { query: async (sql) => { sqls.push(sql); return [[]]; } }, logger: { warn() {} } });
  const r = await g.registrarEnvio({ grupo: 'g@g.us', id: 'X1', texto: '🛍️ #356 na Shopee: Película\n🔗 Shopee MV: https://shopee.com.br/product/9/1' });
  assert.equal(r, false);
  assert.ok(!sqls.some((s) => /INSERT/i.test(s)));
});

test('msg-numero-v1: envio ao grupo ganha "🔢 Nº n" no fim (com numerador); sem numerador, igual', async () => {
  const { sendWithDivisor, setMessageNumberer } = require('../services/marketplaceSalesGroup.cjs');
  const enviados = [];
  const post = async (jid, t) => { enviados.push(t); return { ok: true, key: { id: 'X' } }; };
  setMessageNumberer(async () => 1234);
  await sendWithDivisor(post, 'g@g.us', '📦 *Estela do Estoque*\nAviso', { divisorDelayMs: 0, logger: { warn() {} } });
  assert.equal(enviados[0], '📦 *Estela do Estoque*\nAviso\n\n🔢 Nº 1234');
  setMessageNumberer(null);
  await sendWithDivisor(post, 'g@g.us', 'Outro', { divisorDelayMs: 0, logger: { warn() {} } });
  assert.equal(enviados[2], 'Outro');
});
