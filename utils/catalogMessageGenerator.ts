import type { Product } from '@/types/product';
import { calculateInstallmentFromFees, calculatePixPrice, formatPrice } from '@/services/installmentCalculator';
import { paymentFeesService, type PaymentFee } from '@/services/payment-fees';
import { vpsApiService } from '@/services/vpsApiService';
import { publicCompanySettingsService } from '@/services/publicCompanySettings';
import { getMemorySpecs } from '@/utils/productSpecUtils';
import { buildSharedPhoneFeatureSummary } from '@/utils/cartShareUtils';
import {
    formatSharedColor,
    normalizeSharedColors,
    stripSharedProductColorVariation,
} from '@/utils/sharedMessageFormatting';
import { catalogService } from '@/services/catalogService';
import { isUnavailableProductStatus } from '@/utils/productArchive.mjs';
import { generateCatalogGroupKey, getCatalogFamilyName } from '@/services/productGroupingCore.js';

export type CustomerType = 'retail' | 'wholesale' | 'resale';

export interface CatalogShareFilters {
    search?: string;
    categories?: string[];
    brands?: string[];
    priceRange?: [number, number];
    inStockOnly?: boolean;
    featuredOnly?: boolean;
    newOnly?: boolean;
    favoritesOnly?: boolean;
    customerId?: string;
    sortBy?: 'recent' | 'price_asc' | 'price_desc' | 'featured';
}

export interface FilteredCatalogShareData {
    products: Product[];
    categoryName?: string;
    filterDescription: string;
    catalogUrl: string;
}

interface GroupedProduct {
    product: Product;
    name: string;
    brand: string;
    model: string;
    variant: {
        ram: string;
        storage: string;
    };
    colors: string[];
    featureSummary: string;
    price: number;
    installmentPrice: number;
    installmentTotal: number;
}

/**
 * Get price based on customer type
 */
function getPriceForCustomer(product: Product, customerType: CustomerType): number {
    switch (customerType) {
        case 'retail':
            return product.price_retail;
        case 'wholesale':
            return product.price_wholesale || product.price_retail;
        case 'resale':
            return product.price_reseller || product.price_wholesale || product.price_retail;
        default:
            return product.price_retail;
    }
}

/**
 * Group products by model, memory and price so one color never inherits another color's price.
 */
function groupProductsByVariant(products: Product[]): GroupedProduct[] {
    const grouped = new Map<string, GroupedProduct>();

    products.forEach(product => {
        const { ram: rawRam, storage: rawStorage } = getMemorySpecs(product);
        // Acessórios não possuem RAM/armazenamento de smartphone.
        // Deixe os campos vazios para não expor `N/A/N/A` na mensagem.
        const ram = rawRam;
        const storage = rawStorage;
        const rawColor = product.specs?.color || 'Sem cor';
        const color = formatSharedColor(rawColor);
        const featureSummary = buildSharedPhoneFeatureSummary(product);
        // Clean product name (remove color variation and RAM/Storage if present)
        const cleanName = stripSharedProductColorVariation(getCatalogFamilyName(product) || product.name, rawColor)
            .replace(/,?\s*\d+GB\/\d+GB\s*$/i, '')
            .trim();
        const brand = product.brand || 'Sem marca';
        const name = /^(realme|oukitel)$/i.test(brand) && !cleanName.toLocaleLowerCase('pt-BR').startsWith(`${brand.toLocaleLowerCase('pt-BR')} `)
            ? `${brand} ${cleanName}`
            : cleanName;

        // Create unique key for variant
        const key = `${generateCatalogGroupKey(product)}-${ram || 'sem-ram'}-${storage || 'sem-armazenamento'}-${Number(product.price_retail || 0)}`;

        if (grouped.has(key)) {
            // Add color to existing variant
            const existing = grouped.get(key)!;
            if (!existing.colors.includes(color)) {
                existing.colors.push(color);
            }
            if (!existing.featureSummary && featureSummary) existing.featureSummary = featureSummary;
        } else {
            // Create new variant entry
            grouped.set(key, {
                product,
                name,
                brand,
                model: product.model || cleanName,
                variant: { ram, storage },
                colors: [color],
                featureSummary,
                price: product.price_retail, // Will be updated based on customer type
                installmentPrice: 0,
                installmentTotal: 0
            });
        }
    });

    return Array.from(grouped.values());
}

