'use strict';
// auto-family-sku-fix-v1 (v1.2.1007, pedido do dono): varre variações com SKU automático ("MODELO-<hex>-NN" ou
// "SKU do pai-NN") e troca para o padrão da família (services/familySkuPattern.mjs, o mesmo da tela da família e da Entrada).
// Troca só quando: há SKU sugerido, sem bling_id, sem anúncio ligado (Shopee/ML/TikTok) e o SKU novo não existe em nenhum produto.
// O resto vira lista para o dono (trocar SKU quebra o vínculo do Bling/marketplace). Arquivados ficam fora.
// Uso na VPS (pasta da API): node fix-auto-family-skus.cjs [--apply] [--only <id,...>] | --undo <backup.json>
const fs = require('fs');
const path = require('path');
const API_DIR = process.env.MDV_API_DIR || '/var/www/mdv-api';
require(path.join(API_DIR, 'node_modules/dotenv')).config({ path: path.join(API_DIR, '.env'), quiet: true });
const mysql = require(path.join(API_DIR, 'node_modules/mysql2/promise'));

const LINK_TABLES = [['shopee_products', 'Shopee'], ['shopee_stock_extra_links', 'Shopee extra'], ['mercado_livre_products', 'Mercado Livre'], ['tiktok_shop_products', 'TikTok']];
const arg = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i + 1] : null; };
const specsOf = row => { let s = row.specs; if (typeof s === 'string') { try { s = JSON.parse(s); } catch { s = {}; } } return s && typeof s === 'object' ? s : {}; };
const slugify = value => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const COLS = 'id,name,slug,sku,status,parent_id,is_parent,bling_id,model_id,company_id,specs,video_url,stock_quantity,updated_at';

async function counts(db, table) {
  try { const [rows] = await db.query(`SELECT product_id, COUNT(*) AS n FROM \`${table}\` WHERE product_id IS NOT NULL GROUP BY product_id`); return new Map(rows.map(r => [String(r.product_id), Number(r.n)])); }
  catch (error) { if (error.code === 'ER_NO_SUCH_TABLE') return new Map(); throw error; }
}

async function plan(db) {
  const P = await import(process.env.MDV_FAMILY_SKU_PATTERN || path.join(API_DIR, 'services/familySkuPattern.mjs'));
  const [products] = await db.query(`SELECT ${COLS} FROM products`);
  const allSkus = new Set(products.map(p => String(p.sku || '').trim().toUpperCase()).filter(Boolean));
  const allSlugs = new Set(products.map(p => String(p.slug || '')).filter(Boolean));
  const byId = new Map(products.map(p => [p.id, p]));
  const links = await Promise.all(LINK_TABLES.map(async ([table, label]) => [label, await counts(db, table)]));
  const units = await counts(db, 'units');
  const live = products.filter(p => p.status !== 'archived');
  const children = new Map();
  for (const p of live) if (p.parent_id && !Number(p.is_parent)) children.set(p.parent_id, [...(children.get(p.parent_id) || []), p]);
  const claimed = new Map();
  const rows = [];
  for (const p of live) {
    const parent = byId.get(p.parent_id);
    if (!parent || Number(p.is_parent) || !P.isAutomaticFamilySku(p.sku, parent.sku)) continue;
    const specs = specsOf(p);
    const config = { color: specs.color, ram: specs.ram_fisica || specs.ram, storage: specs.storage };
    const suggested = P.suggestFamilyPatternSku(children.get(p.parent_id) || [], config);
    const marketplaces = links.filter(([, map]) => map.get(p.id)).map(([label, map]) => `${label} (${map.get(p.id)})`);
    const reasons = [];
    const pattern = P.familySkuPattern(children.get(p.parent_id) || []);
    const letter = pattern.letters.get(String(config.color || '').trim().toLocaleLowerCase('pt-BR'));
    const rawSku = pattern.prefix && letter ? `${pattern.prefix}${String(config.ram || '').replace(/\D/g, '')}${String(config.storage || '').replace(/\D/g, '')}${letter}` : '';
    if (!suggested && rawSku && allSkus.has(rawSku)) {
      const owner = products.find(o => String(o.sku || '').toUpperCase() === rawSku);
      reasons.push(`o SKU do padrão ${rawSku} já é de outro cadastro (${owner?.status || '?'}, ${owner?.id}): provável cadastro repetido`);
    } else if (!suggested && pattern.prefix && !letter) reasons.push(`família tem padrão (${pattern.prefix}…) mas não tem letra para a cor ${config.color || '?'}`);
    else if (!suggested) reasons.push('família sem padrão de letra (usa SKU do pai-NN)');
    if (p.bling_id) reasons.push(`tem bling_id ${p.bling_id}`);
    if (marketplaces.length) reasons.push(`anúncio ligado: ${marketplaces.join(', ')}`);
    if (suggested && allSkus.has(suggested)) reasons.push(`${suggested} já existe em outro produto`);
    if (suggested && claimed.has(suggested)) reasons.push(`${suggested} também sugerido para ${claimed.get(suggested)}`);
    if (suggested) claimed.set(suggested, p.id);
    const base = String(parent.name || '').replace(new RegExp(` - ${String(parent.sku).replace(/[^A-Za-z0-9]/g, '\\$&')}$`), '').trim();
    const oldSku = String(p.sku);
    const name = suggested ? (p.name.includes(oldSku) && p.name.includes(' / ') ? p.name.split(oldSku).join(suggested) : P.familyVariationName(base, config, suggested)) : null;
    let slug = p.slug;
    if (suggested && slug && slug.includes(oldSku.toLowerCase())) {
      const wanted = slug.split(oldSku.toLowerCase()).join(suggested.toLowerCase());
      slug = wanted; for (let i = 2; allSlugs.has(slug) && i < 50; i++) slug = `${wanted}-${i}`;
    } else if (suggested && !slug) slug = slugify(name);
    rows.push({ id: p.id, family: base, family_id: p.parent_id, status: p.status, color: config.color || null, memory: [config.ram, config.storage].filter(Boolean).join(' / '),
      sku: oldSku, suggested: suggested || null, bling_id: p.bling_id || null, marketplaces, units: units.get(p.id) || 0, stock: Number(p.stock_quantity) || 0,
      change: reasons.length ? null : { sku: suggested, name, slug }, reasons });
  }
  // Duas linhas com o mesmo sugerido: nenhuma troca (a primeira também perde).
  for (const row of rows) if (row.change && rows.some(other => other !== row && other.suggested === row.suggested)) { row.change = null; row.reasons.push(`${row.suggested} sugerido para mais de uma variação`); }
  return { rows, products: byId };
}

