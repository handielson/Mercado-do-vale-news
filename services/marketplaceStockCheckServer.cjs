'use strict';
// marketplace-stock-check-v1 (02/12/2026): "Miguel do Mercado" — confere o estoque publicado nos anúncios.
// Fase 1: só ENXERGA e PROPÕE. Nada aqui muda estoque em marketplace, no MdV ou no Bling.
// - Lê as APIs SÓ para leitura, devagar e em lotes: Shopee (get_item_list/get_item_base_info de 50 em 50 e
//   get_model_list só de anúncio com variação), Mercado Livre (um anúncio por vez: a consulta em lote foi desativada
//   pelo ML para este app) e TikTok Shop (um produto por vez). Pausa entre chamadas e espera longa no limite da Shopee.
// - Rodada completa a cada 6 h (configurável). Cada divergência de número é relida uma vez (~90 s depois) antes de
//   virar problema, para não acusar venda que estava no meio do caminho. Saldo do Bling em cache de 1 h.
// - Filas de envio de estoque conferidas a cada 30 min (só banco).
// - Avisos no grupo dos marketplaces (o mesmo da Marta, pela infraestrutura do marketplaceSalesGroup.cjs):
//   primeira rodada = um único resumo; depois, mensagem curta só com novidade; e um resumo por dia.
// - Grava só nas tabelas próprias: marketplace_stock_check_config/_findings/_runs.
// marketplace-stock-autofix-v1 (04/12/2026):
// - As lojas Shopee saem do banco (shopee_shop_connections conectadas + a MV): loja nova entra sozinha, com o nome cadastrado.
// - Anúncio sem ligação com SKU: procura o SKU no MdV (só para a proposta) e o saldo no Bling (leitura, setBlingSkuReader).
// - Depois de cada rodada chama os ouvintes de onRunDone com os achados confirmados. A correção em si fica no
//   marketplaceStockAutoFix.cjs (este arquivo continua sem nenhuma escrita em marketplace, MdV ou Bling).
const crypto = require('node:crypto');
const core = require('./marketplaceStockCheckCore.cjs');

const sha = (t) => crypto.createHash('sha1').update(String(t)).digest('hex');
const parse = (v, fb) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v); } catch { return fb; } };
const normDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 19).replace('T', ' ') : v);
const normRows = (rows) => (rows || []).map((r) => { const o = {}; for (const [k, v] of Object.entries(r)) o[k] = normDate(v); return o; });
const up = (s) => String(s || '').trim().toUpperCase();
const isoDay = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Recife' });
const recifeHour = (t) => Number(new Date(t).toLocaleString('en-US', { timeZone: 'America/Recife', hour: '2-digit', hour12: false })) % 24;
const isRateLimit = (m) => /too many requests|rate limit|error_too_many|429/i.test(String(m || ''));
const LISTING_TYPES = ['anuncio_acima', 'anuncio_abaixo', 'anuncio_produto_inativo', 'anuncio_sem_cadastro', 'anuncio_sem_ligacao_acima'];

function sumShopeeStock(si) {
  if (!si || typeof si !== 'object') return { publicado: null, full: false };
  const seller = Array.isArray(si.seller_stock) ? si.seller_stock : null;
  const shopee = Array.isArray(si.shopee_stock) ? si.shopee_stock : [];
  if (seller && seller.length) return { publicado: seller.reduce((s, x) => s + (Number(x?.stock) || 0), 0), full: false };
  if (shopee.length) return { publicado: shopee.reduce((s, x) => s + (Number(x?.stock) || 0), 0), full: true };
  const total = si.summary_info?.total_available_stock;
  return { publicado: total == null ? null : Number(total) || 0, full: false };
}
const mlSku = (src) => String((Array.isArray(src?.attributes) ? src.attributes.find((a) => a?.id === 'SELLER_SKU')?.value_name : '') || src?.seller_custom_field || '').trim();

