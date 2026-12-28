'use strict';
// descricao-auto-v1 (dono, 28/12/2026, card "descrição curta ou do fornecedor: clique em Ajustar descrição": "não precisa de minha
// intervenção, já faça automático em todos"). Causa: a Débora só via o que passava pela Entrada ou pelo botão; e o kit só era montado
// quando a Débora escrevia uma peça, nunca quando o kit nascia. Agora a descrição curta entra sozinha, pelo estado do cadastro:
// - kit/combo: montado das descrições das peças, sem IA; pai de família de kits: igual, sem a cor;
// - variação que herda do pai (regra do site, _inherit_parent_description): vale a do pai; quem entra na fila é o pai;
// - o resto: fila da Débora (tabela mdv_descricao_auto), sem mexer em entrada_conferencias (lá o produto viraria "novo" e furaria a
//   fila dos marketplaces). Não conseguiu = tenta de novo sozinha em 7 dias, sem pedir nada ao dono. Só o MdV muda, nunca o preço.
const { brandWarrantySql } = require('./brandWarranty.cjs');
const MARK = 'descricao-auto-v1';
const MINIMO = 200;
const semHtml = (h) => String(h || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const curta = (h) => semHtml(h).length < MINIMO;
const semCor = (n) => String(n || '').replace(/\s*[·,|-]?\s*\bcor\s*:.*$/i, '').trim();
/** "A17 - AXXX0001" → "A17": o código não entra no texto. */
function semSku(nome, sku) {
  const n = String(nome || '').trim(); const k = String(sku || '').trim();
  return k && n.toUpperCase().endsWith(k.toUpperCase()) ? n.slice(0, -k.length).replace(/[\s·|-]+$/, '').trim() || n : n;
}
const ehServico = (p) => /mensalidade/i.test(String(p?.categoria || ''));
function herda(p) {
  if (!p?.parent_id) return false;
  let s = p.specs; if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = {}; } }
  return s?._inherit_parent_description !== false;
}
/** A descrição que o cliente vê (mesma regra de resolveStorefrontDescription). */
const efetiva = (p, descPai) => (herda(p) && String(descPai || '').trim() ? descPai : p?.description) || '';

/** Ficha comum das variações (celular: o pai quase não tem ficha). Só o que é igual em todas; cor, RAM e armazenamento são da variação. Pura. */
const DA_VARIACAO = /^(cor|color|colou?r_?\w*|ram|storage|armazenamento|memoria|condition|condicao|unit|version|versao|ean|sku|_.*|mercado_livre|shopee|tiktok)$/i;
function fichaComum(filhos = []) {
  const ls = filhos.map((x) => { if (x && typeof x === 'object') return x; try { return JSON.parse(x || '{}') || {}; } catch { return {}; } });
  const cheio = (v) => ['string', 'number', 'boolean'].includes(typeof v) && String(v).trim() !== '';
  const out = {};
  for (const k of new Set(ls.flatMap((x) => Object.keys(x)))) {
    if (DA_VARIACAO.test(k)) continue;
    const vs = ls.map((x) => x[k]).filter(cheio);
    if (vs.length && vs.every((v) => String(v).trim().toLowerCase() === String(vs[0]).trim().toLowerCase())) out[k] = vs[0];
  }
  return out;
}

