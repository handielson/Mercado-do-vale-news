'use strict';

// sales-recommendation-specs-v1 (07/12/2026, proposta #209 aprovada pelo dono; caso final 9159).
// Conversa real: "Qual é o mais completo?" / "Gb, câmera, bateria" / "No geral" → o robô indicou o Poco X8 Pro
// só com memória, cor e preço, sem a câmera e a bateria que o cliente pediu. Em cima do sales-recommendation-top-v1 (v1.2.990):
//  1) "Vendas - Preparar Busca": o pedido de indicação vale também junto de critérios da ficha ("Gb, câmera, bateria", "No geral")
//     na rajada, ou quando eles chegam sozinhos logo depois de "Qual é o mais completo?" (histórico de até 15 min).
//     "qual tem a melhor câmera?" (sem pedir indicação) continua fora.
//  2) "Vendas - Contexto Produtos": o card da indicação traz a ficha do cadastro (📸 câmera/selfie, 🔋 bateria/carregamento,
//     🖥️ tela, ⚙️ chip · 5G · NFC · IP; só o que existir) e sai NUMA MENSAGEM SÓ, com os blocos separados por uma linha em branco
//     ([[BR]][[BR]], decisão do dono): indicação | aparelho + ficha | cores, PIX e 12x. Mídias e a regra da cor como no v1.2.990.
// Preço, cores, estoque e ficha vêm do catálogo na hora (rota /products?include_model_specs=true). Base: patch do Antônio Aplicador (fix-209).

const MARK = 'sales-recommendation-specs-v1';
const NODE_PREPARAR = 'Vendas - Preparar Busca';
const NODE_CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [NODE_PREPARAR, NODE_CONTEXTO];

function once(code, before, after, label) {
  const count = code.split(before).length - 1;
  if (count !== 1) throw new Error(`${label}: âncora encontrada ${count} vezes`);
  return code.replace(before, () => after);
}

const PREPARAR_BLOCK = [
  '// ' + MARK + ': indicação pedida junto com a ficha ("Qual é o mais completo?" + "Gb, câmera, bateria" + "No geral"), na rajada',
  '// ou em mensagens sozinhas logo depois do pedido (histórico de até 15 min). "qual tem a melhor câmera?" continua fora.',
  'try {',
  '  const outS209 = preparedResultFamilyLineV1[0].json;',
  "  const normS209 = (v) => String(v || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9\\s]/g, ' ').replace(/\\s+/g, ' ').trim();",
  "  const wordS209 = '(?:gb|giga|gigas|ram|memoria|memorias|armazenamento|camera|cameras|foto|fotos|bateria|baterias|tela|processador|chip|desempenho|no geral|em geral|geral|tudo|e)';",
  "  const specOnlyS209 = (t) => { const n = normS209(t); return Boolean(n) && new RegExp('^' + wordS209 + '(?: ' + wordS209 + ')*$').test(n); };",
  '  const askOnlyS209 = (t) => {',
  '    const n = normS209(t);',
  '    const ask = /\\b(?:o|a|um|uma|qual|quais|seu|teu|me (?:indica|recomenda|manda|mostra))\\s+(?:e\\s+|eh\\s+)?(?:o\\s+|a\\s+)?(?:melhor(?:zinho)?|mais (?:completo|completa|top|caro|cara|potente|avancado|avancada|forte|sofisticado)|top(?: de linha)?|topo de linha)\\b/.test(n)',
  '      || /\\b(?:mais completo|mais top|top de linha|topo de linha)\\b/.test(n);',
  '    const feature = /\\b(?:camera|cameras|foto|fotos|bateria|tela|memoria|armazenamento|preco|precos|valor|valores|custo|beneficio|barato|baratos|barata|em conta|desconto|promo|promocao|pagamento|parcela|parcelas|entrega|frete|garantia|capa|capas|capinha|pelicula|carregador|fone|fones|cabo|acessorios?|relogio|smartwatch|tablet|ipad|payjoy|aprovad[oa]|aprovacao|entrada)\\b/.test(n);',
  '    const list = /\\b(?:lista|catalogo|todos|todas|tudo|opcoes|quais (?:os |as )?(?:modelos|celulares|aparelhos))\\b/.test(n);',
  '    const neg = /\\b(?:nao|nem)\\b.{0,25}\\b(?:melhor|completo|top|caro)\\b/.test(n);',
  '    return ask && !feature && !list && !neg;',
  '  };',
  "  const linesS209 = String(rawText || '').split(/\\n+/).map((s) => s.trim()).filter(Boolean);",
  '  let hitS209 = false;',
  '  if (outS209.salesRecommendationV1 !== true && linesS209.length && !outS209.specificDeviceModelRequest && !outS209.accessoryRequest && !outS209.tabletCatalogV1',
  '    && !outS209.payjoyApprovedListV1 && !outS209.salesCheapestFirstV1 && (!outS209.productCategoryId || outS209.productCategoryId === SMARTPHONES_CATEGORY_ID)) {',
  '    if (linesS209.some(askOnlyS209) && linesS209.every((l) => askOnlyS209(l) || specOnlyS209(l))) hitS209 = true;',
  '    else if (linesS209.every(specOnlyS209)) {',
  '      const currentS209 = new Set(linesS209.map(normS209));',
  '      const rowsS209 = (Array.isArray(source.recentMessages) ? source.recentMessages : [])',
  "        .filter((row) => row && Number.isFinite(Date.parse(row.created_at || '')))",
  '        .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));',
  '      for (let i = rowsS209.length - 1; i >= 0; i -= 1) {',
  '        const row = rowsS209[i];',
  '        if (Date.now() - Date.parse(row.created_at) > 15 * 60000) break;',
  "        if (row.direction !== 'inbound') continue;",
  "        const rowText = String(row.text ?? row.message_text ?? '');",
  '        const rowLines = rowText.split(/\\n+/).map((s) => s.trim()).filter(Boolean);',
  '        if (!rowLines.length || rowLines.every((l) => currentS209.has(normS209(l)) || specOnlyS209(l))) continue;',
  '        hitS209 = rowLines.some(askOnlyS209) && rowLines.every((l) => askOnlyS209(l) || specOnlyS209(l));',
  '        break;',
  '      }',
  '    }',
  '  }',
  '  if (hitS209) {',
  "    Object.assign(outS209, { salesRecommendationV1: true, salesRecommendationSpecsV1: true, productCategoryId: SMARTPHONES_CATEGORY_ID, productSearchTerm: 'smartphones',",
  "      productSearchKind: 'categoria', explicitPhoneDeviceRequest: true });",
  '  }',
  '} catch (_) {}',
  '',
].join('\n');

