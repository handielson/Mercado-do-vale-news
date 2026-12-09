'use strict';

// warranty-phone-context-v1 (08/12/2026, pedido do dono): "a IA deve entender o contexto da pergunta, para não enviar
// as 2 tabelas de garantias; se não entender, deve perguntar ao cliente até entender para responder certo".
// Em cima do warranty-phone-brand-v1 (v1.2.1035), nó "Vendas - Verificar Pos Lista".
// Pergunta de garantia da marca, marca com garantia de celular diferente da padrão:
//   1) a própria mensagem diz (celular/tablet/aparelho → celular; capa/carregador/cabo/película... → padrão);
//   2) produto do contexto (rascunho/opção escolhida/produto em foco, último card ou lista) → categoria do produto;
//   3) lista ativa da conversa (categoria do estado, até 2 h);
//   4) mensagens recentes do cliente (30 min);
//   5) senão pergunta "celular ou acessório?"; com a resposta, responde só a certa.
//      Resposta ambígua: pergunta de novo de outro jeito (no máximo 2 perguntas); depois chama atendente.
// Nunca manda as duas garantias. Marca com uma garantia só: igual a antes.
const MARK = 'warranty-phone-context-v1';
const PREV = 'warranty-phone-brand-v1';
const NODE = 'Vendas - Verificar Pos Lista';
const NODES = [NODE];

const TRIGGER = 'const warrantyQuestionV1 = (/\\bgaranti(?:a|as)\\b/.test(normalized)\n  || warrantyFollowupV3\n';
const TRIGGER_NEW = `// ${MARK}: resposta do cliente à pergunta "celular ou acessório?" da garantia da marca
const brandKindAskRowsV1 = recentWarrantyRowsV3.filter((row) => row?.direction === 'outbound'
  && /\\bgarantia certa da\\b/.test(normalize(row?.text || row?.message_text || ''))
  && Date.now() - Date.parse(String(row?.created_at || '')) < 15 * 60 * 1000);
const brandKindPendingV1 = /\\bgarantia certa da\\b/.test(lastOutboundWarrantyTextV3)
  && Number.isFinite(lastOutboundWarrantyAtV3)
  && Date.now() - lastOutboundWarrantyAtV3 < 10 * 60 * 1000;
const brandKindFollowupV1 = brandKindPendingV1
  && !/\\b(?:obrigad|valeu|depois|foto|fotos|imagem|preco|valor|cartao|pix|parcela|entrega|frete|localizacao|onde fica|endereco|atendente)\\b/.test(normalized);
const warrantyQuestionV1 = (/\\bgaranti(?:a|as)\\b/.test(normalized)
  || warrantyFollowupV3
  || brandKindFollowupV1
`;

const OLD_BLOCK_START = '    if (brandOnlyV1.length === 1) {\n      const phoneOnlyV1 = warrantyPhoneDaysV1(brandOnlyV1[0]);';
const OLD_BLOCK_END = "          + '[[BR]]Se me disser o modelo, confirmo a garantia dele. 😊');\n      }\n    }\n";

