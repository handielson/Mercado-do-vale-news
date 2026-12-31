'use strict';
// kit-peso-auto-v1 (30/12/2026). Dono: "o 2, está com esse peso porque estão herdando dos cadastros?" / "faça" / "com venda ou sem venda é para corrigir".
// Por quê: o kit somava o peso das peças ao nascer; a capa foi corrigida depois (300 g → 35 g) e 14 kits ficaram com até 3 kg, no MdV e nos anúncios.
// A cada 15 min: mudou o peso ou a quantidade de uma peça → o kit recebe a soma simples do cadastro (peça × quantidade) e os anúncios dele na Shopee e no TikTok acompanham.
// Primeira vez que vê o kit: só corrige se estiver sem peso ou muito longe da soma. Peso que o dono digitar no kit fica, enquanto as peças não mudarem.
// Fora: kit com escolha (não dá para somar) e peça sem peso. Mercado Livre: a equipe põe o peso no próprio anúncio, não vem do cadastro.
const crypto = require('node:crypto');
const MARK = 'kit-peso-auto-v1';
const INTERVALO_MS = 15 * 60e3;
const PRIMARY = 'primary';
const igual = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) < 0.0006;
const espera = (ms) => new Promise((o) => setTimeout(o, ms));

/** Peso certo do kit pelas peças [{nome, peso, q}] e a assinatura delas. { peso, assinatura } ou { motivo }. Pura. */
function pesoPelasPecas(pecas = []) {
  if (!pecas.length) return { motivo: 'sem composição' };
  if (pecas.some((p) => !(Number(p.peso) > 0) || !(Number(p.q) > 0))) return { motivo: 'peça sem peso' };
  return { peso: Math.round(pecas.reduce((s, p) => s + Number(p.peso) * Number(p.q), 0) * 1000) / 1000, assinatura: pecas.map((p) => `${p.id}:${Number(p.peso)}x${Number(p.q)}`).sort().join('|').slice(0, 1000) };
}
/** Muito longe da soma (mesma régua da conferência de 30/12). Pura. */
const longe = (atual, certo) => !(Number(atual) > 0) || atual < certo * 0.85 || atual > certo * 1.5 + 0.1;

