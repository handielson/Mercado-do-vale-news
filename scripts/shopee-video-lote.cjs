'use strict';
// shopee-video-lote (09/12/2026, dono: "quero a lista dos que vão ficar faltando video se der errado para corrigir"):
// põe o vídeo do produto nos anúncios da Shopee (as duas contas) que ainda não têm vídeo e anota quem ficou sem.
// Uso (na VPS, em /var/www/mdv-api): node scripts/shopee-video-lote.cjs [--simular] [--limite N]
// Retoma de onde parou: o estado fica em tmp/shopee-video-lote.json (item já resolvido não é refeito).
require('dotenv').config({ quiet: true });
const fs = require('node:fs');
const path = require('node:path');
const mysql = require('mysql2/promise');

const API = 'http://127.0.0.1:4000/api/shopee-catalog';
const PRIMARY = 'primary';
const ESTADO = path.join(__dirname, '..', 'tmp', 'shopee-video-lote.json');
const VIDEO_MAX = 30 * 1024 * 1024;
const HOSTS = /(^|\.)(mercadodovale\.com\.br|xiaomipetrolina\.com\.br)$/i;
const SIMULAR = process.argv.includes('--simular');
const LIMITE = Number(process.argv[process.argv.indexOf('--limite') + 1]) || Infinity;
const chave = process.env.SYNC_SECRET || '';
if (!chave) { console.error('falta SYNC_SECRET'); process.exit(1); }

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const conn = (c) => (c === PRIMARY ? '' : `&connection_id=${encodeURIComponent(c)}`);
async function api(acao, conta, { query = '', body = null, timeout = 60000 } = {}) {
  const r = await fetch(`${API}?action=${acao}${conn(conta)}${query}`, {
    method: body ? 'POST' : 'GET', headers: { 'x-sync-key': chave, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(timeout),
  });
  let d = {}; try { d = await r.json(); } catch {}
  return { status: r.status, d: d?.data && !d.response ? d.data : d };
}
const urlsDe = (p) => {
  const l = [p.marketing_video_url, p.video_url];
  const sku = String(p.sku || '').trim().replace(/\s+/g, '');
  if (sku) l.push(`https://videos.mercadodovale.com.br/${encodeURIComponent(sku)}.mp4`);
  return l.map((u) => String(u || '').trim()).filter((u) => { try { const x = new URL(u); return x.protocol === 'https:' && HOSTS.test(x.hostname); } catch { return false; } });
};
const cacheHead = new Map();
async function existe(u) {
  if (cacheHead.has(u)) return cacheHead.get(u);
  let ok = false;
  try {
    const r = await fetch(u, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(8000) });
    const tam = Number(r.headers.get('content-length')) || 0;
    ok = r.ok && /^video\//i.test(r.headers.get('content-type') || '') ? (tam > VIDEO_MAX ? 'grande' : true) : false;
  } catch {}
  cacheHead.set(u, ok);
  return ok;
}