const NEW_BLOCK = `    // ${MARK}: marca com duas garantias → descobre pelo contexto se é celular/tablet ou acessório; nunca manda as duas
    const brandProviderV1 = (brand) => (/\\brealme\\b/.test(normV1(brand?.name)) ? 'pelo fabricante' : 'pela loja');
    const kindTextV1 = (value) => {
      const t = normV1(value);
      const phoneWords = '(?:celular(?:es)?|smartphones?|aparelhos?|telefones?|tablets?|ipads?)';
      const acc = /\\b(?:capas?|capinhas?|carregador(?:es)?|cabos?|fones?|peliculas?|acessorios?|fontes?|suportes?|relogios?|smartwatch(?:es)?|caixas? de som|adaptador(?:es)?|baterias? externas?|power ?banks?|controles?|teclados?|mouses?)\\b/.test(t);
      const phoneAny = new RegExp('\\\\b' + phoneWords + '\\\\b').test(t);
      const phoneAlone = new RegExp('\\\\b' + phoneWords + '\\\\b').test(t.replace(new RegExp('\\\\b(?:de|do|da|para|pra|pro|p)\\\\s+(?:o\\\\s+|a\\\\s+|um\\\\s+|uma\\\\s+)?' + phoneWords + '\\\\b', 'g'), ' '));
      if (acc && phoneAlone) return 'ambiguo';
      if (acc) return 'acessorio';
      if (phoneAny) return 'celular';
      return '';
    };
    let brandCatsV1 = null;
    const brandCategoriesV1 = async () => {
      if (brandCatsV1) return brandCatsV1;
      const response = await mdvFetchV1('https://api.xiaomipetrolina.com.br/categories?_t=' + Date.now(), { headers: { 'Cache-Control': 'no-cache' } });
      const list = response.ok ? await response.json() : null;
      brandCatsV1 = Array.isArray(list) ? list : [];
      return brandCatsV1;
    };
    const categoryKindV1 = async (categoryId) => {
      if (!categoryId) return '';
      const category = (await brandCategoriesV1()).find((item) => String(item.id) === String(categoryId));
      return category ? (isPhoneCategoryV1(category.name) ? 'celular' : 'acessorio') : '';
    };
    const kindAnswerV1 = (brand, kind) => {
      const phone = warrantyPhoneDaysV1(brand);
      const days = kind === 'celular' ? phone : Number(brand.warranty_days || 0);
      if (!(days > 0)) return answerV1(safeReplyV1);
      return answerV1((kind === 'celular' ? 'Os celulares e tablets ' : 'Os acessórios ') + brand.name + ' têm '
        + warrantyPeriodV1(days) + ' de garantia ' + brandProviderV1(brand) + '. 😊');
    };
    const kindAskV1 = (brand, asked) => {
      if (asked >= 2) return answerV1('Não consegui entender qual produto ' + brand.name + ' você quer saber.[[BR]]Vou pedir a um atendente que confirme a garantia certa para você. 😊');
      return answerV1(asked === 0
        ? 'Para te passar a garantia certa da ' + brand.name + ': é para celular/tablet ou para acessório (capa, carregador...)? 😊'
        : 'Só para eu acertar a garantia certa da ' + brand.name + ': o produto é um aparelho (celular ou tablet) ou um acessório, como capa, película ou carregador?');
    };
    const twoWarrantiesV1 = (brand) => {
      const phone = warrantyPhoneDaysV1(brand);
      return phone !== null && phone !== Number(brand?.warranty_days || 0);
    };
    // resposta à pergunta "celular ou acessório?"
    if (brandKindFollowupV1) {
      const askedBrandV1 = brandsV1.find((brand) => twoWarrantiesV1(brand)
        && new RegExp('\\\\bgarantia certa da ' + normV1(brand.name).replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&') + '\\\\b').test(lastOutboundWarrantyTextV3));
      if (askedBrandV1) {
        let kindV1 = kindTextV1(text);
        if (!kindV1 && directQueryV1.length >= 2) {
          const searchV1 = await mdvFetchV1('https://api.xiaomipetrolina.com.br/products?search=' + encodeURIComponent(directQueryV1) + '&status=active&compact=true&limit=30');
          const foundV1 = searchV1.ok ? await searchV1.json() : [];
          const allV1 = Array.isArray(foundV1) ? foundV1 : [];
          const exactV1 = allV1.filter((item) => normV1(item?.name) === directQueryV1 || normV1((item?.brand || '') + ' ' + (item?.name || '')) === directQueryV1);
          const kindsV1 = new Set();
          for (const item of (exactV1.length ? exactV1 : allV1)) kindsV1.add(await categoryKindV1(item?.category_id));
          if (kindsV1.size === 1 && !kindsV1.has('')) kindV1 = [...kindsV1][0];
        }
        if (kindV1 === 'celular' || kindV1 === 'acessorio') return kindAnswerV1(askedBrandV1, kindV1);
        return kindAskV1(askedBrandV1, brandKindAskRowsV1.length);
      }
    }
    // pergunta pela marca ("garantia da Samsung", "garantia do celular Samsung", "garantia da capa Samsung")
    const brandQueryV1 = directQueryV1.replace(/\\b(?:celular(?:es)?|smartphones?|aparelhos?|telefones?|tablets?|ipads?|capas?|capinhas?|carregador(?:es)?|cabos?|fones?|peliculas?|acessorios?|produtos?|para|pra|pro|um|uma|uns|umas|os|as|e|marca|loja)\\b/g, ' ').replace(/\\s+/g, ' ').trim();
    const brandCtxV1 = brandsV1.filter((brand) => normV1(brand.name) === brandQueryV1 && twoWarrantiesV1(brand));
    if (brandCtxV1.length === 1) {
      const brandV1 = brandCtxV1[0];
      let kindV1 = kindTextV1(text);
      if (!kindV1) {
        let ctxProductV1 = productV1;
        if (!ctxProductV1) {
          const focusV1 = await resolveFocusProductV1();
          if (focusV1?.row?.category_id) ctxProductV1 = focusV1.row;
          else if (focusV1?.row?.id) { const r = await mdvFetchV1('https://api.xiaomipetrolina.com.br/products/' + encodeURIComponent(focusV1.row.id)); if (r.ok) ctxProductV1 = await r.json(); }
        }
        if (ctxProductV1) kindV1 = await categoryKindV1(ctxProductV1.category_id);
      }
      if (!kindV1 && activeState?.categoryId && activeState?.ativo !== false) {
        const stateAtV1 = Date.parse(String(activeState.updatedAt || ''));
        if (!Number.isFinite(stateAtV1) || Date.now() - stateAtV1 < 2 * 3600 * 1000) kindV1 = await categoryKindV1(activeState.categoryId);
      }
      if (!kindV1) {
        const recentKindsV1 = recentV1.filter((row) => row?.direction === 'inbound'
          && Date.now() - Date.parse(String(row?.created_at || '')) < 30 * 60 * 1000)
          .slice(-6).reverse().map((row) => kindTextV1(row?.text || row?.message_text || '')).filter(Boolean);
        if (recentKindsV1[0] === 'celular' || recentKindsV1[0] === 'acessorio') kindV1 = recentKindsV1[0];
      }
      if (kindV1 === 'celular' || kindV1 === 'acessorio') return kindAnswerV1(brandV1, kindV1);
      return kindAskV1(brandV1, 0);
    }
`;

