'use strict';

// warranty-phone-brand-v1 (08/12/2026, aprovado pelo dono 21:26): o robô usa a garantia de celular da marca.
// A v1.2.1031 criou brands.warranty_days_phone ("Garantia para celulares e tablets (dias)", opcional).
// O nó "Vendas - Verificar Pos Lista" (resposta de garantia) lia só brands.warranty_days.
// Agora segue a regra central da API (services/brandWarranty.cjs, isSmartphoneCategory):
//   celular/tablet = categoria do próprio produto começa com Celular(es)/Smartphone(s)/Tablet(s);
//   warranty_days_phone preenchido vale para celular/tablet; senão warranty_days. Acessórios usam warranty_days.
// Categoria do produto desconhecida (lista de categorias indisponível) com valores diferentes → não chuta: pede/encaminha.
// "Qual a garantia da Samsung?" (só a marca) → informa as duas garantias quando forem diferentes.
const MARK = 'warranty-phone-brand-v1';
const NODE = 'Vendas - Verificar Pos Lista';
const NODES = [NODE];

const BRAND_ONLY = "    const brandOnlyV1 = brandsV1.filter((brand) => normV1(brand.name) === directQueryV1);\n";
const BRAND_ONLY_NEW = BRAND_ONLY + `    // ${MARK}: garantia de celular/tablet da marca (mesma regra de services/brandWarranty.cjs)
    const warrantyPhoneDaysV1 = (brand) => {
      const raw = brand ? brand.warranty_days_phone : null;
      if (raw === null || raw === undefined || raw === '') return null;
      const n = Number(raw);
      return Number.isSafeInteger(n) && n > 0 && n <= 3650 ? n : null;
    };
    const isPhoneCategoryV1 = (name) => /^(celular(?:es)?|smartphones?|tablets?)(?:\\b|$)/.test(String(name || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').trim().toLowerCase().replace(/\\s+/g, ' '));
    const warrantyPeriodV1 = (days) => (days === 365 ? '1 ano' : days + ' dias');
    if (brandOnlyV1.length === 1) {
      const phoneOnlyV1 = warrantyPhoneDaysV1(brandOnlyV1[0]);
      const defaultOnlyV1 = Number(brandOnlyV1[0].warranty_days || 0);
      if (phoneOnlyV1 !== null && phoneOnlyV1 !== defaultOnlyV1) {
        return answerV1('Os celulares e tablets ' + brandOnlyV1[0].name + ' com garantia da marca têm ' + warrantyPeriodV1(phoneOnlyV1) + ' de garantia.'
          + (defaultOnlyV1 > 0 ? '[[BR]]Os outros produtos ' + brandOnlyV1[0].name + ' têm ' + warrantyPeriodV1(defaultOnlyV1) + '.' : '')
          + '[[BR]]Se me disser o modelo, confirmo a garantia dele. 😊');
      }
    }
`;

const BRAND_DAYS = "      daysV1 = Number(brandV1?.warranty_days || 0);\n";
const BRAND_DAYS_NEW = BRAND_DAYS + `      // ${MARK}: celular/tablet (categoria do produto) usa warranty_days_phone quando preenchido
      const phoneDaysV1 = warrantyPhoneDaysV1(brandV1);
      if (phoneDaysV1 !== null && phoneDaysV1 !== daysV1 && productV1.category_id) {
        const phoneCategoriesResponseV1 = await mdvFetchV1('https://api.xiaomipetrolina.com.br/categories?_t=' + Date.now(), { headers: { 'Cache-Control': 'no-cache' } });
        const phoneCategoriesV1 = phoneCategoriesResponseV1.ok ? await phoneCategoriesResponseV1.json() : null;
        const phoneCategoryV1 = Array.isArray(phoneCategoriesV1) ? phoneCategoriesV1.find((item) => String(item.id) === String(productV1.category_id)) : null;
        if (!phoneCategoryV1) return answerV1(safeReplyV1);
        if (isPhoneCategoryV1(phoneCategoryV1.name)) daysV1 = phoneDaysV1;
      }
`;

function once(text, search, replacement, label) {
  const count = text.split(search).length - 1;
  if (count !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${count}x`);
  return text.replace(search, () => replacement);
}

function patchCode(code) {
  if (String(code).includes(MARK)) return code;
  let next = once(code, BRAND_ONLY, BRAND_ONLY_NEW, 'garantia só pela marca');
  next = once(next, BRAND_DAYS, BRAND_DAYS_NEW, 'dias da garantia da marca');
  return next;
}

function patchWorkflow(workflow) {
  const out = structuredClone(workflow);
  const node = out.nodes.find((n) => n.name === NODE);
  if (!node) throw new Error(`${MARK}: nó ${NODE} não existe`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return out;
}

module.exports = { MARK, NODES, patchWorkflow, patchCode };