async function main() {
  const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME, charset: 'utf8mb4' });
  try {
    const undo = arg('--undo');
    if (undo) {
      const backup = JSON.parse(fs.readFileSync(undo, 'utf8'));
      await db.beginTransaction();
      for (const item of backup.changes) {
        const before = backup.rows_before.find(r => r.id === item.id);
        const [res] = await db.query('UPDATE products SET sku=?, name=?, slug=? WHERE id=? AND sku=?', [before.sku, before.name, before.slug, item.id, item.change.sku]);
        if (res.affectedRows !== 1) throw new Error(`undo: ${item.id} não está com ${item.change.sku}; nada desfeito`);
      }
      await db.commit();
      console.log(JSON.stringify({ undone: backup.changes.length }));
      return;
    }
    const only = (arg('--only') || '').split(',').filter(Boolean);
    const { rows, products } = await plan(db);
    const todo = rows.filter(r => r.change && (!only.length || only.includes(r.id)));
    if (!process.argv.includes('--apply')) { console.log(JSON.stringify({ dry_run: true, rows }, null, 1)); return; }
    const [[lock]] = await db.query("SELECT GET_LOCK('mdv:product-auto-sku', 15) AS ok");
    if (Number(lock.ok) !== 1) throw new Error('não reservou o lock de SKU');
    try {
      const file = path.join(API_DIR, 'backups', `auto-family-sku-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      const rowsBefore = todo.map(r => products.get(r.id));
      fs.writeFileSync(file, JSON.stringify({ created_at: new Date().toISOString(), undo: `node fix-auto-family-skus.cjs --undo ${file}`, rows_before: rowsBefore, changes: todo, report: rows }, null, 1), { mode: 0o600 });
      await db.beginTransaction();
      for (const r of todo) {
        const [taken] = await db.query('SELECT id FROM products WHERE sku=? LIMIT 1', [r.change.sku]);
        if (taken.length) throw new Error(`${r.change.sku} apareceu em outro produto; nada gravado`);
        const [res] = await db.query('UPDATE products SET sku=?, name=?, slug=? WHERE id=? AND sku=?', [r.change.sku, r.change.name, r.change.slug, r.id, r.sku]);
        if (res.affectedRows !== 1) throw new Error(`${r.id} mudou durante a troca; nada gravado`);
      }
      await db.commit();
      console.log(JSON.stringify({ applied: todo.length, backup: file, rows }, null, 1));
    } catch (error) { await db.rollback().catch(() => {}); throw error; }
    finally { await db.query("SELECT RELEASE_LOCK('mdv:product-auto-sku')"); }
  } finally { await db.end(); }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exit(1); });
module.exports = { plan };
