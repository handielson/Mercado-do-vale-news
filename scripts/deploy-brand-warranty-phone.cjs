'use strict';
// brand-warranty-phone-v1 (08/12/2026): garantia da marca só para celulares e tablets (brands.warranty_days_phone).
// Pedido do dono: "quero que essa garantia pegue somente em celulares e não em tudo que for samsung".
// - /brands (GET/POST/PUT) lê e grava warranty_days_phone (POST/PUT sem o campo = não mexe).
// - As 5 consultas do bot/autoresponder (brand_warranty_days) passam a usar services/brandWarranty.cjs (fonte única).
// - Módulos: brandWarranty.cjs + as 3 consultas do ML (publicação, rascunho e descrição da equipe de anúncios).
// Uso: node deploy-vps-server-only.cjs --brand-warranty-phone-only   (ou --brand-warranty-phone-check para só conferir)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'brand-warranty-phone-v1';
const MODULES = ['services/brandWarranty.cjs', 'services/mercadoLivrePublication.cjs', 'services/agentMercadoLivreDraft.cjs', 'services/agentMercadoLivreDescricao.cjs'];
const REQ = "require('./services/brandWarranty.cjs')";

const OLD_SUBQUERY = '(SELECT warranty_days FROM brands WHERE CAST(brands.id AS CHAR) = products.brand OR brands.name = products.brand LIMIT 1) AS brand_warranty_days';
const NEW_SUBQUERY = "${" + REQ + ".brandWarrantySql('products')} AS brand_warranty_days";

const OLD_GET = 'SELECT id, name, slug, logo_url, warranty_days, active FROM brands ORDER BY name';
const NEW_GET = 'SELECT id, name, slug, logo_url, warranty_days, warranty_days_phone, active FROM brands ORDER BY name';

const OLD_POST = `  const b = req.body;
  await pool.query(
    \`INSERT INTO brands (id, name, slug, active, warranty_days, logo_url, company_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name=VALUES(name), slug=VALUES(slug), active=VALUES(active),
       warranty_days=VALUES(warranty_days), logo_url=VALUES(logo_url)\`,
    [b.id, b.name, b.slug || null, b.active ? 1 : 1, b.warranty_days || 90, b.logo_url || null, b.company_id || null]`;
const NEW_POST = `  const b = req.body;
  const brandPhoneVps = ${REQ}.brandPhoneDaysInput(b); // ${MARK}: garantia de celulares/tablets (sem o campo = não mexe)
  await pool.query(
    \`INSERT INTO brands (id, name, slug, active, warranty_days, warranty_days_phone, logo_url, company_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       name=VALUES(name), slug=VALUES(slug), active=VALUES(active),
       warranty_days=VALUES(warranty_days), logo_url=VALUES(logo_url),
       warranty_days_phone=IF(?, VALUES(warranty_days_phone), warranty_days_phone)\`,
    [b.id, b.name, b.slug || null, b.active ? 1 : 1, b.warranty_days || 90, brandPhoneVps.value, b.logo_url || null, b.company_id || null, brandPhoneVps.provided ? 1 : 0]`;

const OLD_PUT = `  const b = req.body;
  await pool.query(
    \`UPDATE brands SET name=?, slug=?, active=?, warranty_days=?, logo_url=? WHERE id=?\`,
    [b.name, b.slug || null, b.active ? 1 : 1, b.warranty_days || 90, b.logo_url || null, req.params.id]`;
const NEW_PUT = `  const b = req.body;
  const brandPhoneVps = ${REQ}.brandPhoneDaysInput(b); // ${MARK}: garantia de celulares/tablets (sem o campo = não mexe)
  await pool.query(
    \`UPDATE brands SET name=?, slug=?, active=?, warranty_days=?, warranty_days_phone=IF(?, ?, warranty_days_phone), logo_url=? WHERE id=?\`,
    [b.name, b.slug || null, b.active ? 1 : 1, b.warranty_days || 90, brandPhoneVps.provided ? 1 : 0, brandPhoneVps.value, b.logo_url || null, req.params.id]`;

function count(source, needle) { return source.split(needle).length - 1; }
function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const subqueries = count(next, OLD_SUBQUERY);
  if (subqueries !== 5) throw Error(`${MARK}: consultas brand_warranty_days (${subqueries}, esperado 5)`);
  for (const [name, oldText] of [['GET /brands', OLD_GET], ['POST /brands', OLD_POST], ['PUT /brands', OLD_PUT]]) {
    const n = count(next, oldText);
    if (n !== 1) throw Error(`${MARK}: âncora ${name} (${n})`);
  }
  next = next.split(OLD_SUBQUERY).join(NEW_SUBQUERY);
  next = next.replace(OLD_GET, () => NEW_GET).replace(OLD_POST, () => NEW_POST).replace(OLD_PUT, () => NEW_PUT);
  return next;
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'brand-warranty-phone' });
}

module.exports = { patch, deploy, MARK, MODULES, OLD_SUBQUERY, NEW_SUBQUERY };
