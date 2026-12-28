// pdp-variacao-atributo-v1: nem toda família varia por cor, RAM ou armazenamento.
// Aqui o site descobre o que muda entre as variações (conector, kit, tamanho...) para cada uma ter o seu botão.
const ATTRIBUTES = [
  ['Conector', ['conector', 'connector']],
  ['Kit', ['kit']],
  ['Tamanho', ['size', 'tamanho', 'comprimento', 'medida']],
  ['Chip', ['chip', 'operadora']],
  ['Memória', ['memoria', 'capacity', 'capacidade']],
  ['Capacidade', ['mah'], (value) => (/mah/i.test(value) ? value : `${value} mAh`)],
  ['Voltagem', ['voltagem', 'tensao']],
  ['Potência', ['potencia']],
  ['Aro', ['aro']],
];

const normalizeKey = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

function readAttribute(product, [title, keys, format]) {
  const specs = product?.specs && typeof product.specs === 'object' ? product.specs : {};
  for (const [key, raw] of Object.entries(specs)) {
    if (!keys.includes(normalizeKey(key))) continue;
    if (typeof raw !== 'string' && typeof raw !== 'number') continue;
    const value = String(raw).trim();
    if (!value) continue;
    if (/^(sim|n[aã]o)$/i.test(value)) return { title, value: `${title}: ${value}` };
    return { title, value: format ? format(value) : value };
  }
  return null;
}

function baseLabel(product) {
  const specs = product?.specs || {};
  const pieces = [specs.color, specs.storage, specs.ram && `RAM ${specs.ram}`].filter(Boolean);
  if (pieces.length) return pieces.join(' - ');
  const name = String(product?.name || '');
  const label = name.includes(' - ') ? name.split(' - ').pop().trim() : '';
  return (label || 'Padrão').replace(/^-\s*/, '');
}

/** Rótulo de cada variação. Só acrescenta o atributo quando o rótulo de sempre se repete. */
export function labelProductVariants(items) {
  const groups = new Map();
  for (const item of items) {
    const label = baseLabel(item);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(item);
  }
  return items.map((item) => {
    const base = baseLabel(item);
    const peers = groups.get(base);
    // Celular com a mesma cor e memória é o mesmo aparelho em cadastros diferentes: continua num botão só.
    if (peers.length < 2 || peers.some((peer) => peer?.specs?.ram)) return { item, label: base, attribute: null };
    const definition = ATTRIBUTES.find((candidate) => (
      new Set(peers.map((peer) => readAttribute(peer, candidate)?.value).filter(Boolean)).size > 1
    ));
    const attribute = (definition && readAttribute(item, definition))
      || (item?.sku ? { title: 'Opções', value: String(item.sku) } : null);
    if (!attribute) return { item, label: base, attribute: null };
    const label = base === 'Padrão' ? attribute.value : `${base} · ${attribute.value}`;
    return { item, label, attribute: { title: base === 'Padrão' ? attribute.title : '', value: label } };
  });
}

/** Texto da variação no carrinho e no pedido, quando ela não se identifica por cor, RAM ou armazenamento. */
export function cartVariationText(product) {
  const specs = product?.specs || {};
  if (!product?.parent_id || specs.color || specs.Cor || specs.ram || specs.storage) return '';
  for (const definition of ATTRIBUTES) {
    const attribute = readAttribute(product, definition);
    if (attribute) return attribute.value.startsWith(`${attribute.title}:`) ? attribute.value : `${attribute.title}: ${attribute.value}`;
  }
  return '';
}