/** Cliente mínimo do TikTok com o acesso que a API já mantém renovado; vencido = erro e tenta na próxima rodada. */
function clienteTikTok({ pool, fetchImpl = globalThis.fetch, env = process.env }) {
  return async (method, pathname, body = null) => {
    const [[s]] = await pool.query('SELECT tiktok_app_key k, tiktok_app_secret x, tiktok_shop_cipher h, tiktok_access_token t FROM company_settings LIMIT 1');
    const k = s?.k || env.TIKTOK_SHOP_APP_KEY; const x = s?.x || env.TIKTOK_SHOP_APP_SECRET; const h = s?.h || env.TIKTOK_SHOP_CIPHER;
    if (!k || !x || !h || !s?.t) throw new Error('TikTok sem acesso');
    const q = { app_key: k, timestamp: String(Math.floor(Date.now() / 1000)), shop_cipher: h }; const b = body ? JSON.stringify(body) : '';
    const base = `${x}${pathname}${Object.keys(q).sort().map((c) => c + q[c]).join('')}${b}${x}`;
    q.sign = crypto.createHmac('sha256', x).update(base).digest('hex');
    const r = await fetchImpl(`https://open-api.tiktokglobalshop.com${pathname}?${new URLSearchParams(q)}`, { method, headers: { 'Content-Type': 'application/json', 'x-tts-access-token': s.t }, ...(b ? { body: b } : {}), signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => ({}));
    if (Number(j?.code) !== 0) throw new Error(`TikTok ${j?.code ?? r.status}: ${String(j?.message || '').slice(0, 160)}`);
    return j.data || {};
  };
}
function clienteShopee({ fetchImpl = globalThis.fetch, env = process.env }) {
  const url = (acao, conta, extra = '') => `http://127.0.0.1:${env.PORT || 4000}/api/shopee-catalog?action=${acao}${extra}${conta === PRIMARY ? '' : `&connection_id=${encodeURIComponent(conta)}`}`;
  const pede = async (u, body) => {
    const r = await fetchImpl(u, { method: body ? 'POST' : 'GET', headers: { 'x-sync-key': String(env.SYNC_SECRET || ''), 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(60000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j?.error) throw new Error(`Shopee ${r.status}: ${String(j?.message || j?.error || '').slice(0, 160)}`);
    return j;
  };
  return {
    ler: async (conta, id) => (await pede(url('get_item_base_info', conta, `&item_id_list=${id}`)))?.response?.item_list?.[0] || null,
    // a Shopee exige o código de barras em toda edição: vai o que o anúncio já tem; sem nenhum, "SEM GTIN" (igual ao resto do sistema)
    editar: (conta, it, campos) => { const g = String(it.gtin_code || it.tax_info?.gtin || '').trim(); return pede(url('update_item', conta), { item_id: it.item_id, ...campos, gtin_code: g || 'SEM GTIN' }); }, // pendencias-cadastro-v1
    peso: (conta, it, kg) => { const g = String(it.gtin_code || it.tax_info?.gtin || '').trim(); return pede(url('update_item', conta), { item_id: it.item_id, weight: kg, gtin_code: g || 'SEM GTIN' }); },
  };
}

function createKitPesoAuto({ pool, alert = null, logger = console, fetchImpl = globalThis.fetch, env = process.env, pausaMs = 400, shopee = clienteShopee({ fetchImpl, env }), tiktok = clienteTikTok({ pool, fetchImpl, env }) } = {}) {
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  let rodando = false; let pronto = null;
  const ensure = () => (pronto ||= q(`CREATE TABLE IF NOT EXISTS mdv_kit_peso (kit_id CHAR(36) NOT NULL PRIMARY KEY, assinatura TEXT NOT NULL, peso DECIMAL(10,4) NOT NULL, anuncios_pendentes TINYINT NOT NULL DEFAULT 0, tentativas INT NOT NULL DEFAULT 0,
      atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));

  async function kits() {
    const linhas = await q(`SELECT k.id, k.sku, k.weight_kg AS atual, pc.quantity AS q, pc.component_type AS tipo, p.id AS peca, p.name AS nome, p.weight_kg AS peso
      FROM products k JOIN product_combos pc ON pc.combo_product_id = k.id LEFT JOIN products p ON p.id = pc.child_product_id WHERE k.status = 'active' AND COALESCE(k.is_parent, 0) = 0`);
    const m = new Map();
    for (const l of linhas) {
      const id = String(l.id); if (!m.has(id)) m.set(id, { id, sku: l.sku, atual: Number(l.atual) || 0, escolha: false, pecas: [] });
      const k = m.get(id); if (String(l.tipo || 'fixed') !== 'fixed') k.escolha = true;
      k.pecas.push({ id: l.peca, nome: l.nome, peso: l.peso, q: l.q });
    }
    return [...m.values()].filter((k) => !k.escolha);
  }
  /** Leva o peso do cadastro para os anúncios do kit, com ou sem venda. Devolve quantos mudou e os erros. */
  async function anuncios(kitId, peso) {
    const out = { mudou: 0, erros: [] };
    for (const s of await q("SELECT connection_id AS conta, shopee_item_id AS item FROM shopee_products WHERE product_id = ? AND shopee_item_id > 0 AND COALESCE(shopee_model_id, 0) = 0 AND COALESCE(status, '') <> 'deleted'", [kitId])) {
      try { await espera(pausaMs); const it = await shopee.ler(String(s.conta || PRIMARY), s.item); if (!it || igual(it.weight, peso) || !/^(NORMAL|UNLIST)$/.test(it.item_status || 'NORMAL')) continue; await shopee.peso(String(s.conta || PRIMARY), it, peso); out.mudou++; }
      catch (e) { out.erros.push(e.message); }
    }
    for (const t of await q("SELECT tiktok_product_id AS id FROM tiktok_shop_products WHERE product_id = ? AND tiktok_product_id IS NOT NULL AND UPPER(COALESCE(status, '')) = 'ACTIVATE'", [kitId])) {
      try { await espera(pausaMs); const r = `/product/202309/products/${encodeURIComponent(String(t.id))}`; const d = await tiktok('GET', r); if (igual(d.package_weight?.value, peso)) continue; await tiktok('POST', `${r}/partial_edit`, { package_weight: { unit: 'KILOGRAM', value: String(peso) } }); out.mudou++; }
      catch (e) { out.erros.push(e.message); }
    }
    return out;
  }
  async function rodada({ aplicar = true } = {}) {
    if (rodando) return { pulou: true };
    rodando = true;
    try {
      await ensure();
      const vistos = new Map((await q('SELECT kit_id, assinatura, anuncios_pendentes, tentativas FROM mdv_kit_peso')).map((r) => [String(r.kit_id), r]));
      const res = { vistos: 0, corrigidos: [], anuncios: 0, erros: [] };
      for (const k of await kits()) {
        const c = pesoPelasPecas(k.pecas); if (c.motivo) continue;
        res.vistos++;
        const v = vistos.get(k.id); const mudou = v ? v.assinatura !== c.assinatura : longe(k.atual, c.peso);
        const corrige = mudou && !igual(k.atual, c.peso);
        if (corrige) res.corrigidos.push({ sku: k.sku, de: k.atual, para: c.peso });
        if (!aplicar) continue;
        if (corrige) await q('UPDATE products SET weight_kg = ? WHERE id = ?', [c.peso, k.id]);
        let pend = corrige || Number(v?.anuncios_pendentes) === 1; let tent = corrige ? 0 : Number(v?.tentativas) || 0;
        if (pend) {
          const a = await anuncios(k.id, corrige ? c.peso : k.atual); res.anuncios += a.mudou; pend = a.erros.length > 0; tent++;
          if (pend && tent >= 8) { pend = false; res.erros.push({ sku: k.sku, erro: a.erros[0] }); } // 2 h tentando: para e avisa
        }
        if (!v || mudou || pend || Number(v.anuncios_pendentes) === 1) {
          await q('INSERT INTO mdv_kit_peso (kit_id, assinatura, peso, anuncios_pendentes, tentativas) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE assinatura = VALUES(assinatura), peso = VALUES(peso), anuncios_pendentes = VALUES(anuncios_pendentes), tentativas = VALUES(tentativas)', [k.id, c.assinatura, corrige ? c.peso : k.atual || c.peso, pend ? 1 : 0, pend ? tent : 0]);
        }
      }
      const kg = (n) => `${String(n).replace('.', ',')} kg`;
      if (aplicar && res.corrigidos.length && typeof alert === 'function') {
        await Promise.resolve(alert({ grupo: 'resultados', text: ['⚖️ *Peso dos kits corrigido*', 'O peso de uma peça mudou e o kit acompanhou:', ...res.corrigidos.slice(0, 20).map((x) => `• ${x.sku}: ${kg(x.de)} → ${kg(x.para)}`), ...(res.corrigidos.length > 20 ? [`e mais ${res.corrigidos.length - 20}`] : []), '', `Anúncios acertados: ${res.anuncios}`].join('\n') })).catch(() => {});
      }
      if (res.erros.length) {
        logger.warn?.(`[${MARK}] anúncio não aceitou o peso:`, JSON.stringify(res.erros).slice(0, 400));
        if (typeof alert === 'function') await Promise.resolve(alert({ grupo: 'precisa', text: ['⚖️ *Anúncio não aceitou o peso do kit*', ...res.erros.slice(0, 10).map((x) => `• ${x.sku}: ${x.erro}`), '', 'Correção: colocar o peso à mão no anúncio.', 'Por quê: tentei por 2 horas e a plataforma recusou.'].join('\n') })).catch(() => {});
      }
      return res;
    } finally { rodando = false; }
  }
  function iniciar() {
    const tic = () => rodada().catch((e) => logger.warn?.(`[${MARK}]`, e?.message || e));
    const a = setTimeout(tic, 4 * 60e3); a.unref?.(); const b = setInterval(tic, INTERVALO_MS); b.unref?.();
    return () => { clearTimeout(a); clearInterval(b); };
  }
  return { rodada, anuncios, iniciar };
}
module.exports = { MARK, createKitPesoAuto, pesoPelasPecas, longe, clienteShopee, clienteTikTok };