function once(text, search, replacement, label) {
  const count = text.split(search).length - 1;
  if (count !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${count}x`);
  return text.replace(search, () => replacement);
}

function patchCode(code) {
  code = String(code);
  if (code.includes(MARK)) return code;
  if (!code.includes(PREV)) throw new Error(`${MARK}: precisa do ${PREV} aplicado antes`);
  let next = once(code, TRIGGER, TRIGGER_NEW, 'gatilho da pergunta de garantia');
  const start = next.indexOf(OLD_BLOCK_START);
  if (start < 0 || next.indexOf(OLD_BLOCK_START, start + 1) >= 0) throw new Error(`${MARK}: bloco das duas garantias (v1) não encontrado 1x`);
  const end = next.indexOf(OLD_BLOCK_END, start);
  if (end < 0) throw new Error(`${MARK}: fim do bloco das duas garantias (v1) não encontrado`);
  return next.slice(0, start) + NEW_BLOCK + next.slice(end + OLD_BLOCK_END.length);
}

function patchWorkflow(workflow) {
  const out = structuredClone(workflow);
  const node = out.nodes.find((n) => n.name === NODE);
  if (!node) throw new Error(`${MARK}: nó ${NODE} não existe`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return out;
}

module.exports = { MARK, NODES, patchWorkflow, patchCode };
