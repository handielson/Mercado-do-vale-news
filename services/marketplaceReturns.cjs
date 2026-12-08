'use strict';

// marketplace-returns-v1 (08/12/2026, pedido do dono): devolução de pedido de marketplace pela etiqueta.
// "Esse pedido será devolvido: como identificar quando chegar e retornar os produtos ao estoque? Pela etiqueta, com um QR
// para ler com o celular, que já abre o pedido para conferência e destinar: voltar ao estoque ou não."
// - O carimbo da etiqueta (scripts/codigo-separacao.cjs, v3) leva o QR HTTPS://MERCADODOVALE.COM.BR/D/<prefixo><pedido>;
//   o nginx manda /D/... para /admin/devolucao/<código>. Pedido antigo (sem QR): busca pelo código ("SG W7N2"), nº do
//   pedido, rastreio ou nº do envio do ML.
// - Só admin (Bearer de admin). Cada item é destinado UMA vez (UNIQUE canal+pedido+SKU): "estoque" (chegou bom) ou
//   "avariado" (não volta). Quem e quando ficam gravados; aviso curto no grupo de vendas.
// - Estoque, pelo caminho de cada canal:
//   Shopee G (loja PF, sem Bling): a saída foi lançada por SKU (shopee_g_stock_moves 'S'); a entrada fica esperando a
//     devolução (op E 'devolucao') e sai aqui (shopeeG.liberarDevolucao).
//   Mercado Livre / TikTok: cancelado depois de enviado não é mexido no Bling (marketplace_cancel_moves 'enviado'):
//     entrada avulsa no Bling pelo SKU. Cancelado antes de sair ('cancelado' / 'ja_cancelado') = o estoque já voltou.
//   Shopee MV: o próprio Bling devolve no cancelamento (integração): cancelado = já voltou; senão, entrada avulsa.
//   Avariado com estoque que já voltou = saída (baixa) no Bling. Celular (produto com aparelhos) = pela tela de aparelhos (IMEI).
const PREFIXOS = { SM: 'shopee-m', SG: 'shopee-g', ML: 'mercado-livre', TK: 'tiktok' };
const CANAL = {
  'shopee-m': { prefixo: 'SM', nome: 'Shopee MV', channel: 'shopee' },
  'shopee-g': { prefixo: 'SG', nome: 'Shopee G (PF)', channel: 'shopee' },
  'mercado-livre': { prefixo: 'ML', nome: 'Mercado Livre', channel: 'mercado_livre' },
  tiktok: { prefixo: 'TK', nome: 'TikTok Shop', channel: 'tiktok' },
};
const CANCEL = /^cancell?ed$/i;
const DIAS = 400;
const limpo = (v) => String(v ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '');
const json = (v) => { if (!v) return {}; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return {}; } };
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
// devolucao-foto-v1 (08/12/2026, pedido do dono): "cada item com a FOTO e o LINK do produto, para facilitar a identificação".
const urlFoto = (v) => { const s = String(v ?? '').trim(); return /^(https?:\/\/|\/(?!\/))/i.test(s) && s.length <= 1000 ? s : null; };
function primeiraFoto(p) {
  if (!p) return null;
  const imgs = json(p.images);
  for (const i of Array.isArray(imgs) ? imgs : []) { const u = urlFoto(typeof i === 'string' ? i : (i?.url || i?.src)); if (u) return u; }
  return urlFoto(p.image_url);
}
const linkAnuncio = {
  ml: (id) => { const m = /^MLB-?(\d+)$/i.exec(String(id ?? '').trim()); return m ? `https://produto.mercadolivre.com.br/MLB-${m[1]}` : null; },
  shopee: (shop, item) => (/^\d+$/.test(String(shop ?? '')) && /^\d+$/.test(String(item ?? '')) ? `https://shopee.com.br/product/${shop}/${item}` : null),
  tiktok: (id) => (/^\d+$/.test(String(id ?? '')) ? `https://shop.tiktok.com/view/product/${id}?region=BR&locale=pt-BR` : null),
};