const CONTEXTO_BLOCK = [
  '    // ' + MARK + ': ficha do cadastro (câmera, selfie, bateria, carregamento, tela, chip/5G/NFC/IP; só o que existir) e os blocos',
  '    // do card numa mensagem só, com uma linha em branco entre eles ([[BR]][[BR]]): indicação | aparelho + ficha | cores, PIX e 12x.',
  "    let recOutputS209 = recLinesV1.join('[[BR]]');",
  '    try {',
  "      const recRowS209 = (Array.isArray(rows) ? rows : []).find((r) => r && recIdsV1.has(String(r.id)) && r.specs && typeof r.specs === 'object');",
  '      const sp = (recRowS209 && recRowS209.specs) || {};',
  "      const numS209 = (v) => { const m = String(v ?? '').match(/\\d+(?:[.,]\\d+)?/); return m ? m[0].replace('.', ',') : ''; };",
  "      const txtS209 = (v) => String(v ?? '').trim();",
  '      const specLinesS209 = [];',
  '      const camS209 = numS209(sp.cam_principal_mpx ?? sp.camera_principal_mpx ?? sp.camera_mpx);',
  '      const selfieS209 = numS209(sp.cam_selfie_mpx ?? sp.camera_selfie_mpx);',
  "      if (camS209) specLinesS209.push('📸 Câmera ' + camS209 + ' MP' + (selfieS209 ? ' / Selfie ' + selfieS209 + ' MP' : ''));",
  "      else if (selfieS209) specLinesS209.push('📸 Selfie ' + selfieS209 + ' MP');",
  '      const batS209 = numS209(sp.battery_mah ?? sp.bateria_mah);',
  "      const chargeS209 = txtS209(sp.carregamento).split(';')[0].trim();",
  "      if (batS209) specLinesS209.push('🔋 Bateria ' + batS209 + ' mAh' + (chargeS209 ? ', carregamento ' + chargeS209 : ''));",
  "      const telaS209 = [numS209(sp.display) ? numS209(sp.display) + '\"' : '', txtS209(sp.tipo_de_display), numS209(sp.celular_fps_display) ? numS209(sp.celular_fps_display) + 'Hz' : ''].filter(Boolean);",
  "      if (telaS209.length) specLinesS209.push('🖥️ Tela ' + telaS209.join(' '));",
  '      const chipS209 = txtS209(sp.chipset);',
  "      const redeS209 = txtS209(sp.rede_operadora || sp._price_group_network).toUpperCase();",
  "      const ipS209 = (txtS209(sp.resistencia).match(/\\bIP\\d{2}\\b/i) || [''])[0].toUpperCase();",
  "      const techS209 = [chipS209 ? 'Chip ' + chipS209 : '', /^[45]G$/.test(redeS209) ? redeS209 : '', /^sim$/i.test(txtS209(sp.nfc)) ? 'NFC' : '', ipS209].filter(Boolean);",
  "      if (chipS209) specLinesS209.push('⚙️ ' + techS209.join(' · '));",
  "      recOutputS209 = [recLinesV1[0], [recTitleV1, ...specLinesS209].join('[[BR]]'), recLinesV1.slice(2).join('[[BR]]')].filter(Boolean).join('[[BR]][[BR]]');",
  "      recResultV1.salesRecommendationSpecLinesV1 = specLinesS209;",
  '    } catch (_) {}',
  '',
].join('\n');

function patchPreparar(code) {
  if (code.includes(MARK)) return code;
  return once(code, '\nreturn preparedResultFamilyLineV1;', '\n' + PREPARAR_BLOCK + 'return preparedResultFamilyLineV1;', 'fim do Preparar Busca');
}

function patchContexto(code) {
  if (code.includes(MARK)) return code;
  const anchor = "    Object.assign(recResultV1, {\n      deterministicCatalogOutput: recLinesV1.join('[[BR]]'),";
  return once(code, anchor,
    CONTEXTO_BLOCK + "    Object.assign(recResultV1, {\n      deterministicCatalogOutput: recOutputS209, // " + MARK,
    'card da indicação');
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const find = (name) => {
    const node = next.nodes.find((item) => item.name === name);
    if (!node?.parameters?.jsCode) throw new Error(`Code node ausente: ${name}`);
    return node;
  };
  const preparar = find(NODE_PREPARAR);
  preparar.parameters.jsCode = patchPreparar(preparar.parameters.jsCode);
  const contexto = find(NODE_CONTEXTO);
  contexto.parameters.jsCode = patchContexto(contexto.parameters.jsCode);
  return next;
}

module.exports = { patchWorkflow, NODES, MARK };
