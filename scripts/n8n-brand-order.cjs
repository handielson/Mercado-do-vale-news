'use strict';
// brand-order-v1 (13/12/2026, dono: "Samsung como a primeira e manter o restante" + "devemos ter uma única fonte"):
// a ordem das marcas da lista do WhatsApp sai da ordem única do MdV (GET /public/brand-order, Admin > Marcas), guardada
// na memória do fluxo (relida a cada 10 min, em segundo plano); sem nada guardado, o padrão (Samsung, Xiaomi, POCO, Apple,
// Motorola, Realme, Infinix). Marca fora da lista vai depois, na ordem antiga.
const MARK = 'brand-order-v1';
const NODE_CONTEXTO = 'Vendas - Contexto Produtos';
const NODES = [NODE_CONTEXTO];
const BEFORE = '// first-contact-cordiality-v227\nconst quoteBrandGroupV227 = (product) => {';
const AFTER = [
  '// ' + MARK + ': ordem única das marcas (MdV, Admin > Marcas)',
  "const brandOrderPadraoV1 = ['Samsung', 'Xiaomi', 'POCO', 'Apple', 'Motorola', 'Realme', 'Infinix'];",
  // sem await (o nó roda também nos testes do robô): usa o que está guardado e atualiza em segundo plano
  'const brandOrderV1 = (() => {',
  "  let sd = null; try { sd = $getWorkflowStaticData('global'); } catch {}",
  '  const c = sd && sd.brandOrderV1;',
  '  const velho = !c || Date.now() - Number(c.em || 0) > 10 * 60 * 1000;',
  "  if (velho && sd && typeof helpers !== 'undefined' && helpers && typeof helpers.httpRequest === 'function') {",
  "    try { Promise.resolve(helpers.httpRequest({ url: 'https://api.xiaomipetrolina.com.br/public/brand-order', method: 'GET', json: true, timeout: 4000 }))",
  '      .then((r) => { const m = Array.isArray(r && r.marcas) && r.marcas.length ? r.marcas.map(String) : null; if (m) sd.brandOrderV1 = { em: Date.now(), marcas: m }; }).catch(() => {}); } catch {}',
  '  }',
  '  return (c && Array.isArray(c.marcas) && c.marcas.length && c.marcas) || brandOrderPadraoV1;',
  '})();',
  'const brandOrderKeyV1 = (s) => {',
  "  const n = normalize(s);",
  "  if (/\\bpoco\\b/.test(n)) return 'poco';",
  "  if (/\\b(?:xiaomi|redmi)\\b/.test(n)) return 'xiaomi';",
  "  if (/\\b(?:apple|iphone)\\b/.test(n)) return 'apple';",
  "  if (/\\b(?:samsung|galaxy)\\b/.test(n)) return 'samsung';",
  "  if (/\\b(?:motorola|moto)\\b/.test(n)) return 'motorola';",
  "  return n.replace(/[^a-z0-9]+/g, ' ').trim();",
  '};',
  'const brandOrderRankV1 = (label, rankAntigo) => { const i = brandOrderV1.findIndex((m) => brandOrderKeyV1(m) === brandOrderKeyV1(label)); return i < 0 ? 100 + Number(rankAntigo || 50) : i; };',
  'const quoteBrandGroupV227 = (product) => { const g = quoteBrandGroupBaseV1(product); return { label: g.label, rank: brandOrderRankV1(g.label, g.rank) }; };',
  '// first-contact-cordiality-v227 (a regra antiga do rótulo; a posição sai da ordem única acima)',
  'const quoteBrandGroupBaseV1 = (product) => {',
].join('\n');

function once(code, before, after, label) {
  const count = code.split(before).length - 1;
  if (count !== 1) throw new Error(`${label}: âncora encontrada ${count} vezes`);
  return code.replace(before, () => after);
}
function patchContexto(code) {
  if (code.includes(MARK)) return code;
  if (!/\bconst normalize\b|\bnormalize\s*=/.test(code)) throw new Error('Contexto: sem normalize');
  return once(code, BEFORE, AFTER, 'Contexto (ordem das marcas)');
}
function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const n = next.nodes.find((x) => x.name === NODE_CONTEXTO); if (!n) throw new Error(`Nó ${NODE_CONTEXTO} não existe`);
  n.parameters.jsCode = patchContexto(n.parameters.jsCode);
  return next;
}
module.exports = { MARK, NODES, NODE_CONTEXTO, patchWorkflow, patchContexto };