/** Lê o que veio do QR/campo: { prefixo, resto } — "SG W7N2", "SG261126A8R6W7N2", "/D/SG26…", rastreio ou nº do pedido. */
function lerCodigo(q) {
  let t = String(q ?? '').trim();
  const m = /\/D\/([A-Z0-9]+)\s*$/i.exec(t); if (m) t = m[1];
  t = limpo(t);
  const p = /^(SM|SG|ML|TK)([0-9A-Z]{3,})$/.exec(t);
  return p ? { prefixo: p[1], resto: p[2], texto: t } : { prefixo: null, resto: t, texto: t };
}
function canalDaLinha(r, individuais) {
  if (r.channel === 'mercado_livre') return 'mercado-livre';
  if (r.channel === 'tiktok') return 'tiktok';
  if (r.channel === 'shopee') return individuais.has(String(r.connection_id)) ? 'shopee-g' : 'shopee-m';
  return null;
}

function createMarketplaceReturns({ pool, shopeeG = null, notify = async () => {}, logger = console, now = () => Date.now() } = {}) {
  let ready = null;
  function ensure() {
    if (!ready) ready = pool.query(`CREATE TABLE IF NOT EXISTS marketplace_returns (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, canal VARCHAR(16) NOT NULL, connection_id VARCHAR(64) NULL, pedido VARCHAR(60) NOT NULL,
      sku VARCHAR(120) NOT NULL, quantidade INT NOT NULL, destino VARCHAR(12) NOT NULL, acao_estoque VARCHAR(12) NOT NULL DEFAULT 'nenhuma',
      status VARCHAR(10) NOT NULL DEFAULT 'enviando', erro VARCHAR(300) NULL, por_id VARCHAR(64) NULL, por_nome VARCHAR(120) NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_marketplace_return (canal, pedido, sku), KEY idx_marketplace_return_at (created_at)) DEFAULT CHARSET=utf8mb4`)
      .catch((e) => { ready = null; throw e; });
    return ready;
  }
  async function individuais() {
    const [rows] = await pool.query("SELECT id, display_name FROM shopee_shop_connections WHERE seller_type = 'individual'");
    return new Map((rows || []).map((r) => [String(r.id), String(r.display_name || 'Shopee PF')]));
  }
  const COLS = 'channel, connection_id, external_id, status, occurred_at, sale_json';

  /** Até 10 pedidos que batem com o código. */
  async function acharPedidos(q) {
    const c = lerCodigo(q);
    if (c.resto.length < 4) fail(400, 'Digite pelo menos 4 letras/números do código, do pedido ou do rastreio.');
    const ind = await individuais();
    const canalPedido = c.prefixo ? PREFIXOS[c.prefixo] : null;
    const channel = canalPedido ? CANAL[canalPedido].channel : null;
    const chW = channel ? ' AND channel = ?' : '';
    const chA = channel ? [channel] : [];
    const desde = `occurred_at > NOW() - INTERVAL ${DIAS} DAY`;
    const achados = new Map();
    const juntar = (rows) => { for (const r of rows || []) achados.set(`${r.channel}|${r.external_id}`, r); };
    // 1) nº do pedido inteiro (o que vai no QR) — com e sem o prefixo
    for (const id of [...new Set([c.resto, c.texto])]) {
      const [rows] = await pool.query(`SELECT ${COLS} FROM marketplace_sales_cache WHERE external_id = ?${chW} LIMIT 5`, [id, ...chA]);
      juntar(rows);
    }
    // 2) rastreio / nº do envio do ML / pacote do TikTok (dentro do JSON da venda)
    if (!achados.size && c.resto.length >= 8) {
      const [rows] = await pool.query(`SELECT ${COLS} FROM marketplace_sales_cache WHERE ${desde}${chW} AND (
        JSON_UNQUOTE(JSON_EXTRACT(sale_json, '$.details.tracking_number')) = ? OR JSON_UNQUOTE(JSON_EXTRACT(sale_json, '$.details.shipment_id')) = ?
        OR JSON_SEARCH(JSON_EXTRACT(sale_json, '$.details.packages'), 'one', ?) IS NOT NULL) LIMIT 5`, [...chA, c.resto, c.resto, c.resto]);
      juntar(rows);
    }
    // 3) código curto: fim do pedido (Shopee, TikTok) ou fim do nº do envio (ML)
    if (!achados.size && c.resto.length <= 9) {
      const fim = `%${c.resto}`;
      const [rows] = await pool.query(`SELECT ${COLS} FROM marketplace_sales_cache WHERE ${desde}${chW} AND (external_id LIKE ?
        OR (channel = 'mercado_livre' AND CAST(JSON_UNQUOTE(JSON_EXTRACT(sale_json, '$.details.shipment_id')) AS CHAR) LIKE ?)) ORDER BY occurred_at DESC LIMIT 10`, [...chA, fim, fim]);
      juntar(rows);
    }
    const out = [];
    for (const r of achados.values()) {
      const canal = canalDaLinha(r, ind);
      if (!canal || (canalPedido && canal !== canalPedido)) continue;
      out.push({ ...r, canal, loja: canal === 'shopee-g' ? ind.get(String(r.connection_id)) : CANAL[canal].nome });
    }
    return out.slice(0, 10);
  }

  async function produtoDoSku(sku) {
    const [[p]] = await pool.query('SELECT id, name, bling_id FROM products WHERE sku = ? LIMIT 1', [sku]);
    if (!p) return null;
    const [[u]] = await pool.query('SELECT 1 AS n FROM units WHERE product_id = ? LIMIT 1', [p.id]);
    return { id: p.id, nome: p.name, blingId: p.bling_id, celular: Boolean(u) };
  }

  /** Situação do estoque de um item: fora (saiu e não voltou) | voltou | nao_saiu | celular. */
  async function situacao(venda, sku) {
    const prod = await produtoDoSku(sku);
    if (prod?.celular) return { situacao: 'celular', texto: 'Celular: confira e volte o aparelho pela tela de aparelhos (IMEI).' };
    if (venda.canal === 'shopee-g') {
      const [rows] = await pool.query('SELECT op, status FROM shopee_g_stock_moves WHERE connection_id = ? AND order_sn = ? AND sku = ?', [String(venda.connection_id), venda.external_id, sku]);
      const de = (op) => (rows || []).find((x) => x.op === op);
      if (de('E')?.status === 'ok') return { situacao: 'voltou', texto: 'O estoque já voltou (entrada no Bling).' };
      if (de('S')?.status !== 'ok') return { situacao: 'nao_saiu', texto: 'O estoque não chegou a sair deste pedido: nada a devolver.' };
      return { situacao: 'fora', texto: de('E')?.status === 'devolucao' ? 'Aguardando a devolução: o estoque volta quando você confirmar.' : 'Saiu do estoque: volta quando você confirmar.' };
    }
    const cancelado = CANCEL.test(String(venda.status || ''));
    if (venda.canal === 'shopee-m') {
      return cancelado ? { situacao: 'voltou', texto: 'Cancelado: o Bling devolve o estoque sozinho no cancelamento da Shopee MV.' }
        : { situacao: 'fora', texto: 'Saiu do estoque: volta quando você confirmar.' };
    }
    const [[mv]] = await pool.query('SELECT action FROM marketplace_cancel_moves WHERE channel = ? AND external_id = ? LIMIT 1', [CANAL[venda.canal].channel, venda.external_id]);
    if (['cancelado', 'ja_cancelado'].includes(mv?.action)) return { situacao: 'voltou', texto: 'O estoque já voltou (pedido cancelado no Bling).' };
    if (mv?.action === 'nao_no_bling') return { situacao: 'nao_saiu', texto: 'Este pedido não está no Bling: confira o estoque à mão.' };
    return { situacao: 'fora', texto: 'Saiu do estoque: volta quando você confirmar.' };
  }

  async function destinos(canal, pedido) {
    const [rows] = await pool.query(`SELECT sku, destino, acao_estoque, status, erro, por_nome, created_at, updated_at FROM marketplace_returns
      WHERE canal = ? AND pedido = ?`, [canal, pedido]);
    return new Map((rows || []).map((r) => [r.sku, r]));
  }

  /** Foto principal (a do pai se a variação não tiver), link do produto no site e link do anúncio no canal do pedido. Falha = sem foto/link. */
  async function identificar(venda, skus) {
    const out = new Map();
    if (!skus.length) return out;
    try {
      const [prods] = await pool.query('SELECT id, sku, slug, parent_id, images, image_url FROM products WHERE sku IN (?)', [skus]);
      const paiIds = [...new Set((prods || []).map((p) => String(p.parent_id || '').trim()).filter(Boolean))];
      const pais = new Map();
      if (paiIds.length) {
        const [rows] = await pool.query('SELECT id, slug, images, image_url FROM products WHERE id IN (?)', [paiIds]);
        for (const r of rows || []) pais.set(String(r.id), r);
      }
      const porSku = new Map((prods || []).map((p) => [String(p.sku), p]));
      const ids = [...new Set([...(prods || []).map((p) => String(p.id)), ...paiIds])];
      const anuncio = new Map(); // product_id -> url
      if (ids.length) {
        if (venda.canal === 'mercado-livre') {
          const [rows] = await pool.query('SELECT product_id, item_id FROM mercado_livre_products WHERE product_id IN (?)', [ids]);
          for (const r of rows || []) { const u = linkAnuncio.ml(r.item_id); if (u && !anuncio.has(String(r.product_id))) anuncio.set(String(r.product_id), u); }
        } else if (venda.canal === 'shopee-m' || venda.canal === 'shopee-g') {
          const conn = venda.canal === 'shopee-g' ? String(venda.connection_id || '') : 'primary';
          const [[loja]] = venda.canal === 'shopee-g'
            ? await pool.query('SELECT shopee_shop_id FROM shopee_shop_connections WHERE id = ? LIMIT 1', [conn])
            : await pool.query("SELECT shopee_shop_id FROM company_settings WHERE shopee_shop_id IS NOT NULL AND shopee_shop_id <> '' LIMIT 1");
          if (loja?.shopee_shop_id) {
            const [rows] = await pool.query('SELECT product_id, shopee_item_id FROM shopee_products WHERE connection_id = ? AND product_id IN (?) AND shopee_item_id IS NOT NULL', [conn, ids]);
            for (const r of rows || []) { const u = linkAnuncio.shopee(loja.shopee_shop_id, r.shopee_item_id); if (u && !anuncio.has(String(r.product_id))) anuncio.set(String(r.product_id), u); }
          }
        } else if (venda.canal === 'tiktok') {
          const [rows] = await pool.query("SELECT product_id, tiktok_product_id FROM tiktok_shop_products WHERE product_id IN (?) AND status = 'ACTIVATE'", [ids]);
          for (const r of rows || []) { const u = linkAnuncio.tiktok(r.tiktok_product_id); if (u && !anuncio.has(String(r.product_id))) anuncio.set(String(r.product_id), u); }
        }
      }
      for (const sku of skus) {
        const p = porSku.get(sku); if (!p) continue;
        const pai = pais.get(String(p.parent_id || '').trim()) || null;
        const slug = String(p.slug || '').trim() || String(pai?.slug || '').trim() || String(p.id);
        out.set(sku, { foto: primeiraFoto(p) || primeiraFoto(pai), link: `/produto/${encodeURIComponent(slug)}`,
          anuncio: anuncio.get(String(p.id)) || (pai ? anuncio.get(String(pai.id)) : null) || null });
      }
    } catch (e) { logger.warn?.('[devolucao] foto/link:', e?.message || e); }
    return out;
  }

  async function montar(venda) {
    const j = json(venda.sale_json);
    const itens = new Map();
    for (const it of j.details?.items || []) {
      const sku = txt(it.sku, 120); if (!sku) continue;
      const atual = itens.get(sku) || { sku, nome: txt(it.name, 160), variacao: txt(it.variation, 80), quantidade: 0, fotoVenda: urlFoto(it.image_url) };
      atual.quantidade += Math.max(1, Number(it.quantity || 1));
      itens.set(sku, atual);
    }
    const ds = await destinos(venda.canal, venda.external_id);
    const ident = await identificar(venda, [...itens.keys()]);
    const lista = [];
    for (const { fotoVenda, ...it } of itens.values()) {
      const d = ds.get(it.sku); const id = ident.get(it.sku);
      lista.push({ ...it, foto: id?.foto || fotoVenda || null, link: id?.link || null, anuncio: id?.anuncio || null, estoque: await situacao(venda, it.sku),
        destino: d ? { destino: d.destino, acao: d.acao_estoque, status: d.status, erro: d.erro || null, por: d.por_nome || null, em: d.updated_at || d.created_at } : null });
    }
    const pre = CANAL[venda.canal].prefixo;
    return { canal: venda.canal, canalNome: venda.loja || CANAL[venda.canal].nome, codigo: `${pre}${limpo(venda.external_id)}`, pedido: venda.external_id,
      status: txt(venda.status, 40), data: venda.occurred_at, rastreio: txt(j.details?.tracking_number, 60) || null, itens: lista };
  }

  async function buscar(q) {
    await ensure();
    const vendas = await acharPedidos(q);
    return { pedidos: await Promise.all(vendas.map(montar)) };
  }

  async function quem(admin = {}) {
    let nome = txt(admin.nome, 120);
    if (!nome && admin.customerId) {
      try { const [[c]] = await pool.query('SELECT name FROM customers WHERE id = ? LIMIT 1', [admin.customerId]); nome = txt(c?.name, 120); } catch {}
    }
    return { id: admin.customerId ? String(admin.customerId).slice(0, 64) : null, nome: nome || 'admin' };
  }

  /** { canal, pedido, sku, destino: 'estoque'|'avariado' } — uma vez por item; erro pode tentar de novo. */
  async function destinar(body = {}, admin = {}) {
    await ensure();
    const canal = String(body.canal || ''); const pedido = txt(body.pedido, 60); const sku = txt(body.sku, 120); const destino = String(body.destino || '');
    if (!CANAL[canal] || !pedido || !sku) fail(400, 'Pedido ou item inválido.');
    if (!['estoque', 'avariado'].includes(destino)) fail(400, 'Destino deve ser "estoque" (chegou bom) ou "avariado" (não volta).');
    const [venda] = (await acharPedidos(`${CANAL[canal].prefixo}${pedido}`)).filter((v) => v.canal === canal && String(v.external_id) === pedido);
    if (!venda) fail(404, 'Pedido não encontrado.');
    const pedidoMontado = await montar(venda);
    const item = pedidoMontado.itens.find((x) => x.sku === sku);
    if (!item) fail(404, 'Este item não é deste pedido.');
    if (item.destino?.status === 'ok') fail(409, `Já destinado (${item.destino.destino === 'estoque' ? 'voltou ao estoque' : 'avariado'}) por ${item.destino.por || 'admin'}.`);
    if (item.destino?.status === 'enviando') fail(409, 'Este item está sendo destinado agora. Atualize a página.');
    if (item.estoque.situacao === 'celular') fail(409, item.estoque.texto);
    const sit = item.estoque.situacao;
    const acao = destino === 'estoque' ? (sit === 'fora' ? 'entrada' : 'nenhuma') : (sit === 'fora' ? 'nenhuma' : 'saida');
    const por = await quem(admin);
    if (item.destino?.status === 'erro') {
      await pool.query("UPDATE marketplace_returns SET destino = ?, acao_estoque = ?, status = 'enviando', erro = NULL, por_id = ?, por_nome = ? WHERE canal = ? AND pedido = ? AND sku = ? AND status = 'erro'",
        [destino, acao, por.id, por.nome, canal, pedido, sku]);
    } else {
      const [ins] = await pool.query(`INSERT IGNORE INTO marketplace_returns (canal, connection_id, pedido, sku, quantidade, destino, acao_estoque, por_id, por_nome)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [canal, String(venda.connection_id || '') || null, pedido, sku, item.quantidade, destino, acao, por.id, por.nome]);
      if (!ins?.affectedRows) fail(409, 'Este item já foi destinado. Atualize a página.');
    }
    try {
      const obs = `Devolução conferida ${pedidoMontado.canalNome} pedido ${pedido}${destino === 'avariado' ? ' (avariado: baixa)' : ''} · ${por.nome}`.slice(0, 500);
      if (acao === 'entrada') {
        if (canal === 'shopee-g') {
          if (!shopeeG?.liberarDevolucao) fail(503, 'Estoque da Shopee G indisponível agora.');
          const r = await shopeeG.liberarDevolucao({ connectionId: String(venda.connection_id), orderSn: pedido, sku, quantity: item.quantidade, shopName: pedidoMontado.canalNome });
          if (r !== 'ok') fail(502, r === 'erro' ? 'O Bling recusou a entrada (veja o aviso no grupo de vendas).' : `Entrada não feita (${r}).`);
        } else {
          if (!shopeeG?.lancarBling) fail(503, 'Bling indisponível agora.');
          await shopeeG.lancarBling({ sku, quantity: item.quantidade, op: 'E', observacao: obs });
        }
      } else if (acao === 'saida') {
        if (!shopeeG?.lancarBling) fail(503, 'Bling indisponível agora.');
        await shopeeG.lancarBling({ sku, quantity: item.quantidade, op: 'S', observacao: obs });
      }
      await pool.query("UPDATE marketplace_returns SET status = 'ok', erro = NULL WHERE canal = ? AND pedido = ? AND sku = ?", [canal, pedido, sku]);
    } catch (e) {
      await pool.query("UPDATE marketplace_returns SET status = 'erro', erro = ? WHERE canal = ? AND pedido = ? AND sku = ?", [txt(e.message, 300), canal, pedido, sku]).catch(() => {});
      throw e.statusCode ? e : Object.assign(new Error(`Não consegui lançar no Bling: ${txt(e.message, 200)}`), { statusCode: 502 });
    }
    const feito = destino === 'estoque' ? (acao === 'entrada' ? '✅ Voltou ao estoque (entrada no Bling).' : '✅ Chegou bom (o estoque já tinha voltado).')
      : (acao === 'saida' ? '🗑️ Avariado: baixa no Bling (não volta a vender).' : '🗑️ Avariado: não volta ao estoque.');
    notify([`↩️ *Devolução conferida · ${pedidoMontado.canalNome}*`, `🧾 Pedido: ${pedido}`, '', `🏷️ ${item.nome || sku}`, `SKU: ${sku} · ${item.quantidade} un.`, '', feito, `👤 ${por.nome}`].join('\n'))
      .catch((e) => logger.warn?.('[devolucao] aviso no grupo:', e?.message || e));
    return { ok: true, pedido: await montar(venda) };
  }

  /** Pedidos esperando a devolução: Shopee G (op E 'devolucao') e ML/TikTok cancelados depois de enviados, ainda sem destino. */
  async function aCaminho() {
    await ensure();
    const [g] = await pool.query(`SELECT m.connection_id, m.order_sn AS pedido, m.sku, m.quantity, m.created_at FROM shopee_g_stock_moves m
      LEFT JOIN marketplace_returns r ON r.canal = 'shopee-g' AND r.pedido = m.order_sn AND r.sku = m.sku AND r.status = 'ok'
      WHERE m.op = 'E' AND m.status = 'devolucao' AND r.id IS NULL ORDER BY m.created_at DESC LIMIT 100`);
    const [o] = await pool.query(`SELECT c.channel, c.external_id AS pedido, c.created_at FROM marketplace_cancel_moves c
      WHERE c.action = 'enviado' AND c.created_at > NOW() - INTERVAL 90 DAY AND NOT EXISTS (SELECT 1 FROM marketplace_returns r
        WHERE r.pedido = c.external_id AND r.status = 'ok') ORDER BY c.created_at DESC LIMIT 100`);
    const lista = [
      ...(g || []).map((x) => ({ canal: 'shopee-g', codigo: `SG${limpo(x.pedido)}`, pedido: x.pedido, sku: x.sku, quantidade: Number(x.quantity), desde: x.created_at })),
      ...(o || []).map((x) => { const canal = x.channel === 'tiktok' ? 'tiktok' : 'mercado-livre';
        return { canal, codigo: `${CANAL[canal].prefixo}${limpo(x.pedido)}`, pedido: x.pedido, sku: null, quantidade: null, desde: x.created_at }; }),
    ];
    return { pedidos: lista.map((x) => ({ ...x, canalNome: CANAL[x.canal].nome })) };
  }

  async function recentes({ limite = 30 } = {}) {
    await ensure();
    const n = Math.min(Math.max(Number.parseInt(limite, 10) || 30, 1), 200);
    const [rows] = await pool.query(`SELECT canal, pedido, sku, quantidade, destino, acao_estoque, status, erro, por_nome, updated_at
      FROM marketplace_returns ORDER BY updated_at DESC LIMIT ?`, [n]);
    return { destinados: (rows || []).map((r) => ({ ...r, canalNome: CANAL[r.canal]?.nome || r.canal })) };
  }

  function register(fastify, { requireAdminBearerToken, getAuth = async () => ({}) }) {
    const pre = { preHandler: requireAdminBearerToken };
    const handle = (fn) => async (request, reply) => {
      try {
        reply.header('Cache-Control', 'no-store');
        return await fn(request);
      } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.('[devolucao]', error?.message || error);
        return reply.code(500).send({ error: 'Falha na devolução.' });
      }
    };
    fastify.get('/admin/devolucoes/buscar', pre, handle((r) => buscar(r.query?.q)));
    fastify.get('/admin/devolucoes/a-caminho', pre, handle(() => aCaminho()));
    fastify.get('/admin/devolucoes', pre, handle((r) => recentes(r.query || {})));
    fastify.post('/admin/devolucoes/destinar', pre, handle(async (r) => destinar(r.body || {}, await getAuth(r).catch(() => ({})))));
  }

  return { ensure, buscar, destinar, aCaminho, recentes, register, lerCodigo };
}

module.exports = { createMarketplaceReturns, lerCodigo, PREFIXOS, CANAL };
