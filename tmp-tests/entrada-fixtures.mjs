// Stubs dos serviços usados pela tela Entrada nos testes de navegador (dados vêm de window.fixtures).
export const serviceStubs = {
    models: `export const modelService = { list: async () => window.fixtures.models, listActive: async () => window.fixtures.models, getById: async id => window.fixtures.models.find(m => m.id === id) || null, create: async () => null };`,
    categories: `export const categoryService = { getById: async id => window.fixtures.categories[id] || null, list: async () => Object.values(window.fixtures.categories) };`,
    'model-color-images': `export const modelColorImagesService = { getByModel: async id => window.fixtures.modelColors.filter(r => r.model_id === id) };`,
    colors: `export const colorService = { list: async () => window.fixtures.colors, listActive: async () => window.fixtures.colors, refreshActive: async () => window.fixtures.colors }; export const getColorHex = () => undefined; export const COLOR_MAP = {};`,
    // findByCode: como /products/by-ean (EAN principal ou alternativo); sem EAN, SKU exato. Chamadas em window.lookupCalls.
    products: `export const productService = {
    getById: async id => window.fixtures.products?.[id] || null,
    findByCode: async code => {
        (window.lookupCalls ||= []).push(code);
        if (window.lookupFail) throw new Error('rede');
        const all = Object.values(window.fixtures.products || {});
        const byEan = all.filter(p => p.ean === code || (p.alternative_eans || []).includes(code));
        return byEan.length ? byEan : all.filter(p => p.sku === code);
    },
    // entry-family-picker-v1: variações da família (GET /products?parent_id=). Chamadas em window.familyCalls.
    listChildren: async parentId => {
        (window.familyCalls ||= []).push(parentId);
        if (window.familyFail) throw new Error('rede');
        return Object.values(window.fixtures.products || {}).filter(p => p.parent_id === parentId);
    },
}; export default productService;`,
    stockLocationService: `const s = { listLocations: async () => window.fixtures.locations, listDeposits: async () => window.fixtures.deposits || [] }; export const stockLocationService = s; export default s;`,
    units: `export const unitService = { listByProduct: async id => window.fixtures.units?.[id] || [] };`,
};

/**
 * Stubs da página de cadastro por foto (aba Foto). Fila em window.fixtures.photoIntakes;
 * chamadas registradas em window.photoCalls.{list,finalize}.
 */
export const photoServiceStubs = {
    smartphonePhotoIntakeService: `const log = (k, v) => { window.photoCalls ||= {}; (window.photoCalls[k] ||= []).push(v); };
export const smartphonePhotoIntakeService = {
    list: async () => { log('list', true); return JSON.parse(JSON.stringify(window.fixtures.photoIntakes || [])); },
    listMargins: async () => [], listColorMappings: async () => [],
    finalize: async (id, input) => { log('finalize', { id, input }); const it = window.fixtures.photoIntakes.find(i => i.id === id); return { ...it, status: 'completed' }; },
    loadProtectedPhoto: async () => new Blob(['x'], { type: 'image/png' }),
    update: async (id, input) => ({ ...window.fixtures.photoIntakes.find(i => i.id === id), ...input }),
};`,
    brands: `export const brandService = { listActive: async () => window.fixtures.brands || [] };`,
    photoIntakeCatalogLists: `export async function loadPhotoIntakeCatalogLists() { return { brands: window.fixtures.brands || [], rams: ['8GB'], storages: ['256GB'] }; }`,
    smartphonePriceGroups: `export const smartphonePriceGroups = {
    reference: async () => window.fixtures.priceReference,
    list: async () => ({ enabled: true, groups: [{ id: 'g1', cost_average_in_stock: null, last_purchase_cost: null }], unresolved: [] }),
};`,
    vpsClient: `export const vpsClient = { get: async () => ({}), put: async () => ({}), post: async () => ({}) };`,
    'versions-vps': `export const versionService = { listActive: async () => [{ id: 'v1', name: 'Global', active: true }], create: async () => null };`,
    units: `export const unitService = { listByProduct: async id => window.fixtures.units?.[id] || [] };`,
    barcodeScanner: `export const decodeImageFile = async () => []; export const imageDataFrom = () => null; export const loadBarcodeDecoder = async () => null;`,
};

const photoPrices = { price_cost: 80000, price_retail: 120000, price_reseller: 110000, price_wholesale: 100000 };
const photoBase = {
    company_id: 'co1', detected_brand: 'Xiaomi', detected_model: 'Redmi 15', detected_ram: '8GB', detected_storage: '256GB',
    detected_version: 'Global', matched_brand_id: 'b1', matched_model_id: 'm1', prices_confirmed: 1, review_confirmed: 1,
    validation_errors: [], validation_warnings: [], ...photoPrices,
};

export const photoFixtures = {
    brands: [{ id: 'b1', name: 'Xiaomi', active: true }],
    priceReference: { controlled: true, established: true, group_id: 'g1', prices: { price_retail: 120000, price_reseller: 110000, price_wholesale: 100000 } },
    photoIntakes: [
        { ...photoBase, id: 'pi-ready', status: 'ready_to_finalize', detected_color: 'Verde', matched_color_id: 'k1', detected_imei_1: '863715061138763', detected_imei_2: '863715061138771', created_at: '2026-11-05T10:00:00Z' },
        { ...photoBase, id: 'pi-done', status: 'completed', detected_color: 'Preto', matched_color_id: 'k2', detected_imei_1: '356938035643809', created_at: '2026-11-04T10:00:00Z', completed_at: '2026-11-04T11:00:00Z' },
    ],
};

