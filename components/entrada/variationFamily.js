// entry-family-picker-v1: seletor das variações da família na Entrada (JS puro, sem React).
// O dono cadastra aparelhos de cores e memórias diferentes do mesmo modelo sem sair da Entrada.

const clean = value => (value == null ? '' : String(value).trim());
const flag = value => value === true || Number(value) === 1;

function readSpecs(product) {
  let specs = product && product.specs;
  if (typeof specs === 'string') {
    try { specs = JSON.parse(specs); } catch { specs = null; }
  }
  if (!specs || typeof specs !== 'object') specs = {};
  return { ram: clean(specs.ram_fisica || specs.ram), storage: clean(specs.storage), color: clean(specs.color) };
}

/** "8GB" → 8, "1TB" → 1024; sem número vai para o fim. */
export function memorySize(value) {
  const m = /([\d.,]+)\s*(TB|GB|MB)?/i.exec(clean(value));
  if (!m) return Number.POSITIVE_INFINITY;
  const n = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(n)) return Number.POSITIVE_INFINITY;
  const unit = (m[2] || 'GB').toUpperCase();
  return unit === 'TB' ? n * 1024 : unit === 'MB' ? n / 1024 : n;
}

/** Hex da cor pelo nome (cadastro de cores primeiro, depois o mapa de reserva). */
function colorHexFor(name, colors, fallback) {
  const wanted = clean(name).toLowerCase();
  if (!wanted) return null;
  const row = (Array.isArray(colors) ? colors : []).find(c => clean(c && c.name).toLowerCase() === wanted);
  const hex = clean(row && row.hex_code) || clean(typeof fallback === 'function' ? fallback(name) : '');
  return /^#[0-9a-f]{3,8}$/i.test(hex) ? hex : null;
}

/**
 * Variações que recebem entrada: sem o pai, sem combo/oferta. Cada uma com SKU, memória, cor,
 * estoque atual e custo padrão (price_cost, em centavos).
 */
/**
 * @param {any[]} products
 * @param {{ colors?: any[], colorHex?: (name: string) => string | undefined }} [options]
 */
export function familyMembers(products, { colors = [], colorHex = undefined } = {}) {
  return (Array.isArray(products) ? products : [])
    .filter(p => p && p.id != null && !flag(p.is_parent) && !flag(p.is_combo) && !p.offer_type)
    .map(p => {
      const specs = readSpecs(p);
      const images = Array.isArray(p.images) ? p.images : [];
      const cost = Number(p.price_cost);
      return {
        id: String(p.id),
        name: clean(p.name),
        sku: clean(p.sku) || null,
        modelId: p.model_id ? String(p.model_id) : null,
        image: typeof images[0] === 'string' && images[0] ? images[0] : null,
        specs,
        colorHex: colorHexFor(specs.color, colors, colorHex),
        stock: Math.max(0, Math.floor(Number(p.stock_quantity) || 0)),
        costCents: Number.isFinite(cost) && cost > 0 ? Math.round(cost) : 0,
        active: !p.status || String(p.status) === 'active',
      };
    });
}

/**
 * entry-family-active-only-v1: o seletor da família e o "Trocar" mostram só variações ativas.
 * A variação aberta na tela (currentId) fica, mesmo inativa, para o card não perder a referência.
 */
export function selectableFamilyMembers(members, currentId = null) {
  return (Array.isArray(members) ? members : []).filter(m => m && (m.active || (currentId != null && String(m.id) === String(currentId))));
}

/** Rótulo da memória: "8GB / 256GB" (só o que existir). */
export function memoryLabel(specs) {
  const s = specs || {};
  const parts = [clean(s.ram), clean(s.storage)].filter(Boolean);
  return parts.length ? parts.join(' / ') : 'Sem memória informada';
}

/** Agrupa por memória (RAM, depois armazenamento, do menor para o maior); cores em ordem alfabética. */
export function groupByMemory(members) {
  const groups = new Map();
  for (const m of Array.isArray(members) ? members : []) {
    const key = `${clean(m.specs?.ram).toUpperCase()}|${clean(m.specs?.storage).toUpperCase()}`;
    if (!groups.has(key)) groups.set(key, { key, label: memoryLabel(m.specs), ram: m.specs?.ram, storage: m.specs?.storage, members: [] });
    groups.get(key).members.push(m);
  }
  const list = [...groups.values()];
  for (const g of list) {
    g.members.sort((a, b) => clean(a.specs?.color).localeCompare(clean(b.specs?.color), 'pt-BR')
      || clean(a.sku).localeCompare(clean(b.sku), 'pt-BR'));
  }
  list.sort((a, b) => (memorySize(a.ram) - memorySize(b.ram)) || (memorySize(a.storage) - memorySize(b.storage))
    || a.label.localeCompare(b.label, 'pt-BR'));
  return list;
}

/**
 * Troca na hora (sem carregar de novo): a variação nova vira a variação fixa a partir da linha da família.
 * Só quando a atual é celular e a nova é do mesmo modelo (mesma categoria → também celular; celular não
 * depende das unidades). Fora disso devolve null e a página carrega a variação pelo caminho normal.
 */
export function fixedFromMember(member, current) {
  if (!member || !current || !current.isPhone) return null;
  if (!member.modelId || !current.modelId || member.modelId !== current.modelId) return null;
  return {
    id: member.id,
    name: member.name,
    sku: member.sku,
    image: member.image,
    isPhone: true,
    unitTracked: false,
    specs: { ...member.specs },
    parentId: current.parentId ?? null,
    modelId: member.modelId,
    costCents: member.costCents,
    stock: member.stock,
    colorHex: member.colorHex,
  };
}

/** Variação gravada em cada linha da lista (fora do item: não vai ao servidor). */
export function lineVariation(variation) {
  if (!variation) return null;
  const specs = variation.specs || {};
  const v = {
    sku: clean(variation.sku) || null,
    ram: clean(specs.ram),
    storage: clean(specs.storage),
    color: clean(specs.color),
    colorHex: clean(variation.colorHex) || null,
  };
  return v.sku || v.ram || v.storage || v.color ? v : null;
}

/** "8GB/256GB · Verde · SKU POCO0002-01" para a linha da lista. */
export function lineVariationText(v) {
  if (!v) return '';
  const mem = [v.ram, v.storage].filter(Boolean).join('/');
  return [mem, v.color, v.sku ? `SKU ${v.sku}` : ''].filter(Boolean).join(' · ');
}
