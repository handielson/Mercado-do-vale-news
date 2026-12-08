'use strict';
// conferencia-celulares-v2 (08/12/2026, correção do dono na prévia da v1): a lista que a Estela do Estoque imprime toda segunda 08:00
// (Recife) na Epson L395 é o MESMO "Relatório para conferência" do admin (Estoque → Imprimir estoque da categoria):
// mesmo código (utils/inventoryCategoryReport.mjs: buildInventoryCategoryRows + renderInventoryCategoryReport), mesmo HTML,
// A4 paisagem, com Produto, Variação, SKU, Qtd., Serial, IMEI 1, IMEI 2, Conferido (quadrado) e "Conferido por / Data".
// Nada acrescentado nem tirado (a v1 tinha layout próprio e foi reprovada).
// - Igual ao admin, é UM relatório POR CATEGORIA (a categoria escolhida + as filhas, categorySubtreeIds de utils/categorySelectTree.ts):
//   Smartphones e Tablet (onde ficam os aparelhos). As raízes Celulares e Tablets só entram com os produtos que estão nelas mesmas:
//   as filhas delas são as de aparelho (já saem no próprio relatório) e de acessório (Suporte para Celulares, Canetas), que não são conferência de celular.
//   Categoria sem nenhuma linha não sai (no admin: "Esta categoria não possui estoque disponível para imprimir.").
// - GET /agent/monitor/estoque/celulares-conferencia                                   → JSON só com números { dia, relatorios:[{categoria, linhas, total}] } (sem IMEI)
// - GET /agent/monitor/estoque/celulares-conferencia?formato=html&categoria=Smartphones → o HTML do relatório daquela categoria
//   (o painel do CCE vira PDF paisagem no Chromium e imprime). Cabeçalho X-Total-Unidades (= "Total disponível").
// - SÓ LEITURA, mesma chave do monitor (x-agent-key, MDV_MONITOR_KEY). IMEI só vai no HTML (papel); nunca em log.
// - Mesma busca do admin: produtos de todos os status + unidades de todos os status (o relatório usa as unidades como verdade
//   e só imprime as 'available').
const path = require('node:path');

const MARK = 'conferencia-celulares-v2';
const CATEGORIAS = Object.freeze(['Smartphones', 'Tablet', 'Celulares', 'Tablets']); // ordem de impressão
const SO_PROPRIA = new Set(['Celulares', 'Tablets']); // raízes: só os produtos delas mesmas (ver acima)

function diaRecife(ms = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Recife', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
function specsDe(valor) {
  if (valor && typeof valor === 'object') return valor;
  try { return JSON.parse(String(valor || '{}')) || {}; } catch { return {}; }
}
/** categorySubtreeIds do admin (utils/categorySelectTree.ts): a categoria e todas as filhas. */
function subarvore(categorias, raizId) {
  const ids = new Set([raizId]); const pend = [raizId];
  while (pend.length) { const pai = pend.pop(); for (const c of categorias) if (c.parent_id === pai && !ids.has(c.id)) { ids.add(c.id); pend.push(c.id); } }
  return [...ids];
}

let relatorioMod = null;
async function relatorio() {
  if (!relatorioMod) relatorioMod = await import(path.join(__dirname, '..', 'utils', 'inventoryCategoryReport.mjs'));
  return relatorioMod;
}

/** Monta os relatórios do admin (um por categoria) com as linhas do banco. Puro (rota e testes). */
async function montarRelatorios(categorias, produtos, unidades, agoraMs = Date.now()) {
  const { buildInventoryCategoryRows, renderInventoryCategoryReport } = await relatorio();
  const prods = produtos.map((p) => ({ ...p, specs: specsDe(p.specs) }));
  const out = [];
  for (const nome of CATEGORIAS) {
    const cat = categorias.find((c) => c.name === nome);
    if (!cat) continue;
    const ids = SO_PROPRIA.has(nome) ? [cat.id] : subarvore(categorias, cat.id);
    const rows = buildInventoryCategoryRows(prods, unidades, ids);
    if (!rows.length) continue; // igual ao admin: "Esta categoria não possui estoque disponível para imprimir."
    const total = rows.reduce((s, r) => s + r.quantity, 0);
    // mesmas opções padrão da tela do admin (custos e preço desligados)
    const html = renderInventoryCategoryReport(rows, cat.name, new Date(agoraMs), { showPurchaseCost: false, showAverageCost: false, showSalePrice: false });
    out.push({ categoria: cat.name, linhas: rows.length, total, html });
  }
  return { dia: diaRecife(agoraMs), relatorios: out };
}

async function carregar(pool, agoraMs = Date.now()) {
  const [categorias] = await pool.query('SELECT id, name, parent_id FROM categories');
  const raizes = (categorias || []).filter((c) => CATEGORIAS.includes(c.name));
  const ids = [...new Set(raizes.flatMap((c) => (SO_PROPRIA.has(c.name) ? [c.id] : subarvore(categorias, c.id))))];
  if (!ids.length) return { dia: diaRecife(agoraMs), relatorios: [] };
  const [produtos] = await pool.query(
    `SELECT p.id, p.name, p.sku, p.category_id, p.is_parent, p.specs, p.stock_quantity, p.price_cost, p.price_retail
       FROM products p WHERE p.category_id IN (?)`, [ids]);
  const [unidades] = await pool.query(
    `SELECT u.product_id, u.status, u.serial, u.imei_1, u.imei_2, u.cost_price
       FROM units u JOIN products p ON p.id = u.product_id WHERE p.category_id IN (?)`, [ids]);
  return montarRelatorios(categorias || [], produtos || [], unidades || [], agoraMs);
}

function registerConferenciaCelularesRoutes(fastify, { pool, authorize, now = () => Date.now(), logger = console } = {}) {
  if (typeof authorize !== 'function') throw new Error(`${MARK}: authorize obrigatório`);
  fastify.get('/agent/monitor/estoque/celulares-conferencia', async (request, reply) => {
    if (!authorize(request.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      const r = await carregar(pool, now());
      reply.header('Cache-Control', 'no-store');
      if (String(request.query?.formato || '').toLowerCase() === 'html') {
        const rel = r.relatorios.find((x) => x.categoria === String(request.query?.categoria || ''));
        if (!rel) return reply.code(404).send({ error: 'Categoria sem estoque disponível ou fora da conferência.' });
        return reply.header('Content-Type', 'text/html; charset=utf-8').header('X-Total-Unidades', String(rel.total)).header('X-Linhas', String(rel.linhas)).send(rel.html);
      }
      return { dia: r.dia, relatorios: r.relatorios.map(({ categoria, linhas, total }) => ({ categoria, linhas, total })) };
    } catch (error) {
      logger?.error?.(`[${MARK}] falha: ${String(error?.message || error).slice(0, 120)}`);
      return reply.code(500).send({ error: 'Falha ao montar o relatório de conferência de celulares.' });
    }
  });
}

module.exports = { MARK, CATEGORIAS, registerConferenciaCelularesRoutes, carregar, montarRelatorios, subarvore, diaRecife };