function createMarketplaceStockChecker({ pool, loadTargets, readers = {}, getBlingBalances = null, notify = async () => false, logger = console,
  now = () => Date.now(), sleep = (t) => new Promise((r) => setTimeout(r, t)), pauses = {}, confirmDelayMs = 90_000, confirmMax = 80,
  blingEveryMs = 3600e3, rateLimitWaitMs = 20_000 } = {}) {
  const pause = { shopee: 700, ml: 350, tiktok: 1100, ...pauses };
  let ready = null;
  let running = false;
  let queueRunning = false;
  let last = null;
  let blingCache = { at: 0, map: null, error: null };
  let blingSkuReader = null; // (skus[]) => Map(SKU MAIÚSCULO → saldo) — só leitura no Bling
  let skuCache = new Map();
  const runDone = [];

  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_stock_check_config (k VARCHAR(60) PRIMARY KEY, v TEXT NOT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_stock_check_findings (
        fkey CHAR(40) PRIMARY KEY, type VARCHAR(40) NOT NULL, scope VARCHAR(120) NOT NULL, severidade VARCHAR(12) NOT NULL,
        product_id VARCHAR(64) NULL, data JSON NOT NULL, confirmado TINYINT NOT NULL DEFAULT 1, runs_seen INT NOT NULL DEFAULT 1,
        first_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, last_seen DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at DATETIME NULL, notified_at DATETIME NULL,
        INDEX idx_mscf_open (resolved_at, type), INDEX idx_mscf_first (first_seen)
      ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS marketplace_stock_check_runs (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, started_at DATETIME NOT NULL, finished_at DATETIME NULL, conferidos INT NOT NULL DEFAULT 0,
        resumo JSON NULL, erros JSON NULL, INDEX idx_mscr_started (started_at)
      ) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  async function config() {
    await ensure();
    const [rows] = await pool.query('SELECT k, v FROM marketplace_stock_check_config');
    return Object.fromEntries((rows || []).map((r) => [r.k, r.v]));
  }
  async function setConfig(k, v) { await ensure(); await pool.query('INSERT INTO marketplace_stock_check_config (k, v) VALUES (?, ?) ON DUPLICATE KEY UPDATE v = VALUES(v)', [k, String(v)]); }
  const q = async (sql, params = []) => normRows((await pool.query(sql, params))[0]);
  const qSafe = (sql, params = []) => q(sql, params).catch(() => []);

  // ── Leitura dos marketplaces (só GET) ──
  async function shopeeCall(path, conn, params) {
    for (let tentativa = 0; ; tentativa += 1) {
      try { const r = await readers.shopee(path, conn, params); await sleep(pause.shopee); return r; } catch (e) {
        if (!isRateLimit(e && e.message) || tentativa >= 3) throw e;
        await sleep(rateLimitWaitMs * 2 ** tentativa);
      }
    }
  }
  async function readShopee(conn, { itemIds = null } = {}) {
    let ids = itemIds ? [...itemIds] : [];
    if (!itemIds) {
      for (let offset = 0, guard = 0; guard < 300; guard += 1) {
        const j = await shopeeCall('/api/v2/product/get_item_list', conn, { offset, page_size: 100, item_status: 'NORMAL' });
        ids.push(...(j?.response?.item || []).map((i) => Number(i.item_id)));
        if (!j?.response?.has_next_page) break;
        offset = Number(j.response.next_offset ?? offset + 100);
      }
    }
    ids = [...new Set(ids.filter((n) => Number.isFinite(n) && n > 0))];
    const out = [];
    for (let i = 0; i < ids.length; i += 50) {
      const j = await shopeeCall('/api/v2/product/get_item_base_info', conn, { item_id_list: ids.slice(i, i + 50).join(',') });
      for (const it of j?.response?.item_list || []) {
        const ativo = String(it.item_status || 'NORMAL') === 'NORMAL';
        if (it.has_model === true || it.has_model === 1 || it.has_model === '1') {
          if (!ativo) continue;
          const mj = await shopeeCall('/api/v2/product/get_model_list', conn, { item_id: it.item_id });
          for (const md of mj?.response?.model || []) {
            const s = sumShopeeStock(md.stock_info_v2);
            out.push({ canal: 'shopee', connection_id: conn, item_id: String(it.item_id), model_id: String(md.model_id), sku: md.model_sku || '', titulo: it.item_name || '',
              ativo: String(md.model_status || 'MODEL_NORMAL') !== 'MODEL_UNAVAILABLE', publicado: s.publicado, full: s.full });
          }
        } else {
          const s = sumShopeeStock(it.stock_info_v2);
          out.push({ canal: 'shopee', connection_id: conn, item_id: String(it.item_id), model_id: '0', sku: it.item_sku || '', titulo: it.item_name || '', ativo, publicado: s.publicado, full: s.full });
        }
      }
    }
    return out;
  }
  async function mlCall(path) { const r = await readers.ml(path); await sleep(pause.ml); return r; }
  async function readMl({ itemIds = null } = {}) {
    let ids = itemIds ? [...itemIds] : [];
    if (!itemIds) {
      const [cfg] = await q('SELECT user_id FROM mercado_livre_settings LIMIT 1').catch(() => [null]);
      if (!cfg?.user_id) return { skipped: 'Mercado Livre não conectado', listings: [] };
      let scroll = '';
      for (let guard = 0; guard < 200; guard += 1) {
        const j = await mlCall(`/users/${cfg.user_id}/items/search?status=active&search_type=scan&limit=100${scroll ? `&scroll_id=${encodeURIComponent(scroll)}` : ''}`);
        if (!j?.results?.length) break;
        ids.push(...j.results); scroll = j.scroll_id;
        if (!scroll) break;
      }
    }
    ids = [...new Set(ids.map(String))];
    const out = [];
    for (const id of ids) {
      const it = await mlCall(`/items/${encodeURIComponent(id)}?include_attributes=all`);
      if (!it?.id) continue;
      const full = String(it.shipping?.logistic_type || '') === 'fulfillment';
      const ativo = String(it.status || '') === 'active';
      if (Array.isArray(it.variations) && it.variations.length) {
        for (const v of it.variations) out.push({ canal: 'mercado_livre', connection_id: '', item_id: String(it.id), model_id: String(v.id), sku: mlSku(v) || mlSku(it), titulo: it.title || '', ativo, publicado: Number(v.available_quantity ?? 0), full });
      } else out.push({ canal: 'mercado_livre', connection_id: '', item_id: String(it.id), model_id: '', sku: mlSku(it), titulo: it.title || '', ativo, publicado: Number(it.available_quantity ?? 0), full });
    }
    return { listings: out };
  }
  async function readTiktok(remoteIds) {
    const out = [];
    for (const rid of [...new Set(remoteIds.map(String))]) {
      const p = await readers.tiktok(rid);
      await sleep(pause.tiktok);
      if (!p) continue;
      const ativo = String(p.status || '').toUpperCase() === 'ACTIVATE';
      for (const s of Array.isArray(p.skus) ? p.skus : []) {
        const inv = Array.isArray(s.inventory) ? s.inventory : [];
        out.push({ canal: 'tiktok', connection_id: '', item_id: String(p.id || rid), model_id: String(s.id || ''), sku: s.seller_sku || '', titulo: p.title || '', ativo,
          publicado: inv.length ? inv.reduce((t, x) => t + (Number(x?.quantity) || 0), 0) : null, n_skus: p.skus.length });
      }
    }
    return out;
  }

  // ── Ligação anúncio → produto (as mesmas tabelas que o envio de estoque usa) ──
  async function loadLinks() {
    const shopee = await q(`SELECT connection_id, shopee_item_id, shopee_model_id, product_id FROM shopee_products WHERE shopee_item_id IS NOT NULL`);
    const extra = await qSafe(`SELECT connection_id, shopee_item_id, shopee_model_id, product_id FROM shopee_stock_extra_links`);
    const ml = await qSafe(`SELECT product_id, item_id, variation_id, last_error FROM mercado_livre_products`);
    // ml-teto-v1: teto do anúncio (consulta à parte: sem a coluna, volta vazio e nada muda)
    const tetos = await qSafe(`SELECT item_id, variation_id, max_quantity FROM mercado_livre_products WHERE max_quantity IS NOT NULL`);
    const tetoDe = new Map(tetos.map((t) => [`${t.item_id}:${t.variation_id || ''}`, Number(t.max_quantity)]));
    for (const l of ml) { const t = tetoDe.get(`${l.item_id}:${l.variation_id || ''}`); if (Number.isInteger(t)) l.teto = t; }
    const tiktok = await qSafe(`SELECT product_id, tiktok_product_id, tiktok_sku_id, status, last_error FROM tiktok_shop_products
      WHERE tiktok_product_id IS NOT NULL AND COALESCE(status, '') NOT IN ('DELETED', 'FREEZE')`);
    const conns = await qSafe(`SELECT id, display_name FROM shopee_shop_connections
      WHERE active = 1 AND authorization_status = 'connected' AND shopee_shop_id IS NOT NULL ORDER BY created_at`);
    return { shopee, extra, ml, tiktok, conns };
  }
  function attachShopee(listings, links) {
    const map = new Map();
    for (const l of [...links.shopee, ...links.extra]) {
      const k = `${String(l.connection_id || 'primary')}:${l.shopee_item_id}:${Number(l.shopee_model_id || 0)}`;
      if (!map.has(k)) map.set(k, String(l.product_id));
    }
    return listings.map((l) => {
      const exact = map.get(`${l.connection_id}:${l.item_id}:${Number(l.model_id || 0)}`);
      if (exact) return { ...l, product_id: exact };
      const item = Number(l.model_id) ? map.get(`${l.connection_id}:${l.item_id}:0`) : null;
      return item ? { ...l, product_id: item, ligacao_sem_variacao: true } : { ...l, product_id: null };
    });
  }
  function attachMl(listings, links) {
    const map = new Map(links.ml.map((l) => [`${l.item_id}:${l.variation_id || ''}`, l]));
    return listings.map((l) => {
      const exact = map.get(`${l.item_id}:${l.model_id || ''}`);
      if (exact) return { ...l, product_id: String(exact.product_id), ultimo_erro: exact.last_error || null, ...(Number.isInteger(exact.teto) ? { teto: exact.teto } : {}) };
      const item = l.model_id ? map.get(`${l.item_id}:`) : null;
      return item ? { ...l, product_id: String(item.product_id), ligacao_sem_variacao: true, ultimo_erro: item.last_error || null } : { ...l, product_id: null };
    });
  }
  // TikTok: igual ao envio (syncTikTokStockFromBlingTargetsVps): SKU do vendedor entre o produto ligado e os filhos dele.
  function attachTiktok(listings, links, products) {
    const byRemote = new Map();
    for (const l of links.tiktok) { const k = String(l.tiktok_product_id); if (!byRemote.has(k)) byRemote.set(k, []); byRemote.get(k).push(l); }
    const children = new Map();
    for (const p of products.values()) if (p.parent_id) { const k = String(p.parent_id); if (!children.has(k)) children.set(k, []); children.get(k).push(p); }
    return listings.map((l) => {
      for (const link of byRemote.get(String(l.item_id)) || []) {
        const local = [products.get(String(link.product_id)), ...(children.get(String(link.product_id)) || [])].filter(Boolean);
        const bySku = new Map(local.map((p) => [up(p.sku), p]));
        const hit = bySku.get(up(l.sku)) || (l.n_skus === 1 ? local[0] : null) || (String(l.model_id) === String(link.tiktok_sku_id || '') ? local[0] : null);
        if (hit) return { ...l, product_id: String(hit.id), ultimo_erro: link.last_error || null };
        if (!local.length) return { ...l, product_id: String(link.product_id), ultimo_erro: link.last_error || null }; // produto apagado
      }
      return { ...l, product_id: null };
    });
  }

  async function loadProducts() {
    const rows = await q(`SELECT id, sku, name, category_id, track_inventory, is_combo, is_parent, parent_id, stock_quantity, bling_id, status FROM products`);
    const serial = await qSafe('SELECT DISTINCT product_id FROM units');
    return { products: new Map(rows.map((p) => [String(p.id), p])), serialIds: new Set(serial.map((r) => String(r.product_id))) };
  }
  async function targetsFor(ids) {
    const map = new Map();
    const list = [...new Set(ids.filter(Boolean).map(String))];
    for (let i = 0; i < list.length; i += 300) {
      for (const t of (await loadTargets(list.slice(i, i + 300))) || []) map.set(String(t.id), t);
    }
    return map;
  }
  async function blingFor(products, ids, serialIds, { force = false } = {}) {
    if (typeof getBlingBalances !== 'function') return null;
    if (!force && blingCache.map && now() - blingCache.at < blingEveryMs) return blingCache.map;
    const blingIds = [...new Set(ids.map((id) => products.get(String(id))).filter((p) => p && p.bling_id && !core.isSerial(p, serialIds) && Number(p.is_combo) !== 1).map((p) => String(p.bling_id)))];
    try {
      const map = await getBlingBalances(blingIds);
      blingCache = { at: now(), map: map instanceof Map ? map : null, error: null };
    } catch (e) { blingCache = { ...blingCache, error: String(e.message || e).slice(0, 200) }; logger.warn?.(`[miguel] saldo do Bling: ${e.message}`); }
    return blingCache.map;
  }

  // Nome de cada loja = o cadastrado na conexão (o mesmo que a Marta usa). Nada fixo no código.
  async function shopeeNames(links) {
    return Object.fromEntries(links.conns.map((c) => [String(c.id), String(c.display_name || '').trim() || `Shopee ${String(c.id).slice(0, 8)}`]));
  }

  // Anúncio sem ligação: SKU no MdV (para a proposta de ligar) e saldo no Bling (para baixar o anúncio se estiver acima).
  async function annotateUnlinked(listings, products) {
    const bySku = new Map();
    for (const p of products.values()) { const k = up(p.sku); if (!k) continue; bySku.set(k, bySku.has(k) ? null : String(p.id)); }
    const sem = listings.filter((l) => !l.product_id && l.ativo && up(l.sku) && Number(l.publicado) > 0);
    const falta = new Map(); // chave MAIÚSCULA → SKU como está no anúncio (o Bling procura pelo código exato)
    for (const l of sem) { const k = up(l.sku); if (!bySku.get(k) && !skuCache.has(k) && !falta.has(k)) falta.set(k, String(l.sku).trim()); }
    if (falta.size && typeof blingSkuReader === 'function') {
      try {
        const map = await blingSkuReader([...falta.values()]);
        for (const k of falta.keys()) skuCache.set(k, map instanceof Map && map.has(k) ? map.get(k) : undefined);
      } catch (e) { logger.warn?.(`[miguel] SKU no Bling: ${e.message}`); }
    }
    return listings.map((l) => {
      if (l.product_id || !up(l.sku)) return l;
      const k = up(l.sku);
      const noMdv = bySku.get(k) || null;
      const saldo = noMdv ? undefined : skuCache.get(k);
      return { ...l, ...(noMdv ? { sku_no_mdv: noMdv } : {}), ...(saldo != null ? { bling_saldo: saldo } : {}) };
    });
  }

  // ── Uma rodada completa ──
  async function sweep({ forceBling = false, only = null } = {}) {
    const links = await loadLinks();
    const names = await shopeeNames(links);
    const erros = {}; const lidos = new Set(); let listings = [];
    const conns = ['primary', ...links.conns.map((c) => String(c.id))]; // todas as lojas Shopee conectadas no banco
    const want = (c) => !only || only === c;
    if (want('shopee') && readers.shopee) {
      for (const conn of conns) {
        const scope = `shopee:${conn}`;
        try { listings.push(...attachShopee(await readShopee(conn), links)); lidos.add(scope); } catch (e) { erros[scope] = String(e.message || e).slice(0, 200); }
      }
    }
    if (want('mercado_livre') && readers.ml) {
      try { const r = await readMl(); if (r.skipped) erros['mercado_livre:'] = r.skipped; else { listings.push(...attachMl(r.listings, links)); lidos.add('mercado_livre:'); } }
      catch (e) { erros['mercado_livre:'] = String(e.message || e).slice(0, 200); }
    }
    const { products, serialIds } = await loadProducts();
    skuCache = new Map(); // saldo do Bling por SKU vale só para esta rodada
    if (want('tiktok') && readers.tiktok) {
      try { listings.push(...attachTiktok(await readTiktok(links.tiktok.map((l) => l.tiktok_product_id)), links, products)); lidos.add('tiktok:'); }
      catch (e) { erros['tiktok:'] = String(e.message || e).slice(0, 200); }
    }
    listings = await annotateUnlinked(listings, products);
    const ids = listings.map((l) => l.product_id).filter(Boolean);
    const targets = await targetsFor(ids);
    const blingBalances = await blingFor(products, ids, serialIds, { force: forceBling });
    const ctx = { products, targets, blingBalances, serialIds, shopeeNames: names };
    const result = core.auditListings(listings, ctx);
    const confirmed = await confirm(result.findings, links, names);
    return { ...result, findings: confirmed, erros, lidos, names };
  }

  // Relê os anúncios com número diferente (uma vez, depois de uma pausa) e só mantém o que continua diferente.
  async function confirm(findings, links, names) {
    const NUM = new Set(['anuncio_acima', 'anuncio_abaixo', 'anuncio_sem_ligacao_acima']);
    const numeric = findings.filter((f) => NUM.has(f.type));
    if (!numeric.length) return findings;
    const ordered = [...numeric].sort((a, b) => (a.type === 'anuncio_abaixo' ? 1 : 0) - (b.type === 'anuncio_abaixo' ? 1 : 0));
    const toCheck = ordered.slice(0, confirmMax);
    const unchecked = new Set(ordered.slice(confirmMax).map((f) => f.key));
    await sleep(confirmDelayMs);
    const reread = [];
    try {
      const byShop = new Map();
      for (const f of toCheck.filter((x) => x.canal === 'shopee')) { const c = f.connection_id || 'primary'; if (!byShop.has(c)) byShop.set(c, new Set()); byShop.get(c).add(Number(f.item_id)); }
      for (const [conn, set] of byShop) reread.push(...attachShopee(await readShopee(conn, { itemIds: [...set] }), links));
      const mlIds = [...new Set(toCheck.filter((x) => x.canal === 'mercado_livre').map((x) => x.item_id))];
      if (mlIds.length) reread.push(...attachMl((await readMl({ itemIds: mlIds })).listings, links));
      const { products, serialIds } = await loadProducts();
      const tkIds = [...new Set(toCheck.filter((x) => x.canal === 'tiktok').map((x) => x.item_id))];
      if (tkIds.length) reread.push(...attachTiktok(await readTiktok(tkIds), links, products));
      const annotated = await annotateUnlinked(reread, products);
      const targets = await targetsFor(annotated.map((l) => l.product_id).filter(Boolean));
      const again = core.auditListings(annotated, { products, targets, blingBalances: blingCache.map, serialIds, shopeeNames: names }).findings;
      const still = new Map(again.map((f) => [f.key, f]));
      const out = findings.filter((f) => !NUM.has(f.type));
      for (const f of numeric) {
        if (unchecked.has(f.key)) out.push({ ...f, confirmado: false });
        else if (still.has(f.key)) out.push({ ...still.get(f.key), confirmado: true });
      }
      return out;
    } catch (e) {
      logger.warn?.(`[miguel] releitura falhou: ${e.message}`);
      return findings.map((f) => (NUM.has(f.type) ? { ...f, confirmado: false } : f));
    }
  }

  async function persist(findings, scopesRead, types) {
    const keys = new Set();
    for (const f of findings) {
      const fkey = sha(f.key);
      keys.add(fkey);
      const scope = f.type === 'fila_parada' ? 'fila' : `${f.canal}:${f.canal === 'shopee' ? (f.connection_id || 'primary') : ''}`;
      await pool.query(`INSERT INTO marketplace_stock_check_findings (fkey, type, scope, severidade, product_id, data, confirmado)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE severidade = VALUES(severidade), data = VALUES(data), confirmado = VALUES(confirmado),
        runs_seen = IF(resolved_at IS NULL, runs_seen + 1, 1), first_seen = IF(resolved_at IS NULL, first_seen, CURRENT_TIMESTAMP),
        notified_at = IF(resolved_at IS NULL, notified_at, NULL), last_seen = CURRENT_TIMESTAMP, resolved_at = NULL`,
      [fkey, f.type, scope, f.severidade, f.product_id || null, JSON.stringify(f), f.confirmado === false ? 0 : 1]);
    }
    const open = await q(`SELECT fkey, scope FROM marketplace_stock_check_findings WHERE resolved_at IS NULL AND type IN (${types.map(() => '?').join(',')})`, types);
    const gone = open.filter((r) => scopesRead.has(r.scope) && !keys.has(r.fkey)).map((r) => r.fkey);
    for (let i = 0; i < gone.length; i += 200) {
      const chunk = gone.slice(i, i + 200);
      await pool.query(`UPDATE marketplace_stock_check_findings SET resolved_at = CURRENT_TIMESTAMP WHERE fkey IN (${chunk.map(() => '?').join(',')})`, chunk);
    }
    return gone.length;
  }

  async function openSummary(conferidos = null) {
    const rows = await q('SELECT type, data FROM marketplace_stock_check_findings WHERE resolved_at IS NULL');
    return core.summarize(rows.map((r) => ({ type: r.type, ...parse(r.data, {}) })), conferidos);
  }

  // O que merece mensagem própria: o grave já confirmado; o "zerado com estoque" só depois de duas rodadas seguidas.
  function worthNotice(row, data) {
    if (Number(row.confirmado) !== 1) return false;
    if (row.type === 'anuncio_acima' || row.type === 'anuncio_sem_ligacao_acima' || row.type === 'fila_parada') return true;
    if (row.type === 'anuncio_abaixo') return Number(data?.prova?.publicado) === 0 && Number(row.runs_seen) >= 2;
    return row.severidade === 'erro';
  }
  async function notifyNews() {
    const cfg = await config();
    if (cfg.baseline_done !== '1' || cfg.notify === '0') return 0;
    const rows = await q(`SELECT fkey, type, severidade, confirmado, runs_seen, data FROM marketplace_stock_check_findings WHERE resolved_at IS NULL AND notified_at IS NULL`);
    const novos = rows.map((r) => ({ r, d: parse(r.data, {}) })).filter(({ r, d }) => worthNotice(r, d));
    if (!novos.length) return 0;
    await notify(core.newsMessage(novos.map((x) => x.d)));
    for (let i = 0; i < novos.length; i += 200) {
      const chunk = novos.slice(i, i + 200).map((x) => x.r.fkey);
      await pool.query(`UPDATE marketplace_stock_check_findings SET notified_at = CURRENT_TIMESTAMP WHERE fkey IN (${chunk.map(() => '?').join(',')})`, chunk);
    }
    return novos.length;
  }

  async function run({ forceBling = false, only = null } = {}) {
    if (running) return { skipped: 'rodando' };
    running = true;
    const t0 = now();
    try {
      await ensure();
      const cfg = await config();
      if (cfg.enabled === '0') return { skipped: 'desligado' };
      const [ins] = await pool.query('INSERT INTO marketplace_stock_check_runs (started_at) VALUES (FROM_UNIXTIME(?))', [Math.floor(t0 / 1000)]);
      const res = await sweep({ forceBling, only });
      const resolved = await persist(res.findings, res.lidos, LISTING_TYPES);
      await queueTick({ notifyNow: false });
      const summary = await openSummary(res.conferidos);
      last = { at: new Date(now()).toISOString(), ms: now() - t0, conferidos: res.conferidos, summary, resolved, erros: res.erros,
        bling: { lido_em: blingCache.at ? new Date(blingCache.at).toISOString() : null, erro: blingCache.error, produtos: blingCache.map?.size || 0 } };
      await pool.query('UPDATE marketplace_stock_check_runs SET finished_at = FROM_UNIXTIME(?), conferidos = ?, resumo = ?, erros = ? WHERE id = ?',
        [Math.floor(now() / 1000), res.conferidos.total, JSON.stringify(summary), JSON.stringify(res.erros), ins.insertId]);
      await setConfig('last_run', JSON.stringify(last));
      // Ouvintes (correção automática): recebem só o que foi lido nesta rodada; erro de um ouvinte não derruba a rodada.
      for (const fn of runDone) {
        try { last.autofix = await fn(res.findings, { lidos: res.lidos }); } catch (e) { logger.warn?.(`[miguel] depois da rodada: ${e.message}`); }
      }
      if (cfg.baseline_done !== '1') {
        if (cfg.notify !== '0') await notify(core.firstMessage(summary)).catch((e) => logger.warn?.(`[miguel] envio: ${e.message}`));
        await pool.query('UPDATE marketplace_stock_check_findings SET notified_at = CURRENT_TIMESTAMP WHERE resolved_at IS NULL AND notified_at IS NULL');
        await setConfig('baseline_done', '1');
      } else await notifyNews().catch((e) => logger.warn?.(`[miguel] envio: ${e.message}`));
      return last;
    } finally { running = false; }
  }

  // Filas de envio de estoque (só banco).
  async function queueTick({ notifyNow = true } = {}) {
    if (queueRunning) return { skipped: 'rodando' };
    queueRunning = true;
    try {
      await ensure();
      const tiktokOutbox = await qSafe(`SELECT product_id, status, attempts, next_attempt_at, last_error, updated_at FROM tiktok_stock_sync_outbox WHERE status <> 'done' LIMIT 500`);
      const shopeeGMoves = await qSafe(`SELECT order_sn, sku, op, status, attempts, error, updated_at FROM shopee_g_stock_moves WHERE status IN ('error','sending') AND created_at > NOW() - INTERVAL 30 DAY LIMIT 500`);
      const blingInbox = await qSafe(`SELECT id, status, received_at, updated_at FROM bling_stock_webhook_inbox WHERE status = 'pending' LIMIT 500`);
      const [failed] = await qSafe(`SELECT COUNT(*) AS n FROM bling_stock_webhook_inbox WHERE status IN ('failed','failed_notified') AND updated_at > NOW() - INTERVAL 1 DAY`);
      const [ml] = await qSafe('SELECT stock_sync_enabled, (access_token IS NOT NULL AND access_token <> \'\') AS access_token_ok FROM mercado_livre_settings WHERE id = 1');
      const mlErrors = await qSafe(`SELECT item_id, variation_id, last_error FROM mercado_livre_products WHERE last_error IS NOT NULL AND updated_at > NOW() - INTERVAL 3 DAY LIMIT 200`);
      const tiktokErrors = await qSafe(`SELECT product_id, tiktok_product_id, last_error FROM tiktok_shop_products WHERE last_error IS NOT NULL AND status = 'ACTIVATE' AND updated_at > NOW() - INTERVAL 3 DAY LIMIT 200`);
      const findings = core.auditQueues({ tiktokOutbox, shopeeGMoves, blingInbox, blingFailed24h: Number(failed?.n || 0), mlSettings: ml || null, mlErrors, tiktokErrors, now: now() });
      await persist(findings, new Set(['fila']), ['fila_parada']);
      if (notifyNow) await notifyNews().catch((e) => logger.warn?.(`[miguel] envio: ${e.message}`));
      return { filas: findings.length };
    } finally { queueRunning = false; }
  }

  // Resumo do dia (20h Recife por padrão), uma vez por dia, depois da primeira rodada.
  async function tickDaily() {
    const cfg = await config();
    if (cfg.enabled === '0' || cfg.notify === '0' || cfg.baseline_done !== '1') return { skipped: true };
    const today = isoDay(now());
    if (recifeHour(now()) < Number(cfg.daily_hour || 20) || cfg.last_daily_day === today) return { skipped: 'fora da hora' };
    await setConfig('last_daily_day', today);
    const n = await dailyNumbers(today);
    const summary = await openSummary(parse(cfg.last_run, null)?.conferidos || null);
    await notify(core.dailyMessage(summary, { novos: n.novos_no_dia, resolvidos: n.resolvidos_no_dia }));
    return { sent: 1 };
  }

  // Números do dia (para o relatório diário dos agentes).
  async function dailyNumbers(day = isoDay(now())) {
    await ensure();
    const inicio = Math.floor(Date.parse(`${day}T00:00:00-03:00`) / 1000);
    const fim = inicio + 86400;
    const runs = await q(`SELECT conferidos, resumo, erros, started_at, finished_at FROM marketplace_stock_check_runs
      WHERE started_at >= FROM_UNIXTIME(?) AND started_at < FROM_UNIXTIME(?) AND finished_at IS NOT NULL ORDER BY started_at`, [inicio, fim]);
    const open = await q('SELECT type, COUNT(*) AS n FROM marketplace_stock_check_findings WHERE resolved_at IS NULL GROUP BY type');
    const [novos] = await q('SELECT COUNT(*) AS n FROM marketplace_stock_check_findings WHERE first_seen >= FROM_UNIXTIME(?) AND first_seen < FROM_UNIXTIME(?)', [inicio, fim]);
    const [resolvidos] = await q('SELECT COUNT(*) AS n FROM marketplace_stock_check_findings WHERE resolved_at >= FROM_UNIXTIME(?) AND resolved_at < FROM_UNIXTIME(?)', [inicio, fim]);
    const ultimo = runs[runs.length - 1];
    const resumo = ultimo ? parse(ultimo.resumo, {}) : {};
    return {
      agente: core.AGENT_NAME, dia: day,
      verificacoes: runs.length,
      anuncios_conferidos: Number(ultimo?.conferidos || 0),
      anuncios_por_canal: resumo?.conferidos?.por_canal || {},
      problemas_por_tipo: Object.fromEntries(open.map((r) => [r.type, Number(r.n)])),
      problemas_abertos: open.reduce((s, r) => s + Number(r.n), 0),
      novos_no_dia: Number(novos?.n || 0), resolvidos_no_dia: Number(resolvidos?.n || 0),
      erros_leitura: ultimo ? parse(ultimo.erros, {}) : {},
      ultima_rodada: ultimo?.finished_at || last?.at || null,
    };
  }

  async function list({ includeResolved = false } = {}) {
    await ensure();
    const rows = await q(`SELECT fkey, type, severidade, confirmado, runs_seen, data, first_seen, last_seen, resolved_at, notified_at FROM marketplace_stock_check_findings
      ${includeResolved ? 'WHERE resolved_at IS NULL OR resolved_at > NOW() - INTERVAL 7 DAY' : 'WHERE resolved_at IS NULL'} ORDER BY first_seen DESC LIMIT 3000`);
    return rows.map((r) => ({ ...parse(r.data, {}), id: r.fkey, type: r.type, severidade: r.severidade, confirmado: Number(r.confirmado) === 1, rodadas: Number(r.runs_seen),
      first_seen: r.first_seen, last_seen: r.last_seen, resolved_at: r.resolved_at, avisado: Boolean(r.notified_at) }));
  }

  /** Propostas abertas no formato único (para a aba Aprovar do painel; quem aplica é outro módulo). */
  async function propostas() { return core.propostas(await list()); }

  function start({ everyHours = null, firstMs = 10 * 60_000 } = {}) {
    const safe = (fn, tag) => () => fn().catch((e) => logger.warn?.(`[miguel] ${tag}: ${e.message}`));
    let lastFull = 0;
    const maybeRun = async () => {
      const cfg = await config();
      const hours = Number(everyHours || cfg.every_hours || 6);
      if (now() - lastFull < hours * 3600e3 - 60_000) return;
      lastFull = now();
      await run();
    };
    setTimeout(safe(maybeRun, 'rodada'), firstMs).unref?.();
    setInterval(safe(maybeRun, 'rodada'), 15 * 60_000).unref?.();
    setTimeout(safe(() => queueTick(), 'filas'), 3 * 60_000).unref?.();
    setInterval(safe(() => queueTick(), 'filas'), 30 * 60_000).unref?.();
    setInterval(safe(tickDaily, 'resumo'), 10 * 60_000).unref?.();
  }

  function register(fastify, { requireAdminBearerToken }) {
    const pre = { preHandler: requireAdminBearerToken };
    const wrap = (fn) => async (req, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(req, reply); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: e.message }); }
    };
    fastify.get('/admin/marketplace-stock-check', pre, wrap(async (req) => {
      const cfg = await config();
      const findings = await list({ includeResolved: String(req.query?.resolvidas || '') === '1' });
      return { agente: core.AGENT_NAME, last_run: parse(cfg.last_run, null), rodando: running, tipos: core.TYPES, findings,
        config: { enabled: cfg.enabled !== '0', notify: cfg.notify !== '0', every_hours: Number(cfg.every_hours || 6), daily_hour: Number(cfg.daily_hour || 20), baseline_done: cfg.baseline_done === '1' } };
    }));
    // A rodada demora (leitura devagar das APIs): começa e responde na hora; a tela recarrega depois.
    fastify.post('/admin/marketplace-stock-check/run', pre, wrap(async () => {
      if (running) return { started: false, rodando: true };
      run().catch((e) => logger.warn?.(`[miguel] rodada manual: ${e.message}`));
      return { started: true };
    }));
    // Só leitura: as propostas do Miguel. NÃO existe rota de aplicar aqui (fica com o módulo da aba Aprovar).
    fastify.get('/admin/marketplace-stock-check/propostas', pre, wrap(async () => propostas()));
    fastify.get('/admin/marketplace-stock-check/daily-report', pre, wrap(async (req) => dailyNumbers(String(req.query?.dia || '') || undefined)));
    fastify.post('/admin/marketplace-stock-check/config', pre, wrap(async (req) => {
      const b = req.body || {};
      if (b.enabled !== undefined) await setConfig('enabled', b.enabled ? '1' : '0');
      if (b.notify !== undefined) await setConfig('notify', b.notify ? '1' : '0');
      for (const [k, min, max] of [['every_hours', 2, 48], ['daily_hour', 0, 23]]) {
        if (b[k] === undefined) continue;
        const h = Number(b[k]);
        if (!Number.isInteger(h) || h < min || h > max) throw Object.assign(new Error(`${k} inválido.`), { statusCode: 400 });
        await setConfig(k, String(h));
      }
      return { ok: true };
    }));
  }

  function onRunDone(fn) { if (typeof fn === 'function') runDone.push(fn); }
  function setBlingSkuReader(fn) { blingSkuReader = typeof fn === 'function' ? fn : null; }

  return { onRunDone, setBlingSkuReader, run, sweep, propostas, queueTick, tickDaily, dailyNumbers, list, start, register, config, setConfig, readShopee, readMl, readTiktok, attachShopee, attachMl, attachTiktok, isRunning: () => running };
}

module.exports = { createMarketplaceStockChecker, sumShopeeStock, mlSku };