function groupCatalogItemsByBrand(items: GroupedProduct[]): Array<{ brand: string; items: GroupedProduct[] }> {
    const groups = new Map<string, GroupedProduct[]>();

    for (const item of items) {
        const brand = item.brand || 'Sem marca';
        const brandItems = groups.get(brand) || [];
        brandItems.push(item);
        groups.set(brand, brandItems);
    }

    return Array.from(groups.entries())
        .sort(([brandA], [brandB]) => brandA.localeCompare(brandB, 'pt-BR'))
        .map(([brand, brandItems]) => ({
            brand,
            items: brandItems.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.price - b.price),
        }));
}

function hasAvailableStock(product: Product): boolean {
    return Number(product.stock_quantity || 0) > 0;
}

function filterCatalogVisibleProducts(products: Product[]): Product[] {
    return products.filter((product) => !product.hide_from_catalog);
}

function normalizeProducts(rows: unknown[] | null): Product[] {
    return filterCatalogVisibleProducts((rows || []).map((row) => row as Product)).filter(hasAvailableStock);
}

async function getCategoryName(categoryId: string): Promise<string | undefined> {
    const categories = await vpsApiService.getCategories();
    const category = (categories || []).find((item: any) => String(item.id) === String(categoryId));
    return category?.name ? String(category.name) : undefined;
}

function getCatalogOrigin(): string {
    if (typeof window !== 'undefined' && window.location?.origin) {
        return window.location.origin;
    }
    return 'https://mercadodovale.com.br';
}

function buildCatalogUrl(categoryName?: string): string {
    const origin = getCatalogOrigin();
    if (!categoryName) return `${origin}/`;
    return `${origin}/?categoria=${encodeURIComponent(categoryName)}`;
}

function buildFilteredCatalogUrl(): string {
    if (typeof window !== 'undefined' && window.location?.href) return window.location.href;
    return buildCatalogUrl();
}

function describeCatalogFilters(filters: CatalogShareFilters): string {
    const labels: string[] = [];
    const search = String(filters.search || '').trim();
    if (search) labels.push(`Busca: “${search}”`);
    if (filters.brands?.length) labels.push(`Marcas: ${filters.brands.join(', ')}`);
    if (filters.priceRange) labels.push(`Preço: ${formatPrice(filters.priceRange[0])} a ${formatPrice(filters.priceRange[1])}`);
    if (filters.featuredOnly) labels.push('Somente destaques');
    if (filters.newOnly) labels.push('Somente novidades');
    if (filters.favoritesOnly) labels.push('Somente favoritos');
    return labels.join(' • ') || 'Filtros atuais';
}

function applyShareFilters(products: Product[], filters: CatalogShareFilters): Product[] {
    let result = [...products];
    if (filters.brands?.length) result = result.filter(product => product.brand && filters.brands!.includes(product.brand));
    if (filters.priceRange) {
        const [minimum, maximum] = filters.priceRange;
        result = result.filter(product => Number(product.price_retail || 0) >= minimum && Number(product.price_retail || 0) <= maximum);
    }
    if (filters.featuredOnly) result = result.filter(product => product.custom_fields?.featured === true);
    if (filters.newOnly) result = result.filter(product => (product as Product & { is_new?: boolean }).is_new === true);

    const recentTime = (product: Product) => new Date(product.created_at || 0).getTime();
    if (filters.sortBy === 'price_asc') result.sort((left, right) => Number(left.price_retail || 0) - Number(right.price_retail || 0));
    else if (filters.sortBy === 'price_desc') result.sort((left, right) => Number(right.price_retail || 0) - Number(left.price_retail || 0));
    else if (filters.sortBy === 'featured') {
        result.sort((left, right) => Number(right.custom_fields?.featured === true) - Number(left.custom_fields?.featured === true) || recentTime(right) - recentTime(left));
    } else result.sort((left, right) => recentTime(right) - recentTime(left));
    return result;
}