(async () => {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  const [l1] = await db.query('SELECT connection_id AS conta, shopee_item_id AS item, product_id FROM shopee_products WHERE shopee_item_id IS NOT NULL');
  const [l2] = await db.query('SELECT connection_id AS conta, shopee_item_id AS item, product_id FROM shopee_stock_extra_links WHERE shopee_item_id IS NOT NULL');
  const links = [...l1, ...l2];
  const ids = [...new Set(links.map((l) => String(l.product_id)))];
  const prods = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const [rows] = await db.query('SELECT id, sku, name, parent_id, video_url, marketing_video_url FROM products WHERE id IN (?)', [ids.slice(i, i + 500)]);
    for (const r of rows) prods.set(String(r.id), r);
  }
  const pais = [...new Set([...prods.values()].map((p) => p.parent_id).filter(Boolean).map(String))].filter((id) => !prods.has(id));
  for (let i = 0; i < pais.length; i += 500) {
    const [rows] = await db.query('SELECT id, sku, name, parent_id, video_url, marketing_video_url FROM products WHERE id IN (?)', [pais.slice(i, i + 500)]);
    for (const r of rows) prods.set(String(r.id), r);
  }
  await db.end();

  const itens = new Map(); // conta|item → { conta, item, produtos: [] }
  for (const l of links) {
    const conta = String(l.conta || PRIMARY); const k = `${conta}|${l.item}`;
    if (!itens.has(k)) itens.set(k, { conta, item: Number(l.item), produtos: [] });
    const p = prods.get(String(l.product_id)); if (p) itens.get(k).produtos.push(p);
  }
  let estado = {}; try { estado = JSON.parse(fs.readFileSync(ESTADO, 'utf8')); } catch {}
  const grava = () => { fs.mkdirSync(path.dirname(ESTADO), { recursive: true }); fs.writeFileSync(ESTADO, JSON.stringify(estado)); };
  const resolvido = (k) => ['com_video', 'ja_tinha'].includes(estado[k]?.situacao);

  // 1) quem já tem vídeo na Shopee (50 por chamada)
  const porConta = new Map();
  for (const [k, x] of itens) { if (resolvido(k)) continue; if (!porConta.has(x.conta)) porConta.set(x.conta, []); porConta.get(x.conta).push(x); }
  const info = new Map();
  for (const [conta, lista] of porConta) {
    for (let i = 0; i < lista.length; i += 50) {
      const lote = lista.slice(i, i + 50);
      const r = await api('get_item_base_info', conta, { query: `&item_id_list=${lote.map((x) => x.item).join(',')}` });
      for (const it of r.d?.response?.item_list || []) info.set(`${conta}|${it.item_id}`, it);
      await espera(300);
    }
  }
  const pendentes = [];
  for (const [k, x] of itens) {
    if (resolvido(k)) continue;
    const it = info.get(k);
    const base = { conta: x.conta, item: x.item, sku: x.produtos[0]?.sku || '', nome: String(it?.item_name || x.produtos[0]?.name || '').slice(0, 120) };
    if (!it) { estado[k] = { ...base, situacao: 'erro', motivo: 'anúncio não encontrado na Shopee (apagado?)' }; continue; }
    if (!['NORMAL', 'UNLIST'].includes(it.item_status)) { estado[k] = { ...base, situacao: 'ignorado', motivo: `status ${it.item_status}` }; continue; }
    if (Array.isArray(it.video_info) && it.video_info.length) { estado[k] = { ...base, situacao: 'ja_tinha' }; continue; }
    // vídeo: do pai primeiro, depois das variações
    const pais2 = x.produtos.map((p) => prods.get(String(p.parent_id))).filter(Boolean);
    const urls = [...new Set([...pais2, ...x.produtos].flatMap(urlsDe))];
    let url = ''; let grande = false;
    for (const u of urls) { const e = await existe(u); if (e === true) { url = u; break; } if (e === 'grande') grande = true; }
    if (!url) { estado[k] = { ...base, situacao: 'sem_video', motivo: grande ? 'vídeo maior que 30 MB' : 'produto sem vídeo no MdV' }; continue; }
    pendentes.push({ k, base, url });
  }
  grava();
  const conta = (s) => Object.values(estado).filter((e) => e.situacao === s).length;
  console.log(`itens ${itens.size} · já tinham ${conta('ja_tinha')} · sem vídeo no MdV ${conta('sem_video')} · a enviar ${pendentes.length} · erro ${conta('erro')} · ignorados ${conta('ignorado')}`);
  if (SIMULAR) return;

  let n = 0;
  for (const p of pendentes.slice(0, LIMITE)) {
    n += 1;
    try {
      const up = await api('upload_video', p.base.conta, { body: { video_url: p.url }, timeout: 180000 });
      const vid = up.d?.response?.video_upload_id;
      if (up.status !== 200 || up.d?.error || !vid) throw new Error(String(up.d?.message || up.d?.error || `HTTP ${up.status}`).slice(0, 200));
      let upd = await api('update_item', p.base.conta, { body: { item_id: p.base.item, video_upload_id: [vid] }, timeout: 60000 });
      let semGtin = false;
      // dono, 09/12: "marca sempre sem GTIN" (a Shopee não deixa editar anúncio sem GTIN)
      if (/gtin/i.test(upd.d?.message || '') && /mandatory|obrigat/i.test(upd.d?.message || '')) {
        upd = await api('update_item', p.base.conta, { body: { item_id: p.base.item, video_upload_id: [vid], gtin_code: 'SEM GTIN' }, timeout: 90000 });
        semGtin = true;
      }
      if (upd.status !== 200 || upd.d?.error) throw new Error(`update_item: ${String(upd.d?.message || upd.d?.error || upd.status).slice(0, 200)}`);
      estado[p.k] = { ...p.base, situacao: 'com_video', video: p.url, ...(semGtin ? { semGtin: true } : {}) };
    } catch (e) {
      estado[p.k] = { ...p.base, situacao: 'erro', video: p.url, motivo: String(e?.message || e).slice(0, 200) };
    }
    if (n % 10 === 0) { grava(); console.log(`${new Date().toISOString()} ${n}/${pendentes.length} · com vídeo ${conta('com_video')} · erro ${conta('erro')}`); }
    await espera(500);
  }
  grava();
  console.log(`FIM · com vídeo ${conta('com_video')} · já tinham ${conta('ja_tinha')} · sem vídeo ${conta('sem_video')} · erro ${conta('erro')} · ignorados ${conta('ignorado')}`);
})().catch((e) => { console.error('falhou:', e?.message || e); process.exit(1); });
