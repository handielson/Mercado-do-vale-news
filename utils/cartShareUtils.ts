/**
 * cartShareUtils.ts
 * Generates WhatsApp-ready text for cart sharing.
 * - ADMIN: budget with product links, available colors, and installment info
 * - Client: new order with selected variants, optional address, delivery info
 */

import { calculateInstallments, formatPrice } from '@/services/installmentCalculator';
import { vpsApiService } from '@/services/vpsApiService';
import { getCatalogFamilyName } from '@/services/productGroupingCore.js';
import { getMemorySpecs, normalizeSpecValue, readSpecValue } from '@/utils/productSpecUtils';
import {
    formatSharedColor,
    normalizeSharedColors,
    stripSharedProductColorVariation,
} from '@/utils/sharedMessageFormatting';
import type { MixedPaymentState } from '@/components/catalog/MixedPaymentSimulator';

const SITE_BASE = 'https://mercadodovale.com.br';

/** Build the public product URL from its slug */
export function getProductUrl(product: any): string {
    const slug = product.slug || product.id;
    return `${SITE_BASE}/produto/${slug}`;
}

type VariationSummary = Array<{ label: string; values: string[] }>;
type BudgetVariantGroup = {
    key: string;
    label: string;
    specLine: string;
    name: string;
    price: number;
    colors: string[];
    products: any[];
};
export type BudgetTextMode = 'separate' | 'total';

export interface BudgetTextOptions {
    mode?: BudgetTextMode;
    totalBudgetCents?: number;
    mixedPaymentState?: MixedPaymentState | null;
    includeInstallments?: boolean;
    includeCalculatorLink?: boolean;
    expandSiblingVariants?: boolean;
}

type QuoteCalculatorItem = {
    produto: string;
    variacao: string;
    total: number;
    entrada: number;
};

const VARIATION_LABELS: Record<string, string> = {
    color: 'Cores',
    cor: 'Cores',
    colour: 'Cores',
    storage: 'Memórias',
    memoria: 'Memórias',
    memory: 'Memórias',
    armazenamento: 'Memórias',
    ram: 'RAMs',
    material: 'Materiais',
};

const ALLOWED_VARIATION_KEYS = new Set([
    'color',
    'cor',
    'colour',
    'storage',
    'memoria',
    'memory',
    'armazenamento',
    'ram',
    'material',
]);

const IGNORED_SPEC_KEYS = new Set([
    'color_hex',
    'cor_hex',
    'dimensions.depth',
    'dimensions.depth_cms',
    'dimensions.height',
    'dimensions.height_cms',
    'dimensions.width',
    'dimensions.width_cms',
    'imei',
    'imei1',
    'imei2',
    'serial',
    'inmetro_certificate',
    'meta_description',
    'meta_descriptions',
    'meta_title',
    'meta_titles',
    'slug',
    'slugs',
    'weight_kg',
    'weight_kgs',
]);

function normalizeSpecKey(key: string): string {
    return key
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function titleizeSpecKey(key: string): string {
    return key
        .replace(/[_-]+/g, ' ')
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/(^|\s)(\S)/g, (_, sep, char) => `${sep}${char.toUpperCase()}`);
}

function pluralizeSpecLabel(key: string): string {
    const normalized = normalizeSpecKey(key);
    if (VARIATION_LABELS[normalized]) return VARIATION_LABELS[normalized];

    const label = titleizeSpecKey(key);
    if (!label) return 'Variações';
    if (/[sS]$/.test(label)) return label;
    if (/[lL]$/.test(label)) return `${label.slice(0, -1)}is`;
    return `${label}s`;
}

function getProductBudgetGroupKey(product: any): string {
    const { ram, storage } = getMemorySpecs(product);
    const base = product?.parent_id || product?.model_id || product?.model || product?.name || product?.id || 'produto';
    return [base, ram, storage].map(value => String(value || '').toLowerCase().trim()).join('|');
}

function getBudgetVariantLabel(product: any): string {
    const { ram, storage } = getMemorySpecs(product);
    return [ram && `${ram} RAM`, storage].filter(Boolean).join(' / ') || 'Opcao disponivel';
}