export async function getFilteredCatalogShareData(filters: CatalogShareFilters): Promise<FilteredCatalogShareData> {
    const [result, categoryName] = await Promise.all([
        catalogService.getProducts(filters, 1, 5000, true),
        filters.categories?.[0] ? getCategoryName(filters.categories[0]) : Promise.resolve(undefined),
    ]);
    return {
        products: normalizeProducts(applyShareFilters(result.products as Product[], filters)),
        categoryName,
        filterDescription: describeCatalogFilters(filters),
        catalogUrl: buildFilteredCatalogUrl(),
    };
}

/**
 * Generate catalog message for WhatsApp
 */
export function generateCatalogMessage(
    products: Product[],
    customerType: CustomerType = 'retail',
    categoryName?: string,
    catalogUrl: string = buildCatalogUrl(categoryName),
    paymentFees: PaymentFee[] = [],
    pixDiscountPercent: number = 0,
    filterDescription?: string
): string {
    products = normalizeProducts(products);

    if (products.length === 0) {
        return 'Nenhum produto disponível no momento.';
    }

    // Update prices based on customer type
    const productsWithPrices = products.map(p => ({
        ...p,
        price_retail: getPriceForCustomer(p, customerType)
    }));

    // Group products by variant
    const grouped = groupProductsByVariant(productsWithPrices);
    const groupedByBrand = groupCatalogItemsByBrand(grouped);

    // Build message
    let message = '';

    if (categoryName) {
        message += `📱 *CATÁLOGO - ${categoryName.toUpperCase()}*\n`;
    } else {
        message += `📚 *CATÁLOGO COMPLETO*\n`;
    }

    message += `📅 Data: ${new Date().toLocaleDateString('pt-BR')}\n\n`;
    if (filterDescription) message += `🔎 *${filterDescription}*\n\n`;
    message += `━━━━━━━━━━━━━━━━━━━━━━\n\n`;

    let productIndex = 1;

    const brandBlocks = groupedByBrand.map(({ brand, items }) => {
        const productBlocks = items.map((item) => {
            return formatSharedProductBlock(item, productIndex++, paymentFees, pixDiscountPercent);
        });

        return [`*${brand}*`, productBlocks.join('\n━━━━━━━━━━━━━━━━━━━━━━\n')].join('\n\n');
    });

    message += brandBlocks.join('\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n');

    message += `\n━━━━━━━━━━━━━━━━━━━━━━\n\n`;
    message += `*Gostou de algum desses?*\n`;
    message += `Veja no site: ${catalogUrl}`;

    return message;
}

function formatSharedProductBlock(item: GroupedProduct, index: number, paymentFees: PaymentFee[], pixDiscountPercent: number, spaced = false): string {
    const pixPrice = calculatePixPrice(item.price, pixDiscountPercent);
    const installment = calculateInstallmentFromFees(item.price, paymentFees, 12);
    const pixDiscountLabel = pixDiscountPercent > 0 ? ` (${pixDiscountPercent}% de desconto)` : '';
    const lines = [`${index}. ${item.name}`];
    if (spaced) lines.push('');
    if (item.featureSummary) lines.push(`   ${item.featureSummary}`);
    if (spaced && item.featureSummary) lines.push('');
    const memoryLabel = [item.variant.ram, item.variant.storage].filter(Boolean).join('/');
    if (memoryLabel) lines.push(`   📱 ${memoryLabel}`);
    if (spaced && memoryLabel) lines.push('');
    const detailIndent = memoryLabel ? '      ' : '   ';
    lines.push(`${detailIndent}💰 ${formatPrice(pixPrice)} à vista no PIX${pixDiscountLabel}`);
    lines.push(`${detailIndent}💳 Cartão: 12x de ${formatPrice(installment.value)} (total ${formatPrice(installment.total)})`);
    if (spaced) lines.push('');
    const colors = normalizeSharedColors(item.colors);
    lines.push(`${detailIndent}🎨 Cores: ${colors.length > 0 ? colors.join(', ') : 'Consultar'}`);
    return lines.join('\n');
}

