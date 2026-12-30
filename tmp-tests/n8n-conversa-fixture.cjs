'use strict';
// Conversa simulada com os nós reais do workflow (sem rede e sem envio): Verificar Pos Lista → Resolver → Preparar Busca → Contexto → lista/IA → Dividir.
const CAT = '8b7c4852-c195-4527-8fd7-c3cc2debda42';
const produto = (id, model, brand, ram, storage, color, price, stock) => ({ id, sku: id, model_id: model + storage, model_name: model, name: `${model} - ${color} / ${ram}GB / ${storage}GB`, brand, status: 'active',
  category_id: CAT, category: 'Smartphones', stock_quantity: stock, price_retail: price, images: [], specs: { ram: ram + 'GB', storage: storage + 'GB', color } });
const LINHAS = [
  produto('n17', 'Redmi Note 17', 'Xiaomi', 6, 128, 'Preto', 149900, 1), produto('r15p', 'Redmi 15', 'Xiaomi', 8, 256, 'Preto', 134900, 2), produto('r15r', 'Redmi 15', 'Xiaomi', 8, 256, 'Roxo', 134900, 1),
  produto('c95', 'Poco C95 Pro', 'Xiaomi', 8, 256, 'Verde', 155900, 3), produto('a07', 'A07', 'Samsung', 4, 128, 'Verde', 85000, 2), produto('a17z', 'A17', 'Samsung', 4, 128, 'Preto', 99900, 0),
  produto('c17', 'C17 Plus', 'Oukitel', 6, 256, 'Preto', 130000, 2), produto('n80', 'Note 80', 'Realme', 4, 128, 'Azul', 114900, 1), produto('m35', 'Moto G35', 'Motorola', 4, 128, 'Preto', 99900, 0),
];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
// marcas: o que a API manda em company-settings?view=bot (marcas dos celulares ativos do catálogo de teste)
function conversa(w, { meta = false, linhas = LINHAS, marcas = [...new Set(linhas.filter((p) => p.category_id === CAT && p.status === 'active').map((p) => p.brand).filter(Boolean))] } = {}) {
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
    const [pos] = await roda('Vendas - Verificar Pos Lista', { phone_brands: marcas }, d); d['Vendas - Verificar Pos Lista'] = pos;
    let r = pos, direto = false;
    if (!pos.salesPostListHandled) {
      const [res] = await roda('Resolver Acao de Conversacao', pos, d); d['Resolver Acao de Conversacao'] = res;
      if (!['listar_catalogo', 'buscar_produto'].includes(res.conversationAction)) { fala('Certo!'); return { acao: res.conversationAction, msgs: [] }; }
      const [busca] = await roda('Vendas - Preparar Busca', res, d); d['Vendas - Preparar Busca'] = busca; d['Vendas - Buscar Produtos'] = linhas;
      const [ctx] = await roda('Vendas - Contexto Produtos', taxa, d); d['Vendas - Contexto Produtos'] = ctx;
      const regra = no('Vendas - Catalogo pronto?').parameters.conditions.conditions[0].leftValue.replace(/^=\{\{|\}\}$/g, '');
      direto = new Function('$json', 'return (' + regra + ')')(ctx);
      [r] = direto ? await roda('Vendas - Catalogo sem IA', ctx, d) : await roda('Vendas - Compor Resposta IA', { output: 'Temos sim!' }, d);
    }
    const [ep] = await roda('Estado Conversa - Preparar', r, d);
    sd.salesPostList = JSON.parse(JSON.stringify({ [jid]: ep.conversationStatePersistRequest.conversationState.salesPostList })); // ida e volta pela API
    const msgs = (await roda('Dividir mensagens', ep, d)).map((m) => m.message);
    msgs.forEach(fala); sd.catalogDeliveryAcceptedV1 = { [jid]: { [messageId]: Date.now() } };
    return { acao: d['Resolver Acao de Conversacao']?.conversationIntent, direto, msgs, estado: sd.salesPostList[jid] };
  } };
}
const pede = (q) => ({ intencao: 'vendas_produtos', salesRequestKind: 'busca', salesSearchQuery: q });
const cat = { intencao: 'vendas_produtos', salesRequestKind: 'categoria', salesCategoryName: 'smartphones', salesCategoryId: CAT };
const escolhe = (i) => ({ intencao: 'vendas_produtos', salesFlowAction: 'escolher_item', salesFlowItemNumber: i });
module.exports = { CAT, produto, LINHAS, conversa, pede, cat, escolhe };