function criarDescricaoAuto({ pool, logger = console, montar }) {
  const q = async (sql, v = []) => (await pool.query(sql, v))[0];
  let pronto = null;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_descricao_auto (product_id CHAR(36) NOT NULL PRIMARY KEY, estado VARCHAR(12) NOT NULL,
      nota VARCHAR(160) NULL, antes MEDIUMTEXT NULL, tentativas INT NOT NULL DEFAULT 1, proxima DATETIME NULL, em DATETIME NOT NULL)
      DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));
  async function registrar(id, estado, nota, antes = null) {
    await ensure();
    await q(`INSERT INTO mdv_descricao_auto (product_id, estado, nota, antes, proxima, em) VALUES (?, ?, ?, ?, ${estado === 'pulada' ? 'NOW() + INTERVAL 7 DAY' : 'NULL'}, NOW())
      ON DUPLICATE KEY UPDATE estado = VALUES(estado), nota = VALUES(nota), antes = COALESCE(antes, VALUES(antes)), tentativas = tentativas + 1, proxima = VALUES(proxima), em = VALUES(em)`,
    [id, estado, String(nota || '').slice(0, 160) || null, antes]);
  }
  /** Peças de um kit com a descrição que vale (a da peça; curta = a do pai dela). */
  const pecas = (kitId) => q(`SELECT pc.quantity, p.name, p.description, pp.description AS desc_pai FROM product_combos pc JOIN products p ON p.id = pc.child_product_id
    LEFT JOIN products pp ON pp.id = p.parent_id WHERE pc.combo_product_id = ? AND COALESCE(pc.component_type, 'fixed') = 'fixed' ORDER BY pc.created_at, p.name`, [kitId]);
  const comDescricao = (itens) => itens.map((i) => ({ ...i, description: curta(i.description) && !curta(i.desc_pai) ? i.desc_pai : i.description }));

  async function curtos() {
    return (await q(`SELECT p.id, p.sku, p.name, p.description, p.parent_id, p.specs, p.stock_quantity, c.name AS categoria, pp.description AS desc_pai, pp.status AS status_pai,
        (SELECT COUNT(*) FROM product_combos pc WHERE pc.combo_product_id = p.id) AS pecas,
        (SELECT pc2.combo_product_id FROM products f JOIN product_combos pc2 ON pc2.combo_product_id = f.id WHERE f.parent_id = p.id AND f.status = 'active' ORDER BY f.sku LIMIT 1) AS kit_filho,
        (SELECT COALESCE(SUM(f2.stock_quantity), 0) FROM products f2 WHERE f2.parent_id = p.id AND f2.status = 'active') AS estoque_filhos
      FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN products pp ON pp.id = p.parent_id
      WHERE p.status = 'active' AND CHAR_LENGTH(COALESCE(p.description, '')) < 3000`)).filter((p) => curta(p.description));
  }
  let montando = false;
  /** Kits e pais de kits com descrição curta: monta das peças. Falta uma peça boa = espera a Débora escrever a peça. */
  async function montarKits() {
    if (montando) return { pulou: true }; montando = true;
    const r = { feitos: [], esperando: [] };
    try {
      for (const k of (await curtos()).filter((p) => Number(p.pecas) > 0 || p.kit_filho)) {
        try {
          const proprio = Number(k.pecas) > 0;
          const itens = comDescricao(await pecas(proprio ? k.id : k.kit_filho));
          if (!itens.length || itens.some((i) => curta(i.description))) { r.esperando.push(k.sku); continue; }
          const html = montar(proprio ? itens : itens.map((i) => ({ ...i, name: semCor(i.name) })));
          if (!html || curta(html)) { r.esperando.push(k.sku); continue; }
          await registrar(k.id, 'feita', 'montada das peças do kit', String(k.description || ''));
          await q('UPDATE products SET description = ? WHERE id = ?', [html, k.id]);
          r.feitos.push(k.sku);
        } catch (e) { logger.error?.(`[${MARK}] kit ${k.sku}: ${e?.message || e}`); r.esperando.push(k.sku); }
      }
      if (r.feitos.length) logger.info?.(`[${MARK}] kits montados: ${r.feitos.length}; esperando peça: ${r.esperando.length}`);
      return r;
    } finally { montando = false; }
  }
  /** Fila da Débora, com estoque primeiro. */
  async function fila() {
    await ensure();
    const espera = new Set((await q("SELECT product_id FROM mdv_descricao_auto WHERE proxima > NOW()")).map((x) => String(x.product_id)));
    const naEntrada = new Set((await q('SELECT product_id FROM entrada_conferencias WHERE product_id IS NOT NULL AND descricao_mdv_em IS NULL AND criado_em > NOW() - INTERVAL 3 DAY')).map((x) => String(x.product_id)));
    const tem = (p) => (Number(p.stock_quantity) > 0 || Number(p.estoque_filhos) > 0 ? 1 : 0);
    // variação que herda espera o pai; só entra se o pai estiver inativo
    return (await curtos()).filter((p) => !Number(p.pecas) && !p.kit_filho && !ehServico(p) && !(herda(p) && p.status_pai !== 'inactive') && !espera.has(String(p.id)) && !naEntrada.has(String(p.id)))
      .sort((a, b) => tem(b) - tem(a) || String(a.sku).localeCompare(String(b.sku)));
  }
  async function pendentes(limite = 5) {
    const f = await fila(); const ids = f.slice(0, Math.min(20, Math.max(0, limite))).map((p) => String(p.id));
    if (!ids.length) return { itens: [], fila: f.length };
    const rows = await q(`SELECT p.id, p.sku, p.name, p.description, p.ean, p.weight_kg, b.name AS marca, cat.name AS categoria,
        CASE p.warranty_type WHEN 'brand' THEN ${brandWarrantySql('p')} WHEN 'category' THEN (SELECT c.warranty_days FROM categories c WHERE c.id = p.category_id LIMIT 1) END AS garantia
      FROM products p LEFT JOIN brands b ON b.id = p.brand_id LEFT JOIN categories cat ON cat.id = p.category_id WHERE p.id IN (${ids.map(() => '?').join(',')})`, ids);
    const por = new Map(rows.map((r) => [String(r.id), r]));
    const filhos = await q(`SELECT parent_id, specs FROM products WHERE status = 'active' AND parent_id IN (${ids.map(() => '?').join(',')})`, ids);
    const ficha = (id) => fichaComum(filhos.filter((f) => String(f.parent_id) === id).map((f) => f.specs));
    return { fila: f.length, itens: ids.map((id) => por.get(id)).filter(Boolean).map((r) => ({ auto: true, conferenciaId: null, productId: String(r.id), sku: String(r.sku || ''), nome: semSku(r.name, r.sku).slice(0, 300),
      marca: r.marca || null, categoria: r.categoria || null, ean: r.ean || null, pesoKg: r.weight_kg == null ? null : Number(r.weight_kg),
      garantiaDias: r.garantia == null ? null : Number(r.garantia), fichaFilhos: ficha(String(r.id)), descricaoAtual: String(r.description || '').slice(0, 12000) })) };
  }
  /** Grava o texto da Débora (já conferido por quem chama). Só troca se a descrição ainda estiver curta. */
  async function gravar({ productId, html, nota }) {
    const [p] = await q('SELECT description FROM products WHERE id = ? LIMIT 1', [productId]);
    if (!p) throw Object.assign(new Error('Produto não encontrado.'), { statusCode: 404 });
    if (!curta(p.description)) return { ok: true, jaFeita: true };
    await registrar(productId, 'feita', nota, String(p.description || ''));
    await q('UPDATE products SET description = ? WHERE id = ?', [html, productId]);
    try { await montarKits(); } catch (e) { logger.error?.(`[${MARK}] ${e?.message || e}`); }
    return { ok: true };
  }
  /** Para o card: descrição que vale e a situação na fila, por produto. */
  async function situacao(ids) {
    await ensure();
    if (!ids.length) return new Map();
    const ph = ids.map(() => '?').join(',');
    const ps = await q(`SELECT p.id, p.parent_id, p.specs, p.description, pp.description AS desc_pai, c.name AS categoria FROM products p
      LEFT JOIN products pp ON pp.id = p.parent_id LEFT JOIN categories c ON c.id = p.category_id WHERE p.id IN (${ph})`, ids);
    const alvo = ps.map((p) => (herda(p) ? String(p.parent_id) : String(p.id)));
    const regs = alvo.length ? await q(`SELECT product_id, estado, nota, proxima FROM mdv_descricao_auto WHERE product_id IN (${alvo.map(() => '?').join(',')})`, alvo) : [];
    const por = new Map(regs.map((r) => [String(r.product_id), r]));
    return new Map(ps.map((p, i) => [String(p.id), { descricao: efetiva(p, p.desc_pai), doPai: herda(p) && !!String(p.desc_pai || '').trim(), servico: ehServico(p), reg: por.get(alvo[i]) || null }]));
  }
  return { ensure, curtos, montarKits, fila, pendentes, gravar, situacao, pular: (id, motivo) => registrar(id, 'pulada', motivo) };
}
/** Passo "Descrição" do card quando ela está curta. Pura (testada). */
function passoCurta(s) {
  if (s?.servico) return ['ok', 'serviço: não precisa de descrição'];
  if (s?.reg?.estado === 'pulada') {
    const d = s.reg.proxima ? new Date(s.reg.proxima) : null;
    const quando = d && !Number.isNaN(d.getTime()) ? ` em ${d.toLocaleDateString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit' })}` : '';
    return ['fazendo', `a Débora tenta de novo sozinha${quando}`, String(s.reg.nota || '')];
  }
  return ['fazendo', 'na fila: a Débora ajusta sozinha, não precisa clicar'];
}
module.exports = { MARK, MINIMO, curta, semCor, semSku, fichaComum, herda, efetiva, passoCurta, criarDescricaoAuto };