export const defaultFixtures = {
    models: [
        { id: 'm3', name: 'Poco X8', category_id: 'c1', active: true },
        { id: 'm4', name: 'Sem Categoria Boa', category_id: 'cX', active: true },
        { id: 'm1', name: 'Redmi 15', category_id: 'c1', active: true },
        { id: 'm2', name: 'Capa Silicone', category_id: 'c2', active: true },
    ],
    categories: { c1: { id: 'c1', name: 'Celulares' }, c2: { id: 'c2', name: 'Acessórios' } },
    colors: [{ id: 'k1', name: 'Verde', active: true, hex_code: '#2E7D32' }, { id: 'k2', name: 'Preto', active: true, hex_code: '#111111' }, { id: 'k3', name: 'Rosa', active: true }],
    modelColors: [
        { id: 'r1', model_id: 'm1', color_id: 'k1', images: ['a.jpg'] },
        { id: 'r2', model_id: 'm1', color_id: 'k2', images: ['b.jpg'] },
    ],
    products: {
        p1: { id: 'p1', name: 'Redmi 15', sku: 'RED15-8-256-VD', ean: '7891234567890', model_id: 'm1', category_id: 'c1', images: ['p1.jpg'], specs: { ram: '8GB', storage: '256GB', color: 'Verde' } },
        // Celular antigo (importado) sem memória/cor nas specs.
        p3: { id: 'p3', name: 'Redmi Antigo', sku: 'RED-OLD', model_id: 'm1', category_id: 'c1', specs: {} },
        p4: { id: 'p4', name: 'Capa Silicone', sku: 'CAPA-SIL', ean: '7890000000024', alternative_eans: ['7890000000017'], model_id: 'm2', category_id: 'c2', specs: { ram: '8GB', storage: '256GB', color: 'Preto' } },
        p5: { id: 'p5', name: 'Sem Categoria Boa', model_id: 'm4', category_id: 'cX', specs: { ram: '8GB', storage: '256GB', color: 'Preto' } },
        p6: { id: 'p6', name: 'Redmi 15 (família)', sku: 'RED15', ean: '7895555555555', model_id: 'm1', category_id: 'c1', is_parent: true, specs: {} },
        // Não é celular, mas já controla estoque por unidade (tem unidades).
        p7: { id: 'p7', name: 'Fone Bluetooth', sku: 'FONE-BT', alternative_eans: ['7899999999999'], category_id: 'c2', specs: {} },
        // Combo e oferta (kit): não recebem estoque.
        p8: { id: 'p8', name: 'Combo Capa + Película', sku: 'COMBO-1', category_id: 'c2', is_combo: 1, offer_type: null, specs: {} },
        p9: { id: 'p9', name: 'Kit 2 Capas', sku: 'KIT-2', category_id: 'c2', is_combo: 0, offer_type: 'quantity_kit', specs: {} },
        // Família Poco C95 Pro (entry-family-picker-v1): pai f0 e três variações (cor e memória).
        f0: { id: 'f0', name: 'Poco C95 Pro - POCO0002', sku: 'POCO0002', model_id: 'm3', category_id: 'c1', is_parent: 1, specs: {} },
        f1: { id: 'f1', name: 'Poco C95 Pro - Verde / 8GB / 256GB - POCO0002-01', sku: 'POCO0002-01', model_id: 'm3', category_id: 'c1', parent_id: 'f0', stock_quantity: '1', price_cost: 90000, images: ['f1.jpg'], specs: { ram: '8GB', storage: '256GB', color: 'Verde' } },
        f2: { id: 'f2', name: 'Poco C95 Pro - Preto / 8GB / 256GB - POCO0002-02', sku: 'POCO0002-02', model_id: 'm3', category_id: 'c1', parent_id: 'f0', stock_quantity: '0', specs: { ram: '8GB', storage: '256GB', color: 'Preto' } },
        f3: { id: 'f3', name: 'Poco C95 Pro - Azul / 12GB / 512GB - POCO0002-03', sku: 'POCO0002-03', model_id: 'm3', category_id: 'c1', parent_id: 'f0', stock_quantity: 2, price_cost: 120000, specs: { ram: '12GB', storage: '512GB', color: 'Azul' } },
        // Combo pendurado na família: não aparece no seletor.
        f4: { id: 'f4', name: 'Poco C95 Pro + Capa', sku: 'POCO0002-K', model_id: 'm3', category_id: 'c1', parent_id: 'f0', is_combo: 1, specs: { ram: '8GB', storage: '256GB', color: 'Verde' } },
        p2: { id: 'p2', name: 'Poco X8', alternative_eans: ['7899999999999'], model_id: 'm3', category_id: 'c1', specs: { ram: '12GB', storage: '512GB', color: 'Preto', version: 'India', condition: 'seminovo' } },
    },
    units: { p7: [{ id: 'u1', product_id: 'p7', serial: 'ABC123' }] },
    deposits: [{ id: 'd1', name: 'Loja', is_default: true, is_active: true }],
    locations: [{ id: 'l1', deposit_id: 'd1', name: 'Prateleira A', code: 'A', is_default: false, is_active: true }, { id: 'l2', deposit_id: 'd1', name: 'Vitrine', code: 'V', is_default: true, is_active: true }],
};

/** Plugin Vite que troca os serviços por stubs. */
export function stubPlugin(extra = {}) {
    const all = { ...serviceStubs, ...extra };
    return {
        name: 'entrada-service-stubs', enforce: 'pre',
        resolveId(id) {
            const m = /\/services\/([\w-]+)(?:\.ts)?$/.exec(id);
            if (m && all[m[1]]) return `\0stub-${m[1]}`;
        },
        load(id) { if (id.startsWith('\0stub-')) return all[id.slice(6)]; },
    };
}
