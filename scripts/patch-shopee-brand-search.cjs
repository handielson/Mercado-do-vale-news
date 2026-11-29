'use strict';
// shopee-brand-search-v2 (29/11/2026): volta a busca da marca do produto na lista de marcas da Shopee.
// Era do proxy da Vercel (b4f884ba, 11/05/2026) e se perdeu na migração para a VPS: a tela manda brand_name,
// mas a VPS ignorava e devolvia só as 20 primeiras marcas da categoria (a Xiaomi podia não vir).
// Uso: node scripts/patch-shopee-brand-search.cjs <arquivo>   (vps_server.cjs, server.js ou o server.js da produção)
const fs = require('fs');
const MARK = 'shopee-brand-search-v2';
const OLD = `      case 'brand_list':
        result = await shopeeCatalogGetVps('/api/v2/product/get_brand_list', creds, encodeShopeeCatalogParamsVps({
          category_id: query.category_id,
          status: query.status || 1,
          page_size: clampShopeeCatalogIntVps(query.page_size, 20, 1, 100),
          offset: clampShopeeCatalogIntVps(query.offset, 0, 0, 999999),
        }));
        break;`;
const NEW = `      case 'brand_list': {
        // ${MARK} (29/11/2026): manda brand_name e segue o next_offset da Shopee até achar a marca do produto
        // (sem nome, devolve uma página como antes). Era do proxy da Vercel e se perdeu na migração para a VPS.
        const brandName = String(query.brand_name || '').trim();
        const brandPageSize = clampShopeeCatalogIntVps(query.page_size, brandName ? 100 : 20, 1, 100);
        const brandLookup = (v) => String(v || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        const fetchBrandPage = (offset) => shopeeCatalogGetVps('/api/v2/product/get_brand_list', creds, encodeShopeeCatalogParamsVps({
          category_id: query.category_id,
          status: query.status || 1,
          page_size: brandPageSize,
          offset,
          brand_name: brandName || undefined,
        }));
        if (!brandName) { result = await fetchBrandPage(clampShopeeCatalogIntVps(query.offset, 0, 0, 999999)); break; }
        const brandTarget = brandLookup(brandName);
        const collectedBrands = [];
        const seenBrandOffsets = new Set();
        let brandOffset = String(clampShopeeCatalogIntVps(query.offset, 0, 0, 999999));
        result = null;
        for (let attempt = 0; attempt < 60; attempt += 1) {
          seenBrandOffsets.add(brandOffset);
          const page = await fetchBrandPage(brandOffset);
          if (page?.data?.error) { result = page; break; }
          const pageBrands = Array.isArray(page?.data?.response?.brand_list) ? page.data.response.brand_list
            : Array.isArray(page?.data?.response?.list) ? page.data.response.list : [];
          collectedBrands.push(...pageBrands);
          const exactBrands = collectedBrands.filter((b) => [b?.display_brand_name, b?.brand_name, b?.name, b?.original_brand_name].some((n) => brandLookup(n) === brandTarget));
          if (exactBrands.length) {
            result = { status: 200, ok: true, data: { error: '', message: '', response: { brand_list: exactBrands, total_count: exactBrands.length } } };
            break;
          }
          const brandHasNext = page?.data?.response?.has_next_page === true || pageBrands.length >= brandPageSize;
          const brandNextOffset = firstShopeeCatalogStringVps(page?.data?.response?.next_offset, page?.data?.response?.next);
          if (!brandHasNext || !brandNextOffset || seenBrandOffsets.has(brandNextOffset)) break;
          brandOffset = brandNextOffset;
        }
        if (!result) result = { status: 200, ok: true, data: { error: '', message: '', response: { brand_list: collectedBrands.slice(0, brandPageSize), total_count: collectedBrands.length } } };
        break;
      }`;
function patch(source) {
  const crlf = source.includes('\r\n');
  let s = source.replace(/\r\n/g, '\n');
  if (s.includes(MARK)) return source;
  const n = s.split(OLD).length - 1;
  if (n !== 1) throw new Error(`trecho brand_list antigo encontrado ${n} vezes (esperado 1)`);
  s = s.replace(OLD, () => NEW);
  return crlf ? s.replace(/\n/g, '\r\n') : s;
}
if (require.main === module) {
  const f = process.argv[2];
  if (!f) { console.error('uso: node scripts/patch-shopee-brand-search.cjs <arquivo>'); process.exit(2); }
  const before = fs.readFileSync(f, 'utf8');
  const after = patch(before);
  if (after === before) { console.log(`${f}: já estava aplicado`); process.exit(0); }
  fs.writeFileSync(f, after);
  console.log(`${f}: aplicado (${MARK})`);
}
module.exports = { patch, MARK, NEW, OLD };