/** PDP sharing uses the same configuration, price and color blocks as the catalog. */
export function generateProductShareMessage(options: {
    product: Product;
    variants: Product[];
    selectedVariantId: string | null;
    priceForProduct: (product: Product) => number;
    urlForProduct: (product: Product) => string;
    paymentFees: PaymentFee[];
    pixDiscountPercent: number;
    cashback?: { active?: boolean; min_purchase_for_coins?: number; coins_per_real?: number } | null;
}): string {
    const { product, variants, selectedVariantId, priceForProduct, urlForProduct, paymentFees, pixDiscountPercent, cashback } = options;
    const candidates = selectedVariantId
        ? [...variants, product].filter(row => String(row.id) === String(selectedVariantId))
        : variants.length ? variants : [product];
    const unique = Array.from(new Map(candidates.map(row => [String(row.id), row])).values());
    const available = unique.filter(row =>
        Number(row.is_parent) !== 1 && !row.hide_from_catalog &&
        !isUnavailableProductStatus(row.status) &&
        !(row.offer_type && row.offer_visibility === 'hidden') &&
        (row.track_inventory === false || Number(row.stock_quantity || 0) > 0)
    );
    // Preserve the current PDP record over a potentially stale sibling copy.
    const priced = available.map(row => {
        const current = String(row.id) === String(product.id) ? product : row;
        return { ...current, price_retail: Math.round(priceForProduct(current)) };
    });
    if (!priced.length) return 'Nenhum produto disponível no momento.';
    return groupProductsByVariant(priced).map((item, index) => {
        const lines = [formatSharedProductBlock(item, index + 1, paymentFees, pixDiscountPercent, true), ''];
        const reais = item.price / 100;
        const coins = cashback?.active && reais >= (cashback.min_purchase_for_coins || 0)
            ? Math.floor(reais * (cashback.coins_per_real || 0)) : 0;
        if (coins > 0) lines.push(`   Ganhe ${coins.toLocaleString('pt-BR')} Moedas do Vale nessa compra!`, '');
        lines.push(`   🔗 ${urlForProduct(item.product)}`);
        return lines.join('\n');
    }).join('\n\n━━━━━━━━━━━━━━━━━━━━━━\n\n');
}

/** Split the official catalog at product boundaries for sequential WhatsApp sends. */
export function splitCatalogMessageForWhatsApp(message: string): string[] {
    const separator = '━━━━━━━━━━━━━━━━━━━━━━';
    if (!message.includes(separator)) return [message];
    const headerEnd = message.indexOf(`${separator}\n\n`);
    const footerStart = message.lastIndexOf(`\n${separator}\n\n*Gostou de algum desses?*`);
    if (headerEnd < 0 || footerStart <= headerEnd) throw new Error('Formato do catálogo inválido para divisão em mensagens');

    const header = message.slice(0, headerEnd).trim();
    const body = message.slice(headerEnd + separator.length, footerStart).trim();
    const footer = message.slice(footerStart + separator.length).trim();
    const entries: Array<{ brand: string; text: string }> = [];

    for (const brandBlock of body.split(`\n\n${separator}\n\n`)) {
        const splitAt = brandBlock.indexOf('\n\n');
        if (splitAt < 0) throw new Error('Bloco de marca inválido no catálogo');
        const brand = brandBlock.slice(0, splitAt).trim();
        const products = brandBlock.slice(splitAt + 2).split(`\n${separator}\n`);
        if (!/^\*[^*\n]+\*$/.test(brand)) throw new Error('Marca inválida no catálogo');
        for (const product of products) {
            const text = product.trim();
            if (!/^\d+\. [^\n]+/.test(text)) throw new Error('Produto inválido no catálogo');
            entries.push({ brand, text });
        }
    }

    if (entries.length <= 3) return [message];
    const title = header.split('\n')[0];
    const parts: string[] = [];
    const totalParts = Math.ceil(entries.length / 3);
    for (let partIndex = 0; partIndex < totalParts; partIndex += 1) {
        const start = partIndex * 3;
        const end = start + 3;
        const blocks: string[] = [];
        let previousBrand = '';
        for (const entry of entries.slice(start, end)) {
            if (entry.brand !== previousBrand) {
                if (blocks.length) blocks.push(separator);
                blocks.push(entry.brand);
                previousBrand = entry.brand;
            }
            if (blocks.at(-1) !== entry.brand) blocks.push(separator);
            blocks.push(entry.text);
        }
        const partHeader = partIndex === 0 ? header : title;
        parts.push(`${partHeader} — parte ${partIndex + 1}/${totalParts}\n\n${separator}\n\n${blocks.join('\n\n')}${partIndex === totalParts - 1 ? `\n\n${separator}\n\n${footer}` : ''}`);
    }
    return parts;
}