function getBudgetVariantSpecLine(product: any): string {
    const { ram, storage } = getMemorySpecs(product);
    return [ram, storage].filter(Boolean).join('/') || 'Opcao disponivel';
}

function getBudgetVariantColor(product: any): string {
    return readSpecValue(product?.specs || {}, ['color', 'cor', 'colour']);
}

// orcamento-sem-sku-v1: o SKU interno ("A07 - AXXX0002") nunca vai no texto para o cliente.
function stripBudgetSku(name: string, sku: unknown): string {
    const code = String(sku || '').trim();
    if (!code) return name;
    const suffix = ` - ${code}`.toLowerCase();
    return name.toLowerCase().endsWith(suffix) ? name.slice(0, -suffix.length).trim() || name : name;
}

function getBudgetVariantName(product: any): string {
    const name = stripSharedProductColorVariation(
        getCatalogFamilyName(product) || stripBudgetSku(product?.model || product?.name || 'Produto', product?.sku),
        getBudgetVariantColor(product)
    );
    const specLine = getBudgetVariantSpecLine(product);
    if (!specLine || specLine === 'Opcao disponivel') return name;
    return name
        .replace(new RegExp(`,?\\s*${specLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '')
        .trim() || name;
}

function buildVariationSummary(rows: Array<{ specs?: Record<string, unknown> }>): VariationSummary {
    const valuesByKey = new Map<string, { originalKey: string; values: Set<string> }>();

    for (const row of rows) {
        const specs = row.specs || {};

        for (const [key, rawValue] of Object.entries(specs)) {
            const normalizedKey = normalizeSpecKey(key);
            if (IGNORED_SPEC_KEYS.has(normalizedKey)) continue;
            if (!ALLOWED_VARIATION_KEYS.has(normalizedKey)) continue;

            const value = normalizeSpecValue(rawValue);
            if (!value) continue;

            const entry = valuesByKey.get(normalizedKey) || { originalKey: key, values: new Set<string>() };
            entry.values.add(value);
            valuesByKey.set(normalizedKey, entry);
        }
    }

    return Array.from(valuesByKey.entries())
        .map(([normalizedKey, entry]) => ({
            normalizedKey,
            label: pluralizeSpecLabel(entry.originalKey),
            values: Array.from(entry.values),
        }))
        .sort((a, b) => {
            const priority: Record<string, number> = {
                color: 0,
                cor: 0,
                storage: 1,
                memoria: 1,
                memory: 1,
                ram: 2,
            };
            return (priority[a.normalizedKey] ?? 10) - (priority[b.normalizedKey] ?? 10)
                || a.label.localeCompare(b.label, 'pt-BR');
        })
        .map(({ label, values }) => ({ label, values }));
}

/** Fetch distinct available variations of sibling products (same model_id) */
export async function fetchSiblingVariations(product: any): Promise<VariationSummary> {
    const modelId = product.model_id;
    if (!modelId) {
        return buildVariationSummary([{ specs: product.specs || {} }]);
    }

    try {
        const data = await vpsApiService.getProducts({
            model_id: modelId,
            status: 'active',
            limit: 100,
            compact: true,
            noCache: true,
        });

        if (!data) return [];
        const availableProducts = data.filter((row: any) => {
            const stock = row?.stock_quantity ?? row?.stock ?? row?.available_stock;
            return Number(stock || 0) > 0;
        });
        return buildVariationSummary(availableProducts);
    } catch {
        return [];
    }
}

export async function fetchSiblingBudgetVariantGroups(product: any): Promise<BudgetVariantGroup[]> {
    const modelId = product.model_id;
    const rows = product.catalog_quote_variants || (modelId
        ? await vpsApiService.getProducts({
            model_id: modelId,
            status: 'active',
            limit: 500,
            compact: true,
            noCache: true,
        }).catch(() => null)
        : null);

    const candidates = (rows && rows.length > 0 ? rows : [product]).filter((row: any) => {
        if (row.hide_from_catalog === true) return false;
        if (row?.offer_type && row?.offer_visibility === 'hidden') return false;
        if (row?.track_inventory === false) return true;
        const stock = row?.stock_quantity ?? row?.stock ?? row?.available_stock;
        return Number(stock || 0) > 0;
    });

    const currentBaseKey = getProductBudgetGroupKey(product.catalog_quote_variants?.[0] || product).split('|')[0];
    const groups = new Map<string, BudgetVariantGroup>();

    for (const row of candidates) {
        if (getProductBudgetGroupKey(row).split('|')[0] !== currentBaseKey) continue;
        const key = getProductBudgetGroupKey(row);
        const price = Number(row.price_retail ?? row.price ?? product.price_retail ?? 0) || 0;
        const color = formatSharedColor(getBudgetVariantColor(row));
        const existing = groups.get(key);
        if (!existing) {
            groups.set(key, {
                key,
                label: getBudgetVariantLabel(row),
                specLine: getBudgetVariantSpecLine(row),
                name: getBudgetVariantName(row),
                price,
                colors: color ? [color] : [],
                products: [row],
            });
            continue;
        }
        existing.products.push(row);
        if (price > 0 && (existing.price <= 0 || price < existing.price)) existing.price = price;
        if (color && !existing.colors.includes(color)) existing.colors.push(color);
    }

    return Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

/** Fetch distinct colors of sibling products (same model_id) */
export async function fetchSiblingColors(product: any): Promise<string[]> {
    const variations = await fetchSiblingVariations(product);
    return variations.find(v => v.label === 'Cores')?.values || [];
}

/** Format date as DD/MM/YYYY */
function formatDate(date: Date = new Date()): string {
    return date.toLocaleDateString('pt-BR');
}

/** Pad currency value for alignment */
function brl(cents: number): string {
    return formatPrice(cents);
}

function positiveNumberFromSpec(value: unknown): number {
    const match = String(value ?? '').replace(',', '.').match(/\d+(?:\.\d+)?/);
    const parsed = match ? Number(match[0]) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function formatDecimalPtBr(value: number): string {
    return value.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
}

/** Keep site smartphone cards aligned with the verified feature line used by the n8n catalog. */
export function buildSharedPhoneFeatureSummary(product: any): string {
    const specs = product?.specs || {};
    const { ram, storage } = getMemorySpecs(product);
    if (!ram && !storage) return '';

    const displayTypeRaw = readSpecValue(specs, ['tipo_de_display', 'display_type', 'tipo_tela']);
    const displayType = displayTypeRaw.match(/AMOLED|OLED|IPS\s*LCD|LCD/i)?.[0]
        ?.toUpperCase()
        .replace(/IPS\s*LCD/i, 'IPS LCD') || '';
    const screenInches = positiveNumberFromSpec(readSpecValue(specs, ['display', 'screen_size', 'tamanho_tela']));
    const batteryMah = positiveNumberFromSpec(readSpecValue(specs, ['battery_mah', 'bateria_mah', 'bateria']));
    const mainCameraMp = positiveNumberFromSpec(readSpecValue(specs, ['cam_principal_mpx', 'camera_principal_mp', 'camera_principal']));
    const chargingRaw = readSpecValue(specs, ['carregamento', 'charging', 'carregamento_w', 'charging_w']);
    const chargingWatts = chargingRaw.match(/\d+(?:[.,]\d+)?\s*W/i)?.[0]?.replace(/\s+/g, ' ') || '';
    const resistanceRaw = readSpecValue(specs, ['resistencia', 'resistance', 'certificacao_ip']);
    const resistance = resistanceRaw.match(/\bIP\d{2}\b/i)?.[0]?.toUpperCase() || '';

    const screen = screenInches
        ? `tela${displayType ? ` ${displayType}` : ''} de ${formatDecimalPtBr(screenInches)}”`
        : (displayType ? `tela ${displayType}` : '');
    const battery = batteryMah ? `bateria de ${Math.round(batteryMah).toLocaleString('pt-BR')} mAh` : '';
    const camera = mainCameraMp ? `câmera de ${formatDecimalPtBr(mainCameraMp)} MP` : '';
    const charging = chargingWatts ? `carregamento de ${chargingWatts.replace(/\s*w$/i, ' W')}` : '';
    const strongResistance = /^IP(?:6[789]|[789]\d)$/i.test(resistance) ? `resistência ${resistance}` : '';
    const selected = [screen, battery, camera, charging].filter(Boolean).slice(0, 4);

    if (strongResistance) {
        if (selected.length >= 4) selected.splice(2, 1);
        selected.push(strongResistance);
    }
    if (selected.length === 0) return '';

    const summary = selected.length === 1
        ? selected[0]
        : `${selected.slice(0, -1).join(', ')} e ${selected.at(-1)}`;
    return `✨ ${summary.charAt(0).toUpperCase()}${summary.slice(1)}.`;
}

function buildQuoteCalculatorUrl(
    totalCents: number,
    cashCents = 0,
    selectedInstallment?: number | null,
    productName?: string,
    variation?: string,
    quoteItems?: QuoteCalculatorItem[]
): string {
    const params = new URLSearchParams({
        t: String(Math.max(0, Math.round(totalCents))),
        e: String(Math.max(0, Math.round(cashCents))),
    });

    if (selectedInstallment) {
        params.set('n', String(selectedInstallment));
    }
    if (productName) params.set('p', productName);
    if (variation) params.set('v', variation);
    if (quoteItems && quoteItems.length > 0) {
        const compactItems = quoteItems.map(item => [item.produto, item.variacao, item.total, item.entrada]);
        params.set('q', btoa(unescape(encodeURIComponent(JSON.stringify(compactItems))))
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/g, ''));
    }

    return `${SITE_BASE}/c?${params.toString()}`;
}

function installmentLabel(installments: number): string {
    return String(installments)
        .split('')
        .map(char => /\d/.test(char) ? `${char}\uFE0F\u20E3` : char)
        .join('');
}

function formatInstallmentLine(option: { installments: number; monthlyValue: number; totalWithFee: number }): string {
    return `${installmentLabel(option.installments)}x de ${brl(option.monthlyValue)} = ${brl(option.totalWithFee)}`;
}

function appendCalculatorLink(
    lines: string[],
    totalBudgetCents: number,
    cashCents = 0,
    selectedInstallment?: number | null,
    productName?: string,
    variation?: string,
    quoteItems?: QuoteCalculatorItem[],
    indent = '   '
): void {
    lines.push('');
    lines.push(`${indent}🔗 Faça sua simulação:`);
    lines.push(`${indent}${buildQuoteCalculatorUrl(totalBudgetCents, cashCents, selectedInstallment, productName, variation, quoteItems)}`);
}

function getOptionFeePercent(option: NonNullable<MixedPaymentState['cardOptions']>[number], sourceCardCents: number): number {
    if (Number.isFinite(option.feePercent)) return Number(option.feePercent);
    if (sourceCardCents <= 0) return 0;
    return Math.max(0, ((option.totalWithFee / sourceCardCents) - 1) * 100);
}

function buildRowMixedPaymentState(
    sourceState: MixedPaymentState | null | undefined,
    rowTotalCents: number,
    allRowsTotalCents: number
): MixedPaymentState | null {
    if (!sourceState) return null;

    const safeRowTotal = Math.max(0, Math.round(rowTotalCents));
    const safeAllRowsTotal = Math.max(0, Math.round(allRowsTotalCents));
    if (safeRowTotal <= 0 || safeAllRowsTotal <= 0) return null;

    const sourceCashCents = Math.min(safeAllRowsTotal, Math.max(0, sourceState.cashCents || 0));
    const sourceCardCents = Math.max(0, sourceState.cardCents || 0);
    const rowCashCents = sourceCashCents >= safeAllRowsTotal
        ? safeRowTotal
        : Math.min(safeRowTotal, Math.round((safeRowTotal * sourceCashCents) / safeAllRowsTotal));
    const rowCardCents = Math.max(0, safeRowTotal - rowCashCents);

    const sourceOptions = sourceState.cardOptions?.length
        ? sourceState.cardOptions
        : sourceState.cardOption
            ? [sourceState.cardOption]
            : [];

    const cardOptions = sourceOptions.map((option) => {
        const installments = Math.max(1, Math.round(option.installments));
        const feePercent = getOptionFeePercent(option, sourceCardCents);
        const totalWithFee = Math.round(rowCardCents * (1 + feePercent / 100));
        return {
            installments,
            monthlyValue: Math.round(totalWithFee / installments),
            totalWithFee,
            feePercent,
        };
    });
    const cardOption = sourceState.selectedInstallment
        ? cardOptions.find(option => option.installments === sourceState.selectedInstallment)
        : undefined;

    return {
        cashCents: rowCashCents,
        cardCents: rowCardCents,
        selectedInstallment: sourceState.selectedInstallment,
        cardOption,
        cardOptions,
    };
}

function appendMixedPaymentLines(
    lines: string[],
    totalBudgetCents: number,
    mixedPaymentState?: MixedPaymentState | null,
    productName?: string,
    variation?: string,
    quoteItems?: QuoteCalculatorItem[]
): void {
    if (!mixedPaymentState) {
        lines.push('');
        lines.push(`   🔗 Faça sua simulação:`);
        lines.push(`   ${buildQuoteCalculatorUrl(totalBudgetCents, 0, null, productName, variation, quoteItems)}`);
        return;
    }

    const cashCents = Math.max(0, mixedPaymentState.cashCents || 0);
    const cardCents = Math.max(0, mixedPaymentState.cardCents || 0);
    const selectedOption = mixedPaymentState.cardOption;
    const options = mixedPaymentState.cardOptions || [];

    lines.push('');
    lines.push('   💡 Simulação de pagamento combinado (opcional)');
    lines.push(`   📊 Valor do orçamento: ${brl(totalBudgetCents)}`);
    lines.push(`   💵 Entrada Pix/Dinheiro: ${brl(cashCents)}`);
    if (cardCents > 0) lines.push(`   💳 Restante no cartão: ${brl(cardCents)}`);

    if (selectedOption) {
        lines.push('');
        lines.push('   💳 Cartão:');
        lines.push(`   ${formatInstallmentLine(selectedOption)}`);
        lines.push(`   📊 Total geral: ${brl(cashCents + selectedOption.totalWithFee)}`);
    } else if (cardCents > 0 && options.length > 0) {
        lines.push('');
        lines.push('   💳 Cartão:');
        options.forEach((option) => {
            lines.push(`   ${formatInstallmentLine(option)}`);
        });
    } else if (cardCents === 0 && cashCents > 0) {
        lines.push('   ✅ Pagamento completo no Pix/Dinheiro');
    }

    lines.push('');
    lines.push('   🔗 Faça sua simulação:');
    lines.push(`   ${buildQuoteCalculatorUrl(totalBudgetCents, cashCents, mixedPaymentState.selectedInstallment, productName, variation, quoteItems)}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN: Budget text
// ─────────────────────────────────────────────────────────────────────────────

export async function generateBudgetText(
    items: Array<{ product: any; unit_price: number; quantity: number }>,
    options: BudgetTextOptions = {}
): Promise<string> {
    const mode = options.mode || 'separate';
    const includeInstallments = options.includeInstallments ?? true;
    const includeCalculatorLink = options.includeCalculatorLink ?? true;
    const lines: string[] = [
        '📱 Orçamento',
        `📅 Data: ${formatDate()}`,
        '',
        '━━━━━━━━━━━━━━━━━━━━━━',
        '',
    ];

    const categoryRows: Array<{
        name: string;
        specLine: string;
        price: number;
        quantity: number;
        colors: string[];
        url: string;
        product: any;
    }> = [];

    for (const item of items) {
        const { product, unit_price, quantity } = item;

        const budgetVariants = options.expandSiblingVariants === false && !product.catalog_quote_variants
            ? []
            : await fetchSiblingBudgetVariantGroups(product);
        if (budgetVariants.length > 0) {
            for (const variant of budgetVariants) {
                categoryRows.push({
                    name: variant.name,
                    specLine: variant.specLine,
                    price: variant.price || unit_price,
                    quantity: product.catalog_quote_variants ? quantity : 1,
                    colors: variant.colors,
                    url: getProductUrl(variant.products[0] || product),
                    product: variant.products[0] || product,
                });
            }
            continue;
        }

        categoryRows.push({
            name: getBudgetVariantName(product),
            specLine: getBudgetVariantSpecLine(product),
            price: unit_price,
            quantity,
            colors: [formatSharedColor(getBudgetVariantColor(product))].filter(Boolean),
            url: getProductUrl(product),
            product,
        });
    }

    const shouldTotalize = mode === 'total' && categoryRows.length > 1;
    const categoryRowsTotalCents = categoryRows.reduce((sum, row) => sum + row.price * row.quantity, 0);
    const calculatorItems: QuoteCalculatorItem[] = categoryRows.map((row) => {
        const total = row.price * row.quantity;
        const rowMixedPaymentState = buildRowMixedPaymentState(
            options.mixedPaymentState,
            total,
            categoryRowsTotalCents
        );
        return {
            produto: row.name,
            variacao: row.specLine,
            total: Math.max(0, Math.round(total)),
            entrada: Math.max(0, Math.round(rowMixedPaymentState?.cashCents || 0)),
        };
    });

    for (let index = 0; index < categoryRows.length; index += 1) {
        const row = categoryRows[index];
        const total = row.price * row.quantity;
        const plans = await calculateInstallments(total, 12);
        const pixPlan = plans[0];
        const qtyLabel = row.quantity > 1 ? ` (${row.quantity}x)` : '';
        const featureSummary = buildSharedPhoneFeatureSummary(row.product);
        const colors = normalizeSharedColors(row.colors);

        if (index > 0) {
            lines.push('━━━━━━━━━━━━━━━━━━━━━━');
            lines.push('');
        }

        lines.push(`${index + 1}. ${row.name}${qtyLabel}`);
        if (featureSummary) lines.push(`   ${featureSummary}`);
        if (row.specLine && row.specLine !== 'Opcao disponivel') lines.push(`   📱 ${row.specLine}`);
        lines.push(`   💰 ${brl(pixPlan?.total ?? total)} à vista no PIX`);
        if (includeInstallments) {
            const standardCardPlan = plans.find(plan => plan.installments === 12);
            if (!standardCardPlan) {
                throw new Error('Não foi possível consultar a taxa de cartão em 12x para o orçamento.');
            }
            lines.push(`   💳 Cartão: 12x de ${brl(standardCardPlan.value)} (total ${brl(standardCardPlan.total)})`);
            const rowMixedPaymentState = buildRowMixedPaymentState(
                options.mixedPaymentState,
                total,
                categoryRowsTotalCents
            );
            const hasCustomPayment = Boolean(
                rowMixedPaymentState?.selectedInstallment
                || (Number(rowMixedPaymentState?.cashCents || 0) > 0
                    && Number(rowMixedPaymentState?.cashCents || 0) < total)
            );
            if (hasCustomPayment && !shouldTotalize) {
                const paymentStartIndex = lines.length;
                appendMixedPaymentLines(
                    lines,
                    total,
                    rowMixedPaymentState,
                    row.name,
                    row.specLine,
                    calculatorItems
                );
                if (lines.length >= paymentStartIndex + 3) {
                    lines.splice(lines.length - 3, 3);
                }
            }
        }
        lines.push(`   🎨 Cores: ${colors.length > 0 ? colors.join(', ') : 'Consultar'}`);
        lines.push(`   🔗 ${row.url}`);
        lines.push('');
    }

    if (!shouldTotalize && includeCalculatorLink && calculatorItems.length > 0) {
        const firstItem = calculatorItems[0];
        const firstState = buildRowMixedPaymentState(
            options.mixedPaymentState,
            firstItem.total,
            categoryRowsTotalCents
        );
        appendCalculatorLink(
            lines,
            firstItem.total,
            firstItem.entrada,
            firstState?.selectedInstallment,
            firstItem.produto,
            firstItem.variacao,
            calculatorItems,
            ''
        );
        lines.push('');
    }

    if (shouldTotalize) {
        const totalBudgetCents = options.totalBudgetCents ?? categoryRows.reduce((sum, row) => sum + row.price * row.quantity, 0);
        const plans = await calculateInstallments(totalBudgetCents, 12);
        const pixPlan = plans[0];

        lines.push('━━━━━━━━━━━━━━━━━━━━━━');
        lines.push('Resumo somado');
        lines.push(`💰 Total à vista no PIX: ${brl(pixPlan?.total ?? totalBudgetCents)}`);
        if (includeInstallments) {
            const standardCardPlan = plans.find(plan => plan.installments === 12);
            if (!standardCardPlan) {
                throw new Error('Não foi possível consultar a taxa de cartão em 12x para o orçamento.');
            }
            lines.push(`💳 Cartão: 12x de ${brl(standardCardPlan.value)} (total ${brl(standardCardPlan.total)})`);
            if (options.mixedPaymentState?.selectedInstallment
                || Number(options.mixedPaymentState?.cashCents || 0) > 0
                    && Number(options.mixedPaymentState?.cashCents || 0) < totalBudgetCents) {
                appendMixedPaymentLines(lines, totalBudgetCents, options.mixedPaymentState, 'Orcamento somado', `${categoryRows.length} aparelho(s)`, calculatorItems);
                if (!includeCalculatorLink && lines.length >= 3) {
                    lines.splice(lines.length - 3, 3);
                }
            } else if (includeCalculatorLink) {
                appendCalculatorLink(lines, totalBudgetCents, 0, null, 'Orcamento somado', `${categoryRows.length} aparelho(s)`, calculatorItems);
            }
        } else if (includeCalculatorLink) {
            appendCalculatorLink(
                lines,
                totalBudgetCents,
                Math.max(0, options.mixedPaymentState?.cashCents || 0),
                options.mixedPaymentState?.selectedInstallment,
                'Orcamento somado',
                `${categoryRows.length} aparelho(s)`,
                calculatorItems
            );
        }
        lines.push('');
    }

    return lines.filter(line => !line.startsWith('Modo: ')).join('\n').trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// ADMIN: calculadora completa (todas as formas de pagamento)
// cart-full-calculator-copy-v1: copia exatamente o que o simulador do carrinho mostra
// (mesmas taxas e a mesma entrada), sem recalcular por outro caminho.
// ─────────────────────────────────────────────────────────────────────────────

async function versionColors(product: any): Promise<string[]> {
    const own = formatSharedColor(getBudgetVariantColor(product));
    try {
        const groups = await fetchSiblingBudgetVariantGroups(product);
        const key = getProductBudgetGroupKey(product);
        const group = groups.find(entry => entry.key === key);
        const colors = normalizeSharedColors(group?.colors?.length ? group.colors : [own].filter(Boolean));
        return colors.length ? colors : normalizeSharedColors([own].filter(Boolean));
    } catch {
        return normalizeSharedColors([own].filter(Boolean));
    }
}

export async function generateFullCalculatorText(
    items: Array<{ product: any; unit_price: number; quantity: number }>,
    options: { totalBudgetCents: number; mixedPaymentState?: MixedPaymentState | null; includeCalculatorLink?: boolean }
): Promise<string> {
    const total = Math.max(0, Math.round(options.totalBudgetCents));
    if (!items.length || total <= 0) throw new Error('Nada para calcular.');
    const lines: string[] = ['🧮 *Simulação de pagamento*', `📅 ${formatDate()}`, ''];

    for (const item of items) {
        const { product, unit_price, quantity } = item;
        const name = getBudgetVariantName(product);
        const label = getBudgetVariantLabel(product);
        const colors = await versionColors(product);
        lines.push(`📱 *${name}*${quantity > 1 ? ` (${quantity} un.)` : ''}`);
        if (label !== 'Opcao disponivel') lines.push(`💾 ${label}`);
        lines.push(`🎨 ${colors.length > 1 ? 'Cores' : 'Cor'}: ${colors.length ? colors.join(', ') : 'Consultar'}`);
        if (items.length > 1) lines.push(`💰 ${brl(unit_price * quantity)}`);
        lines.push('');
    }

    const plans = await calculateInstallments(total, 12);
    const cashPrice = plans[0]?.total ?? total;
    const state = options.mixedPaymentState;
    const entry = Math.min(total, Math.max(0, Math.round(state?.cashCents || 0)));
    const cardCents = Math.max(0, total - entry);
    const cardOptions = (state?.cardOptions || [])
        .filter(option => option.installments >= 1 && option.installments <= 12)
        .sort((a, b) => a.installments - b.installments);

    lines.push('━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(`💰 *À vista no Pix/Dinheiro: ${brl(cashPrice)}*`);
    if (entry > 0 && cardCents > 0) {
        lines.push('');
        lines.push(`💵 Entrada (Pix/Dinheiro): ${brl(entry)}`);
        lines.push(`💳 Restante no cartão: ${brl(cardCents)}`);
    }

    if (cardCents > 0) {
        if (!cardOptions.length) throw new Error('Não foi possível consultar as taxas do cartão.');
        lines.push('');
        lines.push(entry > 0 ? '💳 *Restante no cartão:*' : '💳 *Cartão de crédito:*');
        for (const option of cardOptions) {
            const head = option.installments === 1
                ? `1x de ${brl(option.totalWithFee)}`
                : `${option.installments}x de ${brl(option.monthlyValue)}`;
            const totalLine = entry > 0
                ? `total ${brl(entry + option.totalWithFee)} com a entrada`
                : `total ${brl(option.totalWithFee)}`;
            lines.push(`${head} (${totalLine})`);
        }
    }

    if (options.includeCalculatorLink) {
        appendCalculatorLink(lines, total, entry, state?.selectedInstallment ?? null,
            items.length === 1 ? getBudgetVariantName(items[0].product) : 'Orcamento somado',
            items.length === 1 ? getBudgetVariantSpecLine(items[0].product) : `${items.length} item(ns)`, undefined, '');
    }

    return lines.join('\n').trim();
}

// ─────────────────────────────────────────────────────────────────────────────
// CLIENT: New order text
// ─────────────────────────────────────────────────────────────────────────────

export interface ClientOrderItem {
    product: any;
    unit_price: number;
    quantity: number;
    selected_color?: string;
    selected_memory?: string; // RAM/Storage chosen by client
}

export interface ClientOrderOptions {
    delivery: { type: 'pickup' | 'delivery'; shippingOption?: any };
    paymentLabel: string;   // e.g. "PIX" or "Cartão de Crédito 12x"
    grandTotal: number;     // centavos
    address?: string;       // optional free-text address
}

export function generateClientOrderText(
    items: ClientOrderItem[],
    opts: ClientOrderOptions
): string {
    const { delivery, paymentLabel, grandTotal, address } = opts;

    const lines: string[] = [
        '🛒 *Novo Pedido - Mercado do Vale*',
        `📅 ${formatDate()}`,
        '',
        'ITENS:',
    ];

    for (const item of items) {
        const { product, unit_price, quantity, selected_color, selected_memory } = item;
        const variantParts = [selected_memory, selected_color].filter(Boolean).join(' • ');
        const variantLabel = variantParts ? ` — ${variantParts}` : '';
        const qtyLabel = quantity > 1 ? ` (x${quantity})` : '';

        lines.push(`* ${product.name}${variantLabel}${qtyLabel}  ${formatPrice(unit_price * quantity)}`);
        lines.push(`  🔗 ${getProductUrl(product)}`);
    }

    lines.push('');
    lines.push(`💰 *Pagamento:* ${paymentLabel}`);

    if (delivery.type === 'delivery' && delivery.shippingOption) {
        const freight = formatPrice(Math.round((delivery.shippingOption.price ?? 0) * 100));
        lines.push(`🚚 *Entrega:* ${delivery.shippingOption.name} — ${freight}`);
    } else {
        lines.push('🏪 *Retirada na loja*');
    }

    if (address?.trim()) {
        lines.push(`📍 *Endereço:* ${address.trim()}`);
    }

    lines.push('');
    lines.push(`*Total: ${formatPrice(grandTotal)}*`);

    return lines.join('\n');
}