/** Generate a message from the search and filters currently applied in the public catalog. */
export async function generateFilteredCatalogMessage(
    filters: CatalogShareFilters,
    customerType: CustomerType = 'retail'
): Promise<string> {
    try {
        const [{ products, categoryName, filterDescription, catalogUrl }, paymentFees, companySettings] = await Promise.all([
            getFilteredCatalogShareData(filters),
            paymentFeesService.list(),
            publicCompanySettingsService.get(),
        ]);
        if (products.length === 0) return 'Nenhum produto disponível com os filtros atuais.';
        return generateCatalogMessage(
            products,
            customerType,
            categoryName,
            catalogUrl,
            paymentFees,
            Number(companySettings?.pix_discount_percentage || 0),
            filterDescription,
        );
    } catch (error) {
        console.error('Error generating filtered catalog message:', error);
        return 'Erro ao gerar catálogo filtrado.';
    }
}

/**
 * Generate catalog message for a specific category
 */
export async function generateCategoryMessage(
    categoryId: string,
    customerType: CustomerType = 'retail'
): Promise<string> {
    try {
        const [categoryName, productRows] = await Promise.all([
            getCategoryName(categoryId),
            vpsApiService.getProducts({ category: categoryId, status: 'active', limit: 1000, noCache: true }),
        ]);
        const products = normalizeProducts(productRows);

        if (!products || products.length === 0) {
            return 'Nenhum produto disponível nesta categoria.';
        }

        const [paymentFees, companySettings] = await Promise.all([
            paymentFeesService.list(),
            publicCompanySettingsService.get(),
        ]);
        return generateCatalogMessage(products, customerType, categoryName, buildCatalogUrl(categoryName), paymentFees, Number(companySettings?.pix_discount_percentage || 0));
    } catch (error) {
        console.error('Error generating category message:', error);
        return 'Erro ao gerar catálogo da categoria.';
    }
}

/**
 * Generate full catalog message (all categories)
 */
export async function generateFullCatalogMessage(
    customerType: CustomerType = 'retail'
): Promise<string> {
    try {
        const productRows = await vpsApiService.getProducts({ status: 'active', limit: 1000, noCache: true });
        const products = normalizeProducts(productRows);

        if (!products || products.length === 0) {
            return 'Nenhum produto disponível no catálogo.';
        }

        const [paymentFees, companySettings] = await Promise.all([
            paymentFeesService.list(),
            publicCompanySettingsService.get(),
        ]);
        return generateCatalogMessage(products, customerType, undefined, buildCatalogUrl(), paymentFees, Number(companySettings?.pix_discount_percentage || 0));
    } catch (error) {
        console.error('Error generating full catalog:', error);
        return 'Erro ao gerar catálogo completo.';
    }
}
