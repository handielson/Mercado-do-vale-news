import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
    Store, Save, ExternalLink, RefreshCw, Key, ShieldCheck, AlertCircle,
    Package, Search, ChevronDown, ChevronRight, ToggleLeft, ToggleRight,
    Upload, Check, X, Loader2, Tag, Download, Calculator, ShoppingBag, Printer, DollarSign, Pencil, Trash2, Image as ImageIcon, Video
} from 'lucide-react';
import { toast } from 'sonner';
import { getCompanyData, saveCompanyData } from '../../../services/companyService';
import { vpsApiService } from '../../../services/vpsApiService';
import { shopeeProductService } from '../../../services/shopeeProducts';
import { scanShopeeCatalogLinks } from '../../../services/shopeeCatalogLinkScanner';
import {
    createShopeeConnection,
    listShopeeConnections,
    normalizeShopeeConnectionId,
    PRIMARY_SHOPEE_CONNECTION_ID,
    withShopeeConnection,
    type ShopeeConnection,
} from '../../../services/shopeeConnections';
import { Company } from '../../../types/company';
import ShopeeOrdersTab from './components/ShopeeOrdersTab';
import ShopeePrintersTab from './components/ShopeePrintersTab';
import ShopeeFinanceTab from './components/ShopeeFinanceTab';
import ShopeeTokenStatusCard from './components/ShopeeTokenStatusCard';
import { NcmSearchWidget } from '../../../components/admin/NcmSearchWidget';
import { InmetroWidget } from '../../../components/admin/InmetroWidget';
import { fetchBlingProductDetail } from '../../../services/blingService';
import { resolveShopeeSyncDefaults } from './shopeeSyncDefaults.js';
import { normalizeShopeeDescription } from '../../../services/shopeeDescription.js';
import {
    applyShopeeStockFields,
    buildShopeeAddItemStockVariants,
    buildShopeeUpdateStockPayload,
    extractShopeeLocationIds,
    isShopeeSellerStockConstraintError,
} from './shopeeStockPayloads.js';
import {
    buildCategoryTree,
    getCategoryChildren,
    getCategoryPathLabel,
    isLeafCategory,
    searchShopeeCategories,
    suggestShopeeCategories,
} from './shopeeCategoryHelpers.js';
import {
    buildShopeeTemplateAttributeValues,
    findShopeeTemplateCategory,
    resolveShopeeFieldTemplate,
} from './shopeeFieldTemplates.js';
import { shopeeTemplateService } from '../../../services/shopeeTemplateService';
import { modelService } from '../../../services/models';
import {
    analyzeShopeeTitleSafety,
    alignShopeeAttributeDefaultsToOptions,
    applyShopeeTemplateToProduct,
    mergeShopeeAttributeDefaults,
    resolveBestShopeeTemplate,
    resolveUniversalShopeeAttributeDefaults,
} from '../../../services/shopeeTemplateEngine';
import type { ShopeeTemplate } from '../../../types/shopee-template';
import {
    evaluateShopeeAutoPublishReadiness,
    summarizeShopeeAutoPublishReadiness,
} from '../../../services/shopeeAutoPublishReadiness';
import type { ShopeeAutoPublishReadiness } from '../../../services/shopeeAutoPublishReadiness';
import {
    buildShopeeVariationParentIdentity,
    buildShopeeVariationModels,
    detectShopeeVariationDimensions,
    groupShopeeVariationCandidates,
    normalizeShopeeVariationGroupForPublish,
    suggestShopeeVariationGroupByName,
    validateShopeeVariationGroup,
} from '../../../services/shopeeVariationEngine';
import {
    findExistingShopeeItemIdForGroup,
    getMissingShopeeVariationSkus,
    mergeShopeeModelIdsBySku,
    matchShopeeModelsBySku,
    shouldInitTierVariationForExistingItem,
} from '../../../services/shopeeVariationLinking';
import { buildShopeeOfferVariationGroups } from '../../../services/shopeeOfferMapping';
import type { ShopeeVariationGroup } from '../../../types/shopee-variation';
import { isArchivedProductRecord } from '../../../utils/localProductVisibility';
import { getShopeeBulkEffectiveStock, hasShopeeBulkPublishStock } from '../../../utils/shopeeBulkEligibility';
import { buildMarketplaceParentGallery, collectMarketplaceProductImages } from '../../../services/marketplaceParentGallery.js';
import { getShopeeAnatelAttributeState } from './shopeeAttributeResolver.js';

// ─── Types ────────────────────────────────────────────────────────────────────
export interface ShopeeProduct {
    id: string;
    product_id: string;
    shopee_item_id: number | null;
    shopee_category_id: number | null;
    shopee_category_name: string | null;
    shopee_price: number | null;
    status: 'active' | 'inactive' | 'not_synced';
    last_synced_at: string | null;
    // joined from products table
    name?: string;
    sku?: string;
    images?: string[];
    price_retail?: number;
    price_cost?: number;
    category_slug?: string;
    inmetro_certificate?: string;
    ncm?: string;
    description?: string;
    brand?: string;
    bling_id?: number | string | null;
    bling_parent_id?: number | string | null;
    video_url?: string | null;
    stock_quantity?: number;
    variation_stock_quantity?: number;
    track_inventory?: boolean;
    parent_id?: string | null;
    is_parent?: boolean | number | null;
    is_combo?: boolean | number | null;
    combo_children?: Array<{ id: string; quantity?: number }>;
    offer_type?: 'quantity_kit' | 'product_combo' | null;
    offer_parent_product_id?: string | null;
    offer_visibility?: 'visible' | 'hidden';
    shopee_strategy?: 'variation' | 'separate_item' | null;
    shopee_offer_status?: string | null;
    shopee_offer_error?: string | null;
    specs?: Record<string, any> | null;
    eans?: string[];
    weight_kg?: number;
    shipping_weight?: number;
    shipping_length?: number;
    shipping_width?: number;
    shipping_height?: number;
    dimensions?: {
        width_cm?: number;
        height_cm?: number;
        depth_cm?: number;
    } | string | null;
    model_id?: string | null;
}

export interface LocalProduct {
    id: string;
    name: string;
    sku: string;
    images: string[];
    price_retail: number;
    price_cost: number;
    category_slug: string;
    inmetro_certificate?: string;
    ncm?: string;
    description?: string;
    brand?: string;
    bling_id?: number | string | null;
    bling_parent_id?: number | string | null;
    video_url?: string | null;
    stock_quantity?: number;
    track_inventory?: boolean;
    parent_id?: string | null;
    is_parent?: boolean | number | null;
    is_combo?: boolean | number | null;
    combo_children?: Array<{ id: string; quantity?: number }>;
    offer_type?: 'quantity_kit' | 'product_combo' | null;
    offer_parent_product_id?: string | null;
    offer_visibility?: 'visible' | 'hidden';
    shopee_strategy?: 'variation' | 'separate_item' | null;
    shopee_offer_status?: string | null;
    shopee_offer_error?: string | null;
    specs?: Record<string, any> | null;
    eans?: string[];
    weight_kg?: number;
    shipping_weight?: number;
    shipping_length?: number;
    shipping_width?: number;
    shipping_height?: number;
    dimensions?: {
        width_cm?: number;
        height_cm?: number;
        depth_cm?: number;
    } | string | null;
    shopee_item_id?: number | null;
    model_id?: string | null;
    shopee_category_id?: number | null;
    shopee_category_name?: string | null;
}

type Tab = 'config' | 'products' | 'bulk' | 'orders' | 'finance' | 'printers';
type Filter = 'all' | 'synced' | 'not_synced' | 'inactive';
type BulkRunItemStatus = 'queued' | 'active' | 'published' | 'skipped' | 'failed';
type BulkAutoFilter = 'all' | 'ready' | 'review';
type SyncStepStatus = 'idle' | 'running' | 'done' | 'error' | 'skipped';
type SyncStepKey =
    | 'validate'
    | 'download_images'
    | 'upload_images'
    | 'prepare_video'
    | 'upload_video'
    | 'publish_item'
    | 'update_stock'
    | 'save_link';

type BulkRunItem = {
    productId: string;
    name: string;
    sku?: string;
    status: BulkRunItemStatus;
    message?: string;
};

export type ShopeeBulkAutoPreset = {
    templateId?: string;
    categoryId: number;
    categoryName?: string;
};

type EditableImage = {
    image_id?: string;
    image_url?: string;
    data_url?: string;
    file_name?: string;
};

type EditableVideo = {
    video_id?: string;
    thumbnail_url?: string;
    video_url?: string;
    data_url?: string;
    file_name?: string;
};

type SyncDebugEntry = {
    stage: string;
    timestamp: string;
    payload: string;
};

type SyncStep = {
    key: SyncStepKey;
    label: string;
    status: SyncStepStatus;
    detail?: string;
};

type SyncResult = {
    status: 'success' | 'error';
    itemId?: number | null;
    message?: string;
    publishedProductIds?: string[];
};

type ShopeeAttributeOption = {
    value_id: number;
    label: string;
    raw_name: string;
    original_value_name: string;
};

type ShopeeAttributeField = {
    attribute_id: number;
    label: string;
    mandatory: boolean;
    input_kind: 'select' | 'multiselect' | 'text' | 'searchable';
    attribute_value_list: ShopeeAttributeOption[];
    raw_input_type?: string | number;
    support_search_value?: boolean;
    attribute_unit_list?: string[];
};

type ShopeeBrandOption = {
    brand_id: number;
    label: string;
    original_brand_name: string;
};

// ─── Helper ───────────────────────────────────────────────────────────────────
const fmt = (cents: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100);

const SHOPEE_SYNC_STEP_DEFINITIONS: Array<Omit<SyncStep, 'status' | 'detail'>> = [
    { key: 'validate', label: 'Validando categoria e atributos' },
    { key: 'download_images', label: 'Baixando fotos' },
    { key: 'upload_images', label: 'Enviando fotos a Shopee' },
    { key: 'prepare_video', label: 'Preparando video' },
    { key: 'upload_video', label: 'Enviando video a Shopee' },
    { key: 'publish_item', label: 'Publicando anuncio' },
    { key: 'update_stock', label: 'Atualizando estoque/preco' },
    { key: 'save_link', label: 'Salvando vinculo local' },
];

function createShopeeSyncSteps(): SyncStep[] {
    return SHOPEE_SYNC_STEP_DEFINITIONS.map((step) => ({ ...step, status: 'idle' }));
}

const SHOPEE_WARRANTY_TYPE_ATTRIBUTE_IDS = new Set([100370]);
const SHOPEE_SUPPLIER_WARRANTY_OPTION: ShopeeAttributeOption = {
    value_id: 2437,
    label: 'Garantia do Fornecedor',
    raw_name: 'Supplier Warranty',
    original_value_name: 'Supplier Warranty',
};
const SHOPEE_ATTRIBUTE_FALLBACK_UNITS: Record<number, string> = {
    101029: 'Piece',
};
const SHOPEE_ATTRIBUTE_FALLBACK_VALUES: Record<number, Array<{ match: string; value_id: number; original_value_name: string }>> = {
    100413: [
        { match: 'Novo', value_id: 0, original_value_name: 'New' },
        { match: 'New', value_id: 0, original_value_name: 'New' },
    ],
};
const SHOPEE_ATTRIBUTE_RETRY_PROTECTED_OPTIONAL_IDS = new Set([
    100942, // Dimensoes do Produto
    100121, // Duracao da Garantia
    101029, // Tamanho do Pacote
    100999, // Quantidade
    100134, // Material
]);

function normalizePositiveId(value: unknown): number | null {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

async function fetchAllVpsProducts(params: Parameters<typeof vpsApiService.getProducts>[0] = {}): Promise<any[]> {
    const pageSize = 500;
    const maxProducts = 20000;
    const byId = new Map<string, any>();

    for (let offset = 0; offset < maxProducts; offset += pageSize) {
        const page = await vpsApiService.getProducts({
            ...params,
            limit: pageSize,
            offset,
        }) || [];
        const sizeBefore = byId.size;
        for (const product of page) {
            const key = String(product?.id || product?.sku || `${offset}:${byId.size}`);
            byId.set(key, product);
        }

        if (page.length < pageSize || byId.size === sizeBefore) break;
    }

    return Array.from(byId.values());
}

function normalizeProductDimensions(value: unknown): LocalProduct['dimensions'] {
    if (!value) return null;
    if (typeof value === 'string') {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
        } catch {
            return null;
        }
    }
    return typeof value === 'object' && !Array.isArray(value) ? value as LocalProduct['dimensions'] : null;
}

function isBulkUpdateCandidate(product: Pick<ShopeeProduct, 'shopee_item_id'>): boolean {
    return Boolean(normalizePositiveId(product.shopee_item_id));
}

function readPositiveSpecValue(specs: Record<string, any> | null | undefined, keys: string[]): number {
    const nestedDimensions = normalizeProductDimensions(specs?.dimensions) as Record<string, any> | null;
    for (const key of keys) {
        const direct = Number(specs?.[key]);
        if (Number.isFinite(direct) && direct > 0) return direct;

        const nested = Number(nestedDimensions?.[key]);
        if (Number.isFinite(nested) && nested > 0) return nested;
    }
    return 0;
}

function normalizeLookupText(value: unknown): string {
    return String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

function ensureWarrantyTypeOptions(attributeId: number, options: ShopeeAttributeOption[]): ShopeeAttributeOption[] {
    if (!SHOPEE_WARRANTY_TYPE_ATTRIBUTE_IDS.has(attributeId)) return options;

    const hasSupplierWarranty = options.some((option) =>
        option.value_id === SHOPEE_SUPPLIER_WARRANTY_OPTION.value_id ||
        normalizeLookupText(option.raw_name) === 'supplier warranty' ||
        normalizeLookupText(option.original_value_name) === 'supplier warranty'
    );

    if (hasSupplierWarranty) return options;

    return [SHOPEE_SUPPLIER_WARRANTY_OPTION, ...options];
}

function translateShopeeText(entity: any, fallbackKeys: string[] = []): string {
    if (Array.isArray(entity?.multi_lang)) {
        const localized = entity.multi_lang.find((entry: any) => {
            const language = String(entry?.language || '').toLowerCase();
            return language === 'pt-br' || language === 'pt_br' || language.startsWith('pt');
        });
        if (typeof localized?.value === 'string' && localized.value.trim()) {
            return localized.value.trim();
        }
    }

    for (const key of fallbackKeys) {
        const value = entity?.[key];
        if (typeof value === 'string' && value.trim()) {
            return value.trim();
        }
    }

    return '';
}

function extractShopeeAttributeTree(data: any): any[] {
    if (Array.isArray(data?.response?.attribute_list)) {
        return data.response.attribute_list;
    }

    if (Array.isArray(data?.response?.attribute_tree)) {
        return data.response.attribute_tree;
    }

    if (Array.isArray(data?.response?.list)) {
        const entryWithTree = data.response.list.find((entry: any) => Array.isArray(entry?.attribute_tree));
        if (entryWithTree?.attribute_tree) {
            return entryWithTree.attribute_tree;
        }
    }

    return [];
}

function normalizeShopeeAttributes(data: any): ShopeeAttributeField[] {
    return extractShopeeAttributeTree(data)
        .map((attr: any) => {
            const rawInputType = attr?.attribute_info?.input_type ?? attr?.input_type ?? attr?.attribute_type ?? '';
            const inputTypeText = String(rawInputType).toUpperCase();
            const attributeUnitList = Array.isArray(attr?.attribute_info?.attribute_unit_list)
                ? attr.attribute_info.attribute_unit_list.map((unit: any) => String(unit || '').trim()).filter(Boolean)
                : [];
            const options: ShopeeAttributeOption[] = Array.isArray(attr?.attribute_value_list)
                ? attr.attribute_value_list
                    .map((option: any) => {
                        const label =
                            translateShopeeText(option, ['display_attribute_value', 'display_value_name', 'name', 'original_value_name']) ||
                            String(option?.value_id || '').trim();
                        return {
                            value_id: Number(option?.value_id) || 0,
                            label,
                            raw_name: String(option?.name || option?.display_attribute_value || label).trim(),
                            original_value_name: String(option?.original_value_name || option?.name || option?.display_attribute_value || label).trim(),
                        };
                    })
                    .filter((option: ShopeeAttributeOption) => option.label)
                : [];
            const normalizedOptions = ensureWarrantyTypeOptions(Number(attr?.attribute_id) || 0, options);

            const allowsMultiple =
                inputTypeText.includes('MULTIPLE') ||
                attr?.multiple_select === true ||
                attr?.is_multiple === true ||
                attr?.multiple_enter === true;

            const supportSearchValue = Boolean(attr?.attribute_info?.support_search_value);

            let inputKind: ShopeeAttributeField['input_kind'];
            if (supportSearchValue) {
                inputKind = 'searchable';
            } else if (normalizedOptions.length > 0) {
                inputKind = allowsMultiple ? 'multiselect' : 'select';
            } else {
                inputKind = 'text';
            }

            return {
                attribute_id: Number(attr?.attribute_id) || 0,
                label:
                    translateShopeeText(attr, ['display_attribute_name', 'name', 'original_attribute_name']) ||
                    `Atributo ${attr?.attribute_id || ''}`.trim(),
                mandatory: Boolean(attr?.mandatory ?? attr?.is_mandatory),
                input_kind: inputKind,
                attribute_value_list: normalizedOptions,
                raw_input_type: rawInputType,
                support_search_value: supportSearchValue,
                attribute_unit_list: attributeUnitList,
            } satisfies ShopeeAttributeField;
        })
        .filter((attr: ShopeeAttributeField) => Number.isFinite(attr.attribute_id) && attr.attribute_id > 0);
}

function normalizeShopeeBrandOptions(data: any): ShopeeBrandOption[] {
    const rawList = Array.isArray(data?.response?.brand_list)
        ? data.response.brand_list
        : Array.isArray(data?.response?.list)
            ? data.response.list
            : [];

    return rawList
        .map((brand: any) => {
            const label =
                translateShopeeText(brand, ['display_brand_name', 'brand_name', 'name', 'original_brand_name']) ||
                String(brand?.brand_id || '').trim();
            return {
                brand_id: Number(brand?.brand_id) || 0,
                label,
                original_brand_name: String(brand?.original_brand_name || brand?.brand_name || brand?.name || label).trim(),
            };
        })
        .filter((brand: ShopeeBrandOption) => brand.brand_id > 0 && brand.label);
}

function findShopeeBrandOption(options: ShopeeBrandOption[], brandName: string | undefined): ShopeeBrandOption | null {
    const target = normalizeLookupText(brandName);
    if (!target) return null;
    return options.find((option) =>
        normalizeLookupText(option.label) === target ||
        normalizeLookupText(option.original_brand_name) === target
    ) || null;
}

function isShopeeAttributeValidationError(message: unknown): boolean {
    const normalized = String(message || '').toLowerCase();
    return normalized.includes('attribute info is invalid') ||
        normalized.includes('classification.attribute') ||
        normalized.includes('correct attribute value');
}

const SHOPEE_SEARCHABLE_ATTRIBUTE_VALUE_PREFIX = '__shopee_searchable_value__:';

function encodeShopeeSearchableAttributeValue(valueId: number, valueName: string): string {
    return `${SHOPEE_SEARCHABLE_ATTRIBUTE_VALUE_PREFIX}${JSON.stringify({
        value_id: Number(valueId) || 0,
        value_name: String(valueName || '').trim(),
    })}`;
}

function decodeShopeeSearchableAttributeValue(value: unknown): { value_id: number; value_name: string } | null {
    const raw = String(value || '');
    if (!raw.startsWith(SHOPEE_SEARCHABLE_ATTRIBUTE_VALUE_PREFIX)) return null;

    try {
        const parsed = JSON.parse(raw.slice(SHOPEE_SEARCHABLE_ATTRIBUTE_VALUE_PREFIX.length));
        const valueId = Number(parsed?.value_id) || 0;
        const valueName = String(parsed?.value_name || '').trim();
        if (!valueId || !valueName) return null;
        return { value_id: valueId, value_name: valueName };
    } catch {
        return null;
    }
}

function getShopeeAttributeDisplayValue(value: unknown): string {
    const decoded = decodeShopeeSearchableAttributeValue(value);
    return decoded?.value_name || String(value || '');
}

function getShopeeOptionFormValue(option: ShopeeAttributeOption): string {
    return option.original_value_name || option.raw_name || option.label || String(option.value_id || '');
}

function getShopeeSelectFormValue(attr: ShopeeAttributeField, value: string): string {
    const normalizedValue = normalizeLookupText(value);
    if (!normalizedValue) return '';
    const option = attr.attribute_value_list.find((candidate) =>
        normalizeLookupText(candidate.original_value_name) === normalizedValue ||
        normalizeLookupText(candidate.raw_name) === normalizedValue ||
        normalizeLookupText(candidate.label) === normalizedValue ||
        normalizeLookupText(candidate.value_id) === normalizedValue
    );
    return option ? getShopeeOptionFormValue(option) : value;
}

function isDimensionText(value: unknown): boolean {
    return /\d+\s*x\s*\d+(?:\s*x\s*\d+)?(?:\s*(?:cm|centimetro|centimetros))?/i.test(String(value || '').trim());
}

function normalizeShopeeAttributeEntryForPayload(attr: ShopeeAttributeField, entry: string): string {
    const normalizedEntry = String(entry || '').trim();
    const units = Array.isArray(attr.attribute_unit_list) ? attr.attribute_unit_list : [];
    const acceptsPiece = units.some((unit) => String(unit || '').toLowerCase() === 'piece');
    if (Number(attr.attribute_id) === 101029 && acceptsPiece && isDimensionText(normalizedEntry)) {
        return '1 Piece';
    }
    return normalizedEntry;
}

function buildShopeeAttributeValuePayload(attr: ShopeeAttributeField, entry: string): { value_id: number; original_value_name: string; value_unit?: string } {
    const searchableValue = decodeShopeeSearchableAttributeValue(entry);
    if (searchableValue) {
        return {
            value_id: searchableValue.value_id,
            original_value_name: searchableValue.value_name,
        };
    }

    const fallbackValue = (SHOPEE_ATTRIBUTE_FALLBACK_VALUES[Number(attr.attribute_id)] || [])
        .find((candidate) => normalizeLookupText(candidate.match) === normalizeLookupText(entry));
    if (fallbackValue) {
        return {
            value_id: fallbackValue.value_id,
            original_value_name: fallbackValue.original_value_name,
        };
    }

    const option = attr.attribute_value_list.find((candidate) =>
        candidate.raw_name === entry ||
        candidate.original_value_name === entry ||
        candidate.label === entry ||
        String(candidate.value_id) === entry
    );
    if (option) {
        return {
            value_id: option.value_id || 0,
            original_value_name: option.original_value_name || option.raw_name || option.label || entry,
        };
    }

    const units = Array.isArray(attr.attribute_unit_list) ? attr.attribute_unit_list.filter(Boolean) : [];
    if (units.length > 0) {
        const normalizedEntry = String(entry || '').trim();
        const preferredUnit = SHOPEE_ATTRIBUTE_FALLBACK_UNITS[Number(attr.attribute_id)];
        const matchingUnit = units
            .slice()
            .sort((a, b) => b.length - a.length)
            .find((unit) => {
                const escaped = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                return new RegExp(`(?:\\s|^)${escaped}\\s*$`, 'i').test(normalizedEntry);
            }) || units.find((unit) => unit.toLowerCase() === String(preferredUnit || '').toLowerCase()) || units[0];
        const withoutUnit = normalizedEntry
            .replace(new RegExp(`${matchingUnit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '')
            .trim();

        return {
            value_id: 0,
            original_value_name: withoutUnit || normalizedEntry,
            value_unit: matchingUnit,
        };
    }

    return {
        value_id: 0,
        original_value_name: entry,
    };
}

function getShopeeNativeConditionAttributeValue(attr: ShopeeAttributeField): string | null {
    if (Number(attr.attribute_id) !== 100413) return null;
    return 'Novo';
}

function withShopeeNativeConditionAttributeDefault(
    attributes: ShopeeAttributeField[],
    values: Record<number, string | string[]>
): Record<number, string | string[]> {
    const hasNativeConditionAttribute = (attributes || []).some((attr) => Number(attr.attribute_id) === 100413);
    if (!hasNativeConditionAttribute || hasFilledAttributeValue(values[100413])) return values;
    return {
        ...values,
        100413: 'Novo',
    };
}

function shouldSkipShopeeAttributePayload(attr: ShopeeAttributeField, fieldTemplate: any | null): boolean {
    const strictAttributeIds = Array.isArray(fieldTemplate?.strict_attribute_ids)
        ? new Set(fieldTemplate.strict_attribute_ids.map((id: unknown) => Number(id)))
        : null;
    if (strictAttributeIds && !strictAttributeIds.has(Number(attr.attribute_id))) return true;
    return false;
}

function shouldPruneShopeeOptionalCustomAttribute(
    attr: any,
    mandatoryAttributeIds: Set<number>,
    protectedAttributeIds: Set<number>
): boolean {
    const attributeId = Number(attr?.attribute_id);
    if (mandatoryAttributeIds.has(attributeId)) return false;
    if (protectedAttributeIds.has(attributeId)) return false;
    const values = Array.isArray(attr?.attribute_value_list) ? attr.attribute_value_list : [];
    const hasCustomValue = values.some((value: any) => Number(value?.value_id || 0) === 0);
    if (!hasCustomValue) return false;
    return true;
}

function pruneOptionalCustomAttributePayload(payload: Record<string, any>, attributes: ShopeeAttributeField[]) {
    const mandatoryAttributeIds = new Set(
        (attributes || [])
            .filter((attr) => attr.mandatory)
            .map((attr) => Number(attr.attribute_id))
    );
    const anatel = getShopeeAnatelAttributeState(attributes, {});
    const protectedAttributeIds = new Set([
        ...SHOPEE_ATTRIBUTE_RETRY_PROTECTED_OPTIONAL_IDS,
        anatel.parentAttributeId,
        anatel.licenseAttributeId,
    ].filter((id): id is number => typeof id === 'number' && id > 0));
    const attributeList = Array.isArray(payload.attribute_list) ? payload.attribute_list : [];
    const removedAttributes: any[] = [];
    const keptAttributes = attributeList.filter((attr: any) => {
        if (!shouldPruneShopeeOptionalCustomAttribute(attr, mandatoryAttributeIds, protectedAttributeIds)) return true;
        removedAttributes.push(attr);
        return false;
    });

    return {
        payload: {
            ...payload,
            attribute_list: keptAttributes,
        },
        removedAttributes,
    };
}

function omitShopeeNativeConditionAttributeForUpdateItem(payload: Record<string, any>) {
    if (!Array.isArray(payload?.attribute_list)) return payload;
    return {
        ...payload,
        attribute_list: payload.attribute_list.filter((attr: any) => Number(attr?.attribute_id) !== 100413),
    };
}

function summarizeShopeeAttributePayloadForDebug(payload: Record<string, any>, attributes: ShopeeAttributeField[]) {
    const fieldsById = new Map(
        (attributes || []).map((field) => [Number(field.attribute_id), field])
    );
    const attributeList = Array.isArray(payload?.attribute_list) ? payload.attribute_list : [];
    const requiredAttributeIds = (attributes || [])
        .filter((field) => field.mandatory)
        .map((field) => Number(field.attribute_id))
        .filter((id) => Number.isFinite(id) && id > 0);
    const sentAttributeIds = attributeList
        .map((attr: any) => Number(attr?.attribute_id))
        .filter((id: number) => Number.isFinite(id) && id > 0);
    const missingRequiredAttributeIds = requiredAttributeIds.filter((id) => !sentAttributeIds.includes(id));
    const customValueAttributeIds: number[] = [];
    const optionalCustomAttributeIds: number[] = [];
    const enumCustomValueAttributeIds: number[] = [];
    const attributeDetails = attributeList.map((attr: any) => {
        const attributeId = Number(attr?.attribute_id);
        const field = fieldsById.get(attributeId);
        const values = Array.isArray(attr?.attribute_value_list) ? attr.attribute_value_list : [];
        const hasCustomValue = values.some((value: any) => Number(value?.value_id || 0) === 0);
        const hasCustomValueWithoutUnit = values.some((value: any) =>
            Number(value?.value_id || 0) === 0 && !String(value?.value_unit || '').trim()
        );
        const hasShopeeOptionList = Array.isArray(field?.attribute_value_list) && field.attribute_value_list.length > 0;
        const customValuesAreAllowed = !hasShopeeOptionList || [3, 5].includes(Number(field?.raw_input_type));

        if (hasCustomValue) customValueAttributeIds.push(attributeId);
        if (hasCustomValue && !field?.mandatory) optionalCustomAttributeIds.push(attributeId);
        if (hasShopeeOptionList && hasCustomValueWithoutUnit && !customValuesAreAllowed) {
            enumCustomValueAttributeIds.push(attributeId);
        }

        return {
            attribute_id: attributeId,
            label: field?.label || '',
            mandatory: Boolean(field?.mandatory),
            input_kind: field?.input_kind || '',
            raw_input_type: field?.raw_input_type ?? null,
            option_count: Array.isArray(field?.attribute_value_list) ? field.attribute_value_list.length : 0,
            values,
        };
    });

    return {
        custom_value_attribute_ids: [...new Set(customValueAttributeIds)],
        optional_custom_attribute_ids: [...new Set(optionalCustomAttributeIds)],
        enum_custom_value_attribute_ids: [...new Set(enumCustomValueAttributeIds)],
        required_attribute_ids: requiredAttributeIds,
        sent_attribute_ids: sentAttributeIds,
        missing_required_attribute_ids: missingRequiredAttributeIds,
        attributes: attributeDetails,
    };
}

function inferShopeeBrandName(product: Partial<LocalProduct> & Record<string, any>): string {
    const explicitBrand = String(product?.brand || '').trim();
    const genericBrands = new Set([
        'generica',
        'generico',
        'generic',
        'sem marca',
        'no brand',
        'nobrand',
        'marca livre',
    ]);

    if (explicitBrand && !genericBrands.has(normalizeLookupText(explicitBrand))) {
        return explicitBrand;
    }

    const source = normalizeLookupText([
        product?.name,
        product?.sku,
        product?.category_slug,
    ].filter(Boolean).join(' '));

    const rules = [
        { brand: 'Xiaomi', terms: ['xiaomi', 'redmi', 'poco'] },
        { brand: 'Apple', terms: ['apple', 'iphone', 'ipad', 'macbook'] },
        { brand: 'Samsung', terms: ['samsung', 'galaxy'] },
        { brand: 'Motorola', terms: ['motorola', 'moto g', 'moto e', 'moto edge'] },
        { brand: 'Realme', terms: ['realme'] },
        { brand: 'Oppo', terms: ['oppo'] },
        { brand: 'Vivo', terms: ['vivo'] },
        { brand: 'Huawei', terms: ['huawei', 'honor'] },
        { brand: 'LG', terms: ['lg'] },
        { brand: 'Nokia', terms: ['nokia'] },
        { brand: 'Asus', terms: ['asus', 'zenfone', 'rog phone'] },
    ];

    const matched = rules.find((rule) => rule.terms.some((term) => source.includes(term)));
    return matched?.brand || explicitBrand;
}

function hasFilledAttributeValue(value: string | string[] | undefined): boolean {
    if (Array.isArray(value)) {
        return value.some((entry) => String(entry || '').trim().length > 0);
    }
    return String(value || '').trim().length > 0;
}

function getUnselectedShopeeSearchableAttributes(
    attributes: ShopeeAttributeField[],
    attrValues: Record<number, string | string[]>
) {
    return (attributes || [])
        .filter((attr) => attr.input_kind === 'searchable')
        .flatMap((attr) => {
            const currentValue = attrValues[attr.attribute_id];
            const values = (Array.isArray(currentValue) ? currentValue : [currentValue])
                .map((entry) => String(entry || '').trim())
                .filter(Boolean);
            const unselectedValues = values.filter((entry) => !decodeShopeeSearchableAttributeValue(entry));
            if (unselectedValues.length === 0) return [];
            return [{
                attribute_id: attr.attribute_id,
                label: attr.label,
                typed_values: unselectedValues,
            }];
        });
}

function assertShopeeSearchableAttributesSelected(
    attributes: ShopeeAttributeField[],
    attrValues: Record<number, string | string[]>,
    pushSyncDebug: (stage: string, payload: unknown) => void
) {
    const unselectedAttributes = getUnselectedShopeeSearchableAttributes(attributes, attrValues);
    if (unselectedAttributes.length === 0) return;

    pushSyncDebug('attribute_validation:searchable_selection_required', {
        message: 'Alguns atributos da Shopee exigem buscar e selecionar uma opcao da lista.',
        unselected_attributes: unselectedAttributes,
    });

    const labels = unselectedAttributes.map((attr) => attr.label || `Atributo ${attr.attribute_id}`).join(', ');
    throw new Error(`Selecione uma opcao da lista da Shopee para: ${labels}`);
}

function extractModelShopeeAttributeDefaults(modelData: any): Record<string, string | string[]> {
    const templateValues = modelData?.template_values || {};
    const defaults =
        templateValues?.shopee_attribute_defaults ||
        templateValues?.shopeeAttributeDefaults ||
        modelData?.shopee_attribute_defaults ||
        modelData?.shopeeAttributeDefaults ||
        {};
    return defaults && typeof defaults === 'object' && !Array.isArray(defaults) ? defaults : {};
}

type SearchableAttributeComboboxProps = {
    attributeId: number;
    value: string;
    placeholder: string;
    connectionId?: string;
    onChange: (next: string) => void;
};

type ShopeeLinkScanSummary = {
    scannedAt: string;
    remoteItemCount: number;
    linkedProductCount: number;
    newLinkCount: number;
    existingLinkCount: number;
    unmatchedRemoteCount: number;
};

function SearchableAttributeCombobox({ attributeId, value, placeholder, connectionId = PRIMARY_SHOPEE_CONNECTION_ID, onChange }: SearchableAttributeComboboxProps) {
    const [query, setQuery] = useState<string>(getShopeeAttributeDisplayValue(value));
    const [options, setOptions] = useState<{ value_id: number; value_name: string }[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const [open, setOpen] = useState<boolean>(false);
    const containerRef = useRef<HTMLDivElement | null>(null);
    const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const focusedRef = useRef(false);
    const previousAttributeIdRef = useRef<number | null>(null);

    // Sincroniza o input quando o valor externo muda (ex.: reset entre produtos)
    useEffect(() => {
        const attributeChanged = previousAttributeIdRef.current !== attributeId;
        previousAttributeIdRef.current = attributeId;
        if (focusedRef.current && !attributeChanged) return;
        setQuery(getShopeeAttributeDisplayValue(value));
    }, [attributeId, value]);

    // Fecha o dropdown ao clicar fora
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const fetchOptions = useCallback(async (term: string) => {
        if (!attributeId) return;
        setLoading(true);
        try {
            const params = new URLSearchParams({
                attribute_id: String(attributeId),
                cursor: '0',
                limit: '100',
            });
            const trimmed = term.trim();
            if (trimmed) {
                params.set('value_name', trimmed);
                params.set('keyword', trimmed);
            }
            const res = await fetch(withShopeeConnection(`/api/shopee-catalog?action=search_attribute_values&${params}`, connectionId));
            const data = await res.json();
            if (data?.error) {
                console.error('[ShopeePage] search_attribute_values error', data);
                setOptions([]);
            } else {
                const list = Array.isArray(data?.response?.value_list) ? data.response.value_list : [];
                setOptions(list.map((entry: any) => ({
                    value_id: Number(entry?.value_id) || 0,
                    value_name: String(
                        entry?.value_name ||
                        entry?.display_value_name ||
                        entry?.original_value_name ||
                        entry?.name ||
                        ''
                    ).trim(),
                })).filter((entry: { value_name: string }) => entry.value_name));
            }
        } catch (err) {
            console.error('[ShopeePage] search_attribute_values fetch failed', err);
            setOptions([]);
        } finally {
            setLoading(false);
        }
    }, [attributeId, connectionId]);

    const scheduleFetch = useCallback((term: string) => {
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => fetchOptions(term), 300);
    }, [fetchOptions]);

    const handleFocus = () => {
        focusedRef.current = true;
        setOpen(true);
        if (options.length === 0 && !loading) {
            fetchOptions(query);
        }
    };

    const handleBlur = () => {
        focusedRef.current = false;
    };

    const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const next = event.target.value;
        setQuery(next);
        onChange(next);
        setOpen(true);
        scheduleFetch(next);
    };

    const handleSelect = (option: { value_id: number; value_name: string }) => {
        setQuery(option.value_name);
        onChange(encodeShopeeSearchableAttributeValue(option.value_id, option.value_name));
        setOpen(false);
    };

    return (
        <div ref={containerRef} className="relative">
            <input
                type="text"
                value={query}
                placeholder={placeholder}
                onChange={handleInputChange}
                onFocus={handleFocus}
                onBlur={handleBlur}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
            />
            {open && (
                <div className="absolute z-20 mt-1 w-full max-h-60 overflow-auto bg-white border border-slate-200 rounded-xl shadow-lg">
                    {loading && (
                        <div className="px-3 py-2 text-xs text-slate-500 flex items-center gap-2">
                            <Loader2 className="w-3 h-3 animate-spin" /> Buscando...
                        </div>
                    )}
                    {!loading && options.length === 0 && (
                        <div className="px-3 py-2 text-xs text-slate-400">
                            {query.trim() ? 'Nenhuma opcao encontrada. Selecione uma opcao da lista da Shopee.' : 'Digite para buscar opcoes da Shopee...'}
                        </div>
                    )}
                    {!loading && options.map((option, idx) => (
                        <button
                            type="button"
                            key={`${option.value_id}-${option.value_name}-${idx}`}
                            onClick={() => handleSelect(option)}
                            className="block w-full text-left px-3 py-2 text-sm hover:bg-orange-50"
                        >
                            {option.value_name}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

async function fetchJsonStrict(url: string, init?: RequestInit): Promise<any> {
    const res = await fetch(url, init);
    const text = await res.text();
    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    let data: any = null;
    if (text) {
        try {
            data = JSON.parse(text);
        } catch {
            data = null;
        }
    }

    if (!res.ok) {
        const lower = text.toLowerCase();
        const isHtml = contentType.includes('text/html') || lower.includes('<!doctype') || lower.includes('<html');
        const checkpoint = lower.includes('security checkpoint') || lower.includes("we're verifying your browser");

        if (checkpoint) {
            throw new Error('Checkpoint de seguranca bloqueou temporariamente a requisicao. Aguarde alguns segundos e tente novamente.');
        }

        if (isHtml) {
            throw new Error(`HTTP ${res.status}: a API retornou HTML em vez de JSON.`);
        }

        const apiMsg = data?.message || data?.error;
        throw new Error(apiMsg ? `HTTP ${res.status}: ${apiMsg}` : `HTTP ${res.status}: falha na API Shopee`);
    }

    if (data === null) {
        throw new Error('A API retornou resposta invalida (nao-JSON).');
    }

    return data;
}

async function loadShopeeCatalogForLinkScan(
    connectionId: string,
    onProgress?: (loaded: number) => void,
): Promise<{ items: any[]; total: number }> {
    const itemIds: number[] = [];
    let offset = 0;
    for (let page = 0; page < 200; page += 1) {
        const listData = await fetchJsonStrict(withShopeeConnection(
            `/api/shopee-catalog?action=get_item_list&item_status=NORMAL&page_size=100&offset=${offset}`,
            connectionId,
        ));
        const pageItems = Array.isArray(listData?.response?.item) ? listData.response.item : [];
        pageItems.forEach((item: any) => {
            const itemId = Number(item?.item_id);
            if (Number.isFinite(itemId) && itemId > 0) itemIds.push(itemId);
        });
        onProgress?.(itemIds.length);
        if (listData?.response?.has_next_page !== true || pageItems.length === 0) break;
        offset = Number(listData?.response?.next_offset ?? (offset + 100));
    }

    const uniqueIds = [...new Set(itemIds)];
    const items: any[] = [];
    for (let index = 0; index < uniqueIds.length; index += 20) {
        const batch = uniqueIds.slice(index, index + 20);
        const detailData = await fetchJsonStrict(withShopeeConnection(
            `/api/shopee-catalog?action=get_item_base_info&item_id_list=${batch.join(',')}`,
            connectionId,
        ));
        items.push(...(detailData?.response?.item_list || []));
        onProgress?.(Math.min(uniqueIds.length, index + batch.length));
    }

    const variationItems = items.filter(item => item?.has_model === true && Number(item?.item_id) > 0);
    for (let index = 0; index < variationItems.length; index += 5) {
        const batch = variationItems.slice(index, index + 5);
        const modelResponses = await Promise.all(batch.map(item =>
            fetchJsonStrict(withShopeeConnection(
                `/api/shopee-catalog?action=get_model_list&item_id=${Number(item.item_id)}`,
                connectionId,
            )),
        ));
        batch.forEach((item, batchIndex) => {
            item.models = modelResponses[batchIndex]?.response?.model || modelResponses[batchIndex]?.response?.model_list || [];
        });
    }

    return { items, total: uniqueIds.length };
}

async function buildShopeePriceList(itemId: number, originalPrice: number, connectionId = PRIMARY_SHOPEE_CONNECTION_ID): Promise<Array<{ model_id: number; original_price: number }>> {
    try {
        const modelData = await fetchJsonStrict(withShopeeConnection(`/api/shopee-catalog?action=get_model_list&item_id=${itemId}`, connectionId));
        const modelIds = (modelData?.response?.model || [])
            .map((m: any) => Number(m?.model_id))
            .filter((id: number) => Number.isFinite(id) && id > 0);

        if (modelIds.length > 0) {
            return modelIds.map((modelId: number) => ({ model_id: modelId, original_price: originalPrice }));
        }
    } catch {
        // Fallback para compatibilidade: item sem variação ou backend ainda sem get_model_list.
    }

    return [{ model_id: 0, original_price: originalPrice }];
}

function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
        reader.readAsDataURL(file);
    });
}

function buildSynologyVideoUrl(baseUrl: string | undefined, sku: string | undefined, extension: string | undefined): string {
    const cleanBase = String(baseUrl || '').trim();
    const cleanSku = String(sku || '').trim().replace(/\s+/g, '').toUpperCase();
    const cleanExt = String(extension || '.mp4').trim() || '.mp4';
    if (!cleanBase || !cleanSku) return '';
    const normalizedBase = cleanBase.endsWith('/') ? cleanBase : `${cleanBase}/`;
    const normalizedExt = cleanExt.startsWith('.') ? cleanExt : `.${cleanExt}`;
    return `${normalizedBase}${encodeURIComponent(cleanSku)}${normalizedExt}`;
}

async function readRemoteUrlAsDataUrl(url: string): Promise<string> {
    const targetUrl = /^https?:\/\//i.test(url)
        ? `/api/bling?resource=image-proxy&url=${encodeURIComponent(url)}`
        : url;
    const res = await fetch(targetUrl);
    if (!res.ok) {
        let detail = '';
        try {
            const body = await res.text();
            detail = body.slice(0, 200);
        } catch { /* ignore */ }
        console.error('[ShopeePage] readRemoteUrlAsDataUrl failed', { url, targetUrl, status: res.status, detail });
        const suffix = detail ? ` - ${detail}` : '';
        throw new Error(`Falha ao baixar midia do sistema (${res.status})${suffix}. URL: ${url}`);
    }
    const blob = await res.blob();
    const extFromType = blob.type.split('/')[1] || 'bin';
    const file = new File([blob], `media.${extFromType}`, { type: blob.type || undefined });
    return readFileAsDataUrl(file);
}

function isUnsupportedVideoUploadMessage(message: unknown): boolean {
    const normalized = String(message || '').toLowerCase();
    return normalized.includes('upload_video') && normalized.includes('nao suporta');
}

// Identifica o estado em que a Shopee aceitou o upload do video mas ainda esta
// transcodificando/validando (HTTP 408 video_upload_timeout / "ainda em processamento").
// Nesse estado o video_upload_id retornado NAO deve ser usado no add_item/update_item,
// sob risco de "invalid or expired vid". O chamador deve reenviar o upload_video.
function isShopeeVideoStillProcessingMessage(message: unknown): boolean {
    const normalized = String(message || '').toLowerCase();
    return normalized.includes('video_upload_timeout')
        || normalized.includes('ainda em processamento')
        || normalized.includes('invalid or expired vid')
        || normalized.includes('request vid is abnormal');
}

function isShopeeGtinValidationRateLimitError(message: unknown): boolean {
    const normalized = String(message || '').toLowerCase();
    return normalized.includes('rate limited') ||
        normalized.includes('validate_model_gtin') ||
        normalized.includes('1692500000');
}

function isNoGtinValue(value: string): boolean {
    const normalized = String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, ' ');
    return normalized === 'SEM GTIN' || normalized === 'SEM_GTIN' || normalized === 'NAO POSSUI' || normalized === 'ISENTO';
}

const StatusBadge = ({ status }: { status: ShopeeProduct['status'] }) => {
    if (status === 'active')
        return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-green-100 text-green-700">🟢 Ativo</span>;
    if (status === 'inactive')
        return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-700">🟡 Inativo</span>;
    return <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500">⚫ Não sincronizado</span>;
};

// ─── Main Page ────────────────────────────────────────────────────────────────
function toLocalProduct(p: ShopeeProduct): LocalProduct {
    return {
        id: p.product_id,
        name: p.name || '',
        sku: p.sku || '',
        images: p.images || [],
        price_retail: p.price_retail || 0,
        price_cost: p.price_cost || 0,
        category_slug: p.category_slug || '',
        description: p.description || '',
        brand: p.brand || '',
        bling_id: p.bling_id ?? null,
        bling_parent_id: p.bling_parent_id ?? null,
        video_url: p.video_url ?? null,
        stock_quantity: p.stock_quantity || 0,
        track_inventory: p.track_inventory !== false,
        parent_id: p.parent_id ?? null,
        is_parent: p.is_parent ?? null,
        is_combo: p.is_combo ?? null,
        combo_children: p.combo_children || [],
        offer_type: p.offer_type || null,
        offer_parent_product_id: p.offer_parent_product_id || null,
        offer_visibility: p.offer_visibility || 'visible',
        shopee_strategy: p.shopee_strategy || null,
        shopee_offer_status: p.shopee_offer_status || null,
        shopee_offer_error: p.shopee_offer_error || null,
        specs: p.specs || {},
        eans: p.eans || [],
        weight_kg: p.weight_kg,
        shipping_weight: p.shipping_weight,
        shipping_length: p.shipping_length,
        shipping_width: p.shipping_width,
        shipping_height: p.shipping_height,
        dimensions: normalizeProductDimensions(p.dimensions),
        ncm: p.ncm || '',
        shopee_item_id: p.shopee_item_id || null,
        model_id: p.model_id ?? null,
        shopee_category_id: p.shopee_category_id || null,
        shopee_category_name: p.shopee_category_name || null,
    };
}

function toLocalProductFromVpsProduct(p: any, shopeeItemId?: number | null): LocalProduct {
    return {
        id: String(p.id),
        name: p.name || '',
        sku: p.sku || '',
        images: Array.isArray(p.images) ? p.images : [],
        price_retail: Number(p.price_retail || 0),
        price_cost: Number(p.price_cost || 0),
        category_slug: p.category_slug || '',
        description: p.description || '',
        brand: p.brand || '',
        bling_id: p.bling_id ?? null,
        bling_parent_id: p.bling_parent_id ?? null,
        video_url: p.video_url ?? null,
        stock_quantity: Number(p.stock_quantity ?? 0) || 0,
        track_inventory: p.track_inventory !== false,
        parent_id: p.parent_id ?? null,
        is_parent: p.is_parent ?? null,
        is_combo: p.is_combo ?? null,
        combo_children: Array.isArray(p.combo_children) ? p.combo_children : [],
        offer_type: p.offer_type || null,
        offer_parent_product_id: p.offer_parent_product_id || null,
        offer_visibility: p.offer_visibility || 'visible',
        shopee_strategy: p.shopee_strategy || null,
        shopee_offer_status: p.shopee_offer_status || null,
        shopee_offer_error: p.shopee_offer_error || null,
        specs: p.specs || {},
        eans: Array.isArray(p.eans) ? p.eans : (Array.isArray(p.alternative_eans) && p.alternative_eans.length ? p.alternative_eans : (p.ean ? [p.ean] : [])),
        weight_kg: p.weight_kg,
        shipping_weight: p.shipping_weight,
        shipping_length: p.shipping_length,
        shipping_width: p.shipping_width,
        shipping_height: p.shipping_height,
        dimensions: normalizeProductDimensions(p.dimensions),
        ncm: p.ncm || '',
        shopee_item_id: shopeeItemId || null,
        model_id: p.model_id ?? null,
        shopee_category_id: p.shopee_category_id || null,
        shopee_category_name: p.shopee_category_name || null,
    };
}

function toShopeeProductFromVpsProduct(
    p: any,
    shopeeRecord: any,
    connectionId: string,
    variationStockQuantity = 0,
): ShopeeProduct {
    const existingShopeeItemId = normalizePositiveId(shopeeRecord?.shopee_item_id)
        || (connectionId === PRIMARY_SHOPEE_CONNECTION_ID
            ? normalizePositiveId(p.shopee_item_id)
            : null);

    return {
        id: shopeeRecord?.id || p.id,
        product_id: String(p.id),
        shopee_item_id: existingShopeeItemId,
        shopee_category_id: shopeeRecord?.shopee_category_id || null,
        shopee_category_name: shopeeRecord?.shopee_category_name || null,
        shopee_price: shopeeRecord?.shopee_price || null,
        status: shopeeRecord?.status || (existingShopeeItemId ? 'active' : 'not_synced'),
        last_synced_at: shopeeRecord?.last_synced_at || null,
        name: p.name,
        sku: p.sku,
        images: p.images,
        price_retail: p.price_retail,
        price_cost: p.price_cost || 0,
        category_slug: p.category_slug,
        description: p.description,
        brand: p.brand,
        bling_id: p.bling_id ?? null,
        bling_parent_id: p.bling_parent_id ?? null,
        video_url: p.video_url ?? null,
        stock_quantity: Number(p.stock_quantity ?? 0) || 0,
        variation_stock_quantity: variationStockQuantity,
        track_inventory: p.track_inventory !== false,
        parent_id: p.parent_id ?? null,
        is_parent: p.is_parent ?? null,
        is_combo: p.is_combo ?? null,
        combo_children: Array.isArray(p.combo_children) ? p.combo_children : [],
        offer_type: p.offer_type || null,
        offer_parent_product_id: p.offer_parent_product_id || null,
        offer_visibility: p.offer_visibility || 'visible',
        shopee_strategy: p.shopee_strategy || null,
        shopee_offer_status: p.shopee_offer_status || null,
        shopee_offer_error: p.shopee_offer_error || null,
        specs: p.specs || {},
        eans: Array.isArray(p.eans) ? p.eans : (p.ean ? [p.ean] : []),
        weight_kg: p.weight_kg,
        shipping_weight: p.shipping_weight,
        shipping_length: p.shipping_length,
        shipping_width: p.shipping_width,
        shipping_height: p.shipping_height,
        dimensions: normalizeProductDimensions(p.dimensions),
        ncm: p.ncm,
        model_id: p.model_id,
    };
}

function productLooksLikeVariationOption(product: LocalProduct): boolean {
    const specs = product.specs || {};
    return Boolean(specs.color || specs.cor || /\bCor\s*:/i.test(product.name));
}

export default function ShopeePage() {
    const [searchParams] = useSearchParams();
    const requestedTab = searchParams.get('tab');
    const requestedOrderStatus = searchParams.get('status') || 'ALL';
    const requestedProductId = searchParams.get('product_id');
    const [tab, setTab] = useState<Tab>('config');
    const [company, setCompany] = useState<Company | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [shopeeConnected, setShopeeConnected] = useState(false);
    const [shopeeShopId, setShopeeShopId] = useState<string | null>(null);
    const [shopeeConnections, setShopeeConnections] = useState<ShopeeConnection[]>([]);
    const [selectedConnectionId, setSelectedConnectionId] = useState(PRIMARY_SHOPEE_CONNECTION_ID);
    const [newConnectionName, setNewConnectionName] = useState('');
    const [creatingConnection, setCreatingConnection] = useState(false);

    // Products tab state
    const [products, setProducts] = useState<ShopeeProduct[]>([]);
    const [loadingProducts, setLoadingProducts] = useState(false);
    const [importing, setImporting] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');
    const [searchQ, setSearchQ] = useState('');
    const [remoteSearchProducts, setRemoteSearchProducts] = useState<ShopeeProduct[]>([]);
    const [priceMin, setPriceMin] = useState('');
    const [priceMax, setPriceMax] = useState('');
    const [syncModal, setSyncModal] = useState<LocalProduct | null>(null);
    const [bulkSearchQ, setBulkSearchQ] = useState('');
    const [bulkSelectedIds, setBulkSelectedIds] = useState<string[]>([]);
    const [bulkQueueIds, setBulkQueueIds] = useState<string[]>([]);
    const [bulkCompletedIds, setBulkCompletedIds] = useState<string[]>([]);
    const [bulkActiveProduct, setBulkActiveProduct] = useState<LocalProduct | null>(null);
    const [bulkRunItems, setBulkRunItems] = useState<BulkRunItem[]>([]);
    const [bulkShopeeTemplates, setBulkShopeeTemplates] = useState<ShopeeTemplate[]>([]);
    const [bulkRequiredAttributesByCategoryId, setBulkRequiredAttributesByCategoryId] = useState<Record<string, ShopeeAttributeField[]>>({});
    const [bulkHasEnabledLogisticsChannel, setBulkHasEnabledLogisticsChannel] = useState<boolean | null>(null);
    const [bulkAutoFilter, setBulkAutoFilter] = useState<BulkAutoFilter>('all');
    const [bulkAutoPreset, setBulkAutoPreset] = useState<ShopeeBulkAutoPreset | null>(null);
    const [editingPrice, setEditingPrice] = useState<Record<string, number>>({});
    const [linkingProductId, setLinkingProductId] = useState<string | null>(null);
    const [linkInput, setLinkInput] = useState('');
    const [expandedProductId, setExpandedProductId] = useState<string | null>(null);
    const [expandStock, setExpandStock] = useState<Record<string, number>>({});
    const [renamingProductId, setRenamingProductId] = useState<string | null>(null);
    const [renameInput, setRenameInput] = useState('');
    const [savingRenameProductId, setSavingRenameProductId] = useState<string | null>(null);
    const [unlinkingProductId, setUnlinkingProductId] = useState<string | null>(null);
    const [linkScanSummary, setLinkScanSummary] = useState<ShopeeLinkScanSummary | null>(null);
    const [scanningLinks, setScanningLinks] = useState(false);

    const selectedAdditionalConnection = shopeeConnections.find(
        connection => connection.id === selectedConnectionId,
    ) || null;
    const selectedStoreCode: 'M' | 'G' = selectedConnectionId === PRIMARY_SHOPEE_CONNECTION_ID ? 'M' : 'G';
    const selectedStoreLabel = selectedStoreCode === 'M'
        ? 'Mercado do Vale (M)'
        : `${selectedAdditionalConnection?.display_name || 'Glaucia'} (G)`;
    const selectedShopId = selectedStoreCode === 'M'
        ? shopeeShopId
        : selectedAdditionalConnection?.shopee_shop_id || null;
    const selectedStoreConnected = selectedStoreCode === 'M'
        ? shopeeConnected
        : selectedAdditionalConnection?.authorization_status === 'connected';
    const selectedShopeeUrl = useCallback(
        (url: string) => withShopeeConnection(url, selectedConnectionId),
        [selectedConnectionId],
    );

    useEffect(() => {
        if (requestedTab === 'config' || requestedTab === 'products' || requestedTab === 'bulk' || requestedTab === 'orders' || requestedTab === 'finance' || requestedTab === 'printers') {
            setTab(requestedTab);
        }
    }, [requestedTab]);

    useEffect(() => { loadData(); }, []);

    useEffect(() => {
        setSyncModal(null);
        setBulkActiveProduct(null);
        setBulkQueueIds([]);
        setBulkSelectedIds([]);
        setBulkCompletedIds([]);
        setBulkRunItems([]);
        setExpandedProductId(null);
        setRemoteSearchProducts([]);
        setLinkScanSummary(null);
    }, [selectedConnectionId]);

    async function loadData() {
        try {
            setLoading(true);
            const [data, connections] = await Promise.all([getCompanyData(), listShopeeConnections()]);
            setCompany(data);
            setShopeeConnected(!!data.shopee_access_token);
            setShopeeShopId(data.shopee_shop_id || null);
            setShopeeConnections(connections);
        } catch { toast.error('Erro ao buscar configurações.'); }
        finally { setLoading(false); }
    }

    const loadProducts = useCallback(async () => {
        setLoadingProducts(true);
        try {
            // Fetch products from VPS (source of truth for catalog), bypassing 5-min cache to ensure Bling cost is fresh
            const allLocalProds = await fetchAllVpsProducts({ status: 'all', noCache: true, preferProxy: true, proxyOnly: true });
            const localProds = allLocalProds.filter((product: any) => !isArchivedProductRecord(product));
            const variationStockByParentId = new Map<string, number>();
            for (const product of localProds) {
                const parentId = String(product?.parent_id || '').trim();
                if (!parentId) continue;
                const childStock = product?.track_inventory === false
                    ? 1
                    : Math.max(0, Number(product?.stock_quantity ?? 0) || 0);
                variationStockByParentId.set(parentId, (variationStockByParentId.get(parentId) || 0) + childStock);
            }

            // Fetch Shopee sync records from VPS (integration metadata)
            const shopeeRecords = (await shopeeProductService.list()).filter(
                record => normalizeShopeeConnectionId(record.connection_id) === selectedConnectionId,
            );

            const syncMap = new Map((shopeeRecords || []).map((r: any) => [r.product_id, r]));

            const merged: ShopeeProduct[] = (localProds || []).map((p: any) =>
                toShopeeProductFromVpsProduct(
                    p,
                    syncMap.get(String(p.id)),
                    selectedConnectionId,
                    variationStockByParentId.get(String(p.id)) || 0,
                )
            );

            setProducts(merged);
        } catch (e) { toast.error('Erro ao carregar produtos.'); }
        finally { setLoadingProducts(false); }
    }, [selectedConnectionId]);

    useEffect(() => {
        if (tab === 'products' || tab === 'bulk') loadProducts();
    }, [tab, loadProducts]);

    useEffect(() => {
        if (!requestedProductId || products.length === 0) return;
        const requestedProduct = products.find(product => product.product_id === requestedProductId);
        if (requestedProduct) setSearchQ(requestedProduct.sku || requestedProduct.name || '');
    }, [products, requestedProductId]);

    useEffect(() => {
        if (tab !== 'products') return;
        const query = searchQ.trim();
        if (query.length < 2) {
            setRemoteSearchProducts([]);
            return;
        }

        const normalizedQuery = query.toLowerCase();
        const alreadyLoaded = products.some((product) =>
            product.name?.toLowerCase().includes(normalizedQuery) ||
            product.sku?.toLowerCase().includes(normalizedQuery)
        );
        if (alreadyLoaded) {
            setRemoteSearchProducts([]);
            return;
        }

        let cancelled = false;
        const timer = window.setTimeout(async () => {
            try {
                const localMatches = await vpsApiService.getProducts({
                    search: query,
                    status: 'all',
                    limit: 20,
                    noCache: true,
                    preferProxy: true,
                    proxyOnly: true,
                }) || [];
                const visibleMatches = localMatches.filter((product: any) => !isArchivedProductRecord(product));
                const links = await shopeeProductService.getByProductIds(visibleMatches.map((product: any) => product.id));
                const linksByProductId = new Map(
                    links
                        .filter(link => normalizeShopeeConnectionId(link.connection_id) === selectedConnectionId)
                        .map(link => [String(link.product_id), link])
                );
                if (!cancelled) {
                    setRemoteSearchProducts(visibleMatches.map((product: any) =>
                        toShopeeProductFromVpsProduct(
                            product,
                            linksByProductId.get(String(product.id)),
                            selectedConnectionId,
                        )
                    ));
                }
            } catch (error) {
                console.warn('[Shopee Products] Falha na busca direta do catalogo:', error);
                if (!cancelled) setRemoteSearchProducts([]);
            }
        }, 250);

        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [products, searchQ, selectedConnectionId, tab]);

    useEffect(() => {
        if (tab !== 'bulk') return;
        let cancelled = false;
        shopeeTemplateService.list()
            .then((templates) => {
                if (!cancelled) setBulkShopeeTemplates(templates);
            })
            .catch((error) => {
                console.warn('[Shopee Bulk] Failed to load templates:', error);
            });
        return () => {
            cancelled = true;
        };
    }, [tab]);

    useEffect(() => {
        if (tab !== 'bulk' || bulkShopeeTemplates.length === 0) return;
        let cancelled = false;
        const categoryIds = Array.from(new Set(
            bulkShopeeTemplates
                .map(template => template.shopeeCategoryId)
                .filter((categoryId): categoryId is number => Boolean(categoryId))
        ));

        Promise.all(categoryIds.map(async (categoryId) => {
            try {
                const res = await fetch(selectedShopeeUrl(`/api/shopee-catalog?action=attributes&category_id=${categoryId}`));
                const data = await res.json();
                return [String(categoryId), normalizeShopeeAttributes(data).filter(attr => attr.mandatory)] as const;
            } catch {
                return [String(categoryId), []] as const;
            }
        })).then(entries => {
            if (cancelled) return;
            setBulkRequiredAttributesByCategoryId(Object.fromEntries(entries));
        });

        fetch(selectedShopeeUrl('/api/shopee-catalog?action=logistics_channel_list'))
            .then(res => res.json())
            .then(data => {
                if (cancelled) return;
                const channels =
                    data?.response?.logistics_channel_list ||
                    data?.response?.logistic_channel_list ||
                    data?.logistics_channel_list ||
                    [];
                setBulkHasEnabledLogisticsChannel(Array.isArray(channels) && channels.some((channel: any) => channel?.enabled !== false));
            })
            .catch(() => {
                if (!cancelled) setBulkHasEnabledLogisticsChannel(null);
            });

        return () => {
            cancelled = true;
        };
    }, [tab, bulkShopeeTemplates, selectedShopeeUrl]);

    const handleSave = async () => {
        if (!company) return;
        try {
            setSaving(true);
            await saveCompanyData(company);
            toast.success('Configurações da Shopee salvas!');
        } catch { toast.error('Erro ao salvar as configurações.'); }
        finally { setSaving(false); }
    };

    const handleOAuthLogin = async () => {
        if (!company?.shopee_partner_id || !company?.shopee_partner_key) {
            toast.error('Preencha o Partner ID e a Partner Key antes de tentar autenticar.');
            return;
        }
        try {
            toast.loading('Gerando link de integração...', { id: 'shopee-auth' });
            const res = await fetch('/api/shopee?action=auth');
            const data = await res.json();
            if (res.ok && data.url) {
                toast.success('Redirecionando para a Shopee...', { id: 'shopee-auth' });
                window.location.href = data.url;
            } else {
                toast.error(data.error || 'Erro ao gerar URL de autorização.', { id: 'shopee-auth' });
            }
        } catch { toast.error('Erro de conexão ao tentar autorizar.', { id: 'shopee-auth' }); }
    };

    const handleCreateConnection = async () => {
        const name = newConnectionName.trim();
        if (name.length < 3) {
            toast.error('Informe um nome para identificar a nova loja.');
            return;
        }
        try {
            setCreatingConnection(true);
            const connection = await createShopeeConnection(name);
            setShopeeConnections((current) => [...current, connection]);
            setNewConnectionName('');
            toast.success('Nova loja criada. Autorize-a com o titular da conta.');
        } catch (error: any) {
            toast.error(error?.message || 'Não foi possível criar a nova loja.');
        } finally {
            setCreatingConnection(false);
        }
    };

    const handleConnectionOAuth = async (connection: ShopeeConnection) => {
        try {
            toast.loading('Gerando link de autorização...', { id: `shopee-auth-${connection.id}` });
            const res = await fetch(`/api/shopee?action=auth&connection_id=${encodeURIComponent(connection.id)}`);
            const data = await res.json();
            if (!res.ok || !data?.url) throw new Error(data?.error || 'Erro ao gerar URL de autorização.');
            window.location.href = data.url;
        } catch (error: any) {
            toast.error(error?.message || 'Erro ao iniciar a autorização.', { id: `shopee-auth-${connection.id}` });
        }
    };

    const importFromShopee = async () => {
        setImporting(true);
        toast.loading(`Buscando produtos em ${selectedStoreLabel}...`, { id: 'shopee-import' });
        try {
            // 1. Busca catalogo completo no backend (evita dezenas de chamadas no browser)
            const fullData = await fetchJsonStrict(selectedShopeeUrl('/api/shopee-catalog?action=get_full_catalog&item_status=NORMAL&page_size=100'));
            if (fullData?.error && fullData.error !== '') {
                throw new Error(fullData.message || fullData.error || 'Falha ao buscar catalogo Shopee.');
            }

            const detailedItems: any[] = fullData.response?.item_list || [];
            const shopeeTotal = Number(fullData.response?.total_count || detailedItems.length || 0);

            if (detailedItems.length === 0) {
                toast.warning('Nenhum produto encontrado na Shopee.', { id: 'shopee-import' });
                return;
            }

            // 2. Fetch VPS products for matching
            const localProds = await fetchAllVpsProducts({ noCache: true, preferProxy: true, proxyOnly: true });
            // Build SKU map: both exact and cleaned (no hyphens/spaces) → works for "RMP-12P" vs "RMP12P"
            const cleanSku = (s: string) => s.toLowerCase().replace(/[-\s]/g, '');
            const skuMap    = new Map<string, any>();
            const skuClean  = new Map<string, any>();
            for (const p of localProds) {
                if (!p.sku) continue;
                skuMap.set(p.sku.toLowerCase(), p);
                skuClean.set(cleanSku(p.sku), p);
            }

            // 3. Match: item_sku -> model_sku -> cleaned SKU -> fuzzy name
            const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
            const matched: any[] = [];
            const unmatched: any[] = [];

            for (const item of detailedItems) {
                let localMatch: any = null;
                let matchedBySku = false;

                // 4a. item_sku (exact + cleaned)
                const itemSku = (item.item_sku || '').toLowerCase().trim();
                if (itemSku) {
                    localMatch = skuMap.get(itemSku) || skuClean.get(cleanSku(itemSku)) || null;
                    if (localMatch) matchedBySku = true;
                }

                // 4b. model_sku for each variation (Shopee hides item-level SKU for variant products)
                if (!localMatch && Array.isArray(item.models)) {
                    for (const model of item.models) {
                        const mSku = (model.model_sku || '').toLowerCase().trim();
                        if (!mSku) continue;
                        localMatch = skuMap.get(mSku) || skuClean.get(cleanSku(mSku)) || null;
                        if (localMatch) { matchedBySku = true; break; }
                    }
                }

                // 4c. Fuzzy name fallback (lowered threshold 0.45 → 0.35)
                if (!localMatch) {
                    const shopeeNameNorm = normalize(item.item_name || '');
                    let bestScore = 0;
                    for (const local of localProds) {
                        const localNorm = normalize(local.name || '');
                        const shopeeWords = shopeeNameNorm.split(/\s+/);
                        const localWords  = localNorm.split(/\s+/);
                        const common = shopeeWords.filter(w => w.length > 2 && localWords.some(lw => lw.includes(w) || w.includes(lw)));
                        const score  = common.length / Math.max(shopeeWords.length, localWords.length);
                        if (score > bestScore && score >= 0.35) { bestScore = score; localMatch = local; }
                    }
                }

                if (localMatch) {
                    matched.push({ shopeeItem: item, localProduct: localMatch, bysku: matchedBySku });
                } else {
                    unmatched.push(item);
                }
            }


            // 4. Deduplicate by product_id (SKU match wins over name match) and upsert
            const existing = (await shopeeProductService.list()).filter(
                row => normalizeShopeeConnectionId(row.connection_id) === selectedConnectionId,
            );
            const existingIds = new Set((existing || []).map((r: any) => String(r.product_id)));

            // Keep one Shopee item per VPS product (SKU match wins over name match)
            const bestMatchByProduct = new Map<string, typeof matched[0]>();
            for (const m of matched) {
                const pid = String(m.localProduct.id);
                const current = bestMatchByProduct.get(pid);
                if (!current || (!current.bysku && m.bysku)) {
                    bestMatchByProduct.set(pid, m);
                }
            }

            const toUpsert = [...bestMatchByProduct.values()]
                .filter(m => !existingIds.has(String(m.localProduct.id)))
                .map(m => ({
                    product_id: String(m.localProduct.id),
                    connection_id: selectedConnectionId,
                    shopee_item_id: m.shopeeItem.item_id,
                    shopee_category_id: m.shopeeItem.category_id || null,
                    shopee_price: m.shopeeItem.price_info?.[0]?.original_price
                        ? Math.round(m.shopeeItem.price_info[0].original_price * 100)
                        : null,
                    status: 'active',
                    last_synced_at: new Date().toISOString(),
                }));

            let insertedCount = 0;
            if (toUpsert.length > 0) {
                insertedCount = await shopeeProductService.upsertMany(toUpsert);
            }

            const bySkuCount = [...bestMatchByProduct.values()].filter(m => m.bysku).length;
            const byNameCount = bestMatchByProduct.size - bySkuCount;
            const alreadyExisted = bestMatchByProduct.size - toUpsert.length;

            toast.success(
                `✅ ${insertedCount} novos vínculos criados\n` +
                `📦 Shopee: ${shopeeTotal} itens | VPS: ${localProds.length} produtos\n` +
                `🔗 Match SKU: ${bySkuCount} | Nome: ${byNameCount} | Já existiam: ${alreadyExisted}\n` +
                `❌ Sem match: ${unmatched.length}`,
                { id: 'shopee-import', duration: 10000 }
            );
            loadProducts();
        } catch (e: any) {
            toast.error(`Erro ao importar: ${e.message}`, { id: 'shopee-import' });
        } finally {
            setImporting(false);
        }
    };


    const scanLinkedCatalog = async () => {
        setScanningLinks(true);
        toast.loading(`Varrendo anuncios e vinculos em ${selectedStoreLabel}...`, { id: 'shopee-link-scan' });
        try {
            const remoteCatalog = await loadShopeeCatalogForLinkScan(selectedConnectionId, (loaded) => {
                toast.loading(`Varrendo ${selectedStoreLabel}: ${loaded} anuncio(s) localizados...`, { id: 'shopee-link-scan' });
            });
            const remoteItems = remoteCatalog.items;
            const [localProducts, existingLinks] = await Promise.all([
                fetchAllVpsProducts({ status: 'all', noCache: true, preferProxy: true, proxyOnly: true }),
                shopeeProductService.list(),
            ]);
            const scannedAt = new Date().toISOString();
            const scan = scanShopeeCatalogLinks({
                localProducts: localProducts.filter((product: any) => !isArchivedProductRecord(product)),
                remoteItems,
                existingLinks,
                connectionId: selectedConnectionId,
                scannedAt,
            });
            const newDiscoveries = scan.discoveries.filter(link => !link.already_linked);
            await shopeeProductService.upsertMany(newDiscoveries.map(({ local_sku, match_kind, already_linked, ...link }) => link));
            const newLinkCount = newDiscoveries.length;
            const existingLinkCount = scan.discoveries.length - newLinkCount;
            setLinkScanSummary({
                scannedAt,
                remoteItemCount: remoteCatalog.total,
                linkedProductCount: scan.discoveries.length,
                newLinkCount,
                existingLinkCount,
                unmatchedRemoteCount: scan.unmatchedRemoteItems.length,
            });
            await loadProducts();
            toast.success(
                `${scan.discoveries.length} produto(s) vinculados por SKU: ${newLinkCount} novo(s), ${existingLinkCount} ja existentes.`,
                { id: 'shopee-link-scan', duration: 8000 },
            );
        } catch (error: any) {
            setLinkScanSummary(null);
            toast.error(`Erro na varredura: ${error?.message || 'falha desconhecida'}`, { id: 'shopee-link-scan' });
        } finally {
            setScanningLinks(false);
        }
    };

    const handleManualLink = async (p: ShopeeProduct) => {
        const itemId = linkInput.trim();
        if (!itemId || isNaN(Number(itemId))) {
            toast.error('Digite um Shopee Item ID válido (numérico).');
            return;
        }
        try {
            await shopeeProductService.upsert({
                product_id: p.product_id,
                connection_id: selectedConnectionId,
                shopee_item_id: Number(itemId),
                status: 'active',
                last_synced_at: new Date().toISOString(),
            });

            toast.success(`Produto vinculado ao Item Shopee #${itemId}!`);
            setLinkingProductId(null);
            setLinkInput('');
            loadProducts();
        } catch { toast.error('Erro ao vincular produto.'); }
    };

    const handleDeleteShopeeProductAndLink = async (p: ShopeeProduct) => {
        if (!p.shopee_item_id) {
            toast.error('Produto sem vínculo Shopee para apagar.');
            return;
        }

        const confirmed = window.confirm(
            `Apagar o anúncio #${p.shopee_item_id} de ${selectedStoreLabel} e excluir somente esse vínculo local? Essa ação remove o anúncio da loja selecionada.`
        );
        if (!confirmed) return;

        setUnlinkingProductId(p.product_id);
        try {
            const shopeeRes = await fetch(selectedShopeeUrl('/api/shopee-catalog?action=delete_item'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ item_id: p.shopee_item_id }),
            });
            const shopeeData = await shopeeRes.json();
            if (!shopeeRes.ok || (shopeeData.error && shopeeData.error !== '')) {
                throw new Error(shopeeData.message || shopeeData.error || 'Falha ao apagar produto na Shopee.');
            }

            await shopeeProductService.deleteByShopeeItemId(p.shopee_item_id, selectedConnectionId);

            toast.success('Produto apagado da Shopee e vínculo local excluído. Você já pode reenviar.');
            loadProducts();
        } catch (error: any) {
            toast.error(`Erro ao apagar da Shopee: ${error?.message || 'tente novamente.'}`);
        } finally {
            setUnlinkingProductId(null);
        }
    };

    const handleToggleStatus = async (p: ShopeeProduct) => {
        if (!p.shopee_item_id) return;
        const newStatus = p.status === 'active' ? 'INACTIVE' : 'NORMAL';
        try {
            const res = await fetch(selectedShopeeUrl('/api/shopee-catalog?action=update_item_status'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ item_id: p.shopee_item_id, item_status: newStatus }),
            });
            const data = await res.json();
            if (data.error) { toast.error(`Erro: ${data.message}`); return; }
            await shopeeProductService.updateByProductId(p.product_id, {
                status: newStatus === 'NORMAL' ? 'active' : 'inactive'
            }, selectedConnectionId);
            toast.success(`Produto ${newStatus === 'NORMAL' ? 'ativado' : 'desativado'} na Shopee!`);
            loadProducts();
        } catch { toast.error('Erro ao alterar status.'); }
    };

    const handleUpdatePrice = async (p: ShopeeProduct) => {
        const newPrice = editingPrice[p.product_id];
        if (!newPrice || !p.shopee_item_id) return;
        try {
            const priceList = await buildShopeePriceList(p.shopee_item_id, newPrice / 100, selectedConnectionId);
            const res = await fetch(selectedShopeeUrl('/api/shopee-catalog?action=update_price'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    item_id: p.shopee_item_id,
                    price_list: priceList,
                }),
            });
            const data = await res.json();
            if (data.error) { toast.error(`Erro: ${data.message}`); return; }
            await shopeeProductService.updateByProductId(p.product_id, { shopee_price: newPrice }, selectedConnectionId);
            toast.success('Preço atualizado na Shopee!');
            setEditingPrice(prev => { const n = { ...prev }; delete n[p.product_id]; return n; });
            loadProducts();
        } catch { toast.error('Erro ao atualizar preço.'); }
    };

    const handleQuickRename = async (p: ShopeeProduct) => {
        if (!p.shopee_item_id) {
            toast.error('Produto sem vínculo com Item Shopee.');
            return;
        }

        const newName = renameInput.trim();
        if (!newName || newName.length < 3) {
            toast.error('Digite um nome válido com pelo menos 3 caracteres.');
            return;
        }

        setSavingRenameProductId(p.product_id);
        try {
            const shopeeRes = await fetch(selectedShopeeUrl('/api/shopee-catalog?action=update_item'), {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    item_id: p.shopee_item_id,
                    item_name: newName,
                }),
            });
            const shopeeData = await shopeeRes.json();

            if (!shopeeRes.ok || (shopeeData.error && shopeeData.error !== '')) {
                throw new Error(shopeeData.message || shopeeData.error || 'Falha ao atualizar nome na Shopee.');
            }

            const currentVpsProduct = await vpsApiService.getProductById(p.product_id, true);
            if (currentVpsProduct) {
                const ok = await vpsApiService.updateProduct(p.product_id, {
                    ...currentVpsProduct,
                    name: newName,
                });
                if (!ok) {
                    toast.warning('Nome atualizado na Shopee, mas não foi possível atualizar na VPS.');
                }
            }

            await shopeeProductService.updateByProductId(p.product_id, { last_synced_at: new Date().toISOString() }, selectedConnectionId);

            setProducts(prev => prev.map(prod =>
                prod.product_id === p.product_id
                    ? { ...prod, name: newName, last_synced_at: new Date().toISOString() }
                    : prod
            ));

            toast.success('Nome atualizado e sincronizado com a Shopee!');
            setRenamingProductId(null);
            setRenameInput('');
        } catch (e: any) {
            toast.error(`Erro ao sincronizar nome: ${e.message}`);
        } finally {
            setSavingRenameProductId(null);
        }
    };

    const toggleBulkProductSelection = (productId: string) => {
        setBulkSelectedIds(prev =>
            prev.includes(productId)
                ? prev.filter(id => id !== productId)
                : [...prev, productId]
        );
    };

    const selectBulkReadyProducts = (items: ShopeeProduct[]) => {
        const readyIds = items
            .filter(p => hasShopeeBulkPublishStock(p) && p.status === 'not_synced' && !p.shopee_item_id && bulkReadinessById.get(p.product_id)?.status === 'ready')
            .map(p => p.product_id);
        setBulkSelectedIds(readyIds);
        if (readyIds.length === 0) {
            toast.info('Nenhum produto pronto para automatico nesta lista.');
        }
    };

    const getBulkSelectableProductIds = (items: ShopeeProduct[]) =>
        items
            .filter(p => hasShopeeBulkPublishStock(p) && p.status === 'not_synced' && !p.shopee_item_id)
            .map(p => p.product_id);

    const toggleBulkVisibleSelection = () => {
        const visibleIds = getBulkSelectableProductIds(bulkFiltered);

        if (visibleIds.length === 0) {
            toast.info('Nenhum produto selecionavel nesta lista.');
            return;
        }

        const visibleIdSet = new Set(visibleIds);
        const selectedVisibleCount = visibleIds.filter(id => bulkSelectedIds.includes(id)).length;
        const shouldClearVisible = selectedVisibleCount === visibleIds.length;

        setBulkSelectedIds(prev => {
            if (shouldClearVisible) {
                return prev.filter(id => !visibleIdSet.has(id));
            }
            return Array.from(new Set([...prev, ...visibleIds]));
        });
    };

    const startBulkAssistedSync = () => {
        if (!linkScanSummary) {
            toast.error('Faca a varredura dos anuncios vinculados antes de iniciar novos envios.');
            return;
        }
        const queue = bulkSelectedIds
            .map(id => products.find(p => p.product_id === id))
            .filter((p): p is ShopeeProduct => Boolean(p))
            .filter(p => hasShopeeBulkPublishStock(p) && p.status === 'not_synced' && !p.shopee_item_id);

        if (queue.length === 0) {
            toast.error('Selecione pelo menos um produto ainda nao vinculado para enviar.');
            return;
        }

        setBulkQueueIds(queue.map(p => p.product_id));
        setBulkCompletedIds([]);
        setBulkAutoPreset(null);
        setBulkRunItems(queue.map((p, index) => ({
            productId: p.product_id,
            name: p.name || 'Produto sem nome',
            sku: p.sku,
            status: index === 0 ? 'active' : 'queued',
        })));
        setBulkActiveProduct(toLocalProduct(queue[0]));
    };

    const closeBulkAssistedSync = () => {
        setBulkActiveProduct(null);
        setBulkQueueIds([]);
        setBulkCompletedIds([]);
        setBulkAutoPreset(null);
    };

    const advanceBulkRun = (
        currentId: string | undefined,
        status: BulkRunItemStatus,
        message?: string,
        publishedProductIds?: string[],
    ) => {
        if (!currentId) return;

        const publishedIds = status === 'published'
            ? Array.from(new Set([currentId, ...(publishedProductIds || [])].filter(Boolean)))
            : [];
        const nextCompletedIds = status === 'published'
            ? Array.from(new Set([...bulkCompletedIds, ...publishedIds]))
            : bulkCompletedIds;
        if (status === 'published') {
            setBulkCompletedIds(nextCompletedIds);
            setBulkSelectedIds(prev => prev.filter(id => !publishedIds.includes(id)));
        }

        const terminalIds = new Set(
            bulkRunItems
                .filter(item => item.status === 'published' || item.status === 'skipped' || item.status === 'failed')
                .map(item => item.productId)
        );
        terminalIds.add(currentId);
        publishedIds.forEach(id => terminalIds.add(id));
        nextCompletedIds.forEach(id => terminalIds.add(id));

        const nextId = bulkQueueIds.find(id => id !== currentId && !terminalIds.has(id));
        setBulkRunItems(prev => prev.map(item => {
            if (status === 'published' && publishedIds.includes(item.productId)) {
                return { ...item, status: 'published', message };
            }
            if (item.productId === currentId) return { ...item, status, message };
            if (item.productId === nextId) return { ...item, status: 'active', message: undefined };
            return item;
        }));

        const nextProduct = nextId ? products.find(p => p.product_id === nextId) : null;
        loadProducts();

        if (nextProduct) {
            setBulkActiveProduct(toLocalProduct(nextProduct));
            if (status === 'published') {
                toast.success('Produto enviado. Abrindo o proximo do lote.');
            }
            return;
        }

        setBulkActiveProduct(null);
        setBulkQueueIds([]);
        setBulkAutoPreset(null);
        toast.success(`Envio em massa finalizado: ${nextCompletedIds.length} produto(s) enviados.`);
    };

    // shopee-bulk-skip-v2 (29/11/2026): o "Pular" voltou (saiu junto com a barra flutuante em 16/05, commit b7d192a2).
    // Um envio que já estava em andamento e termina DEPOIS de pular é ignorado, para não marcar o produto seguinte.
    const bulkSkippedIdsRef = useRef<Set<string>>(new Set());

    const skipBulkActiveProduct = () => {
        const id = bulkActiveProduct?.id;
        if (!id) return;
        bulkSkippedIdsRef.current.add(id);
        advanceBulkRun(id, 'skipped', 'Pulado por você durante o envio em massa.');
    };

    const handleBulkModalSuccess = (publishedProductIds?: string[]) => {
        const id = bulkActiveProduct?.id;
        if (id && bulkSkippedIdsRef.current.has(id)) {
            toast.info('Um produto que você pulou terminou de enviar mesmo assim. Confira ele na lista.');
            loadProducts();
            return;
        }
        advanceBulkRun(id, 'published', undefined, publishedProductIds);
    };

    const handleBulkModalError = (message: string) => {
        const id = bulkActiveProduct?.id;
        if (id && bulkSkippedIdsRef.current.has(id)) return;
        advanceBulkRun(id, 'failed', message);
    };

    const bulkCurrentPosition = bulkActiveProduct ? bulkQueueIds.findIndex(id => id === bulkActiveProduct.id) + 1 : 0;

    const variationGroups = useMemo(
        () => {
            const localProducts = products.map((product) => toLocalProduct(product));
            return [
                ...groupShopeeVariationCandidates(localProducts),
                ...buildShopeeOfferVariationGroups(localProducts),
            ];
        },
        [products]
    );

    if (loading) return (
        <div className="flex justify-center items-center h-64">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-orange-500" />
        </div>
    );

    const isConnected = selectedStoreConnected;

    const productSearchSource = remoteSearchProducts.length > 0
        ? [...products, ...remoteSearchProducts.filter(remote => !products.some(product => product.product_id === remote.product_id))]
        : products;
    const filtered = productSearchSource.filter(p => {
        const matchFilter =
            filter === 'all' ? true :
            filter === 'synced' ? p.status === 'active' :
            filter === 'not_synced' ? p.status === 'not_synced' :
            p.status === 'inactive';
        const matchSearch = !searchQ || p.name?.toLowerCase().includes(searchQ.toLowerCase()) || p.sku?.toLowerCase().includes(searchQ.toLowerCase());
        const priceVal = (p.shopee_price || p.price_retail || 0) / 100;
        const matchMin = !priceMin || priceVal >= parseFloat(priceMin);
        const matchMax = !priceMax || priceVal <= parseFloat(priceMax);
        return matchFilter && matchSearch && matchMin && matchMax;
    });

    const stats = {
        total: products.length,
        synced: products.filter(p => p.status === 'active').length,
        inactive: products.filter(p => p.status === 'inactive').length,
        notSynced: products.filter(p => p.status === 'not_synced').length,
    };

    const linkedProducts = products.filter(p => Number(p.shopee_item_id) > 0);
    const bulkCandidates = products.filter(p => p.status === 'not_synced' && !p.shopee_item_id && hasShopeeBulkPublishStock(p));
    const bulkReadiness = bulkCandidates.map((product) =>
        evaluateShopeeAutoPublishReadiness({
            ...product,
            status: product.status,
            stock_quantity: getShopeeBulkEffectiveStock(product),
        }, bulkShopeeTemplates, {
            requiredAttributesByCategoryId: bulkRequiredAttributesByCategoryId,
            hasEnabledLogisticsChannel: bulkHasEnabledLogisticsChannel,
        })
    );
    const bulkReadinessById = new Map<string, ShopeeAutoPublishReadiness>(
        bulkReadiness.map((readiness) => [readiness.productId, readiness])
    );
    const bulkReadinessSummary = summarizeShopeeAutoPublishReadiness(bulkReadiness);
    const bulkSearchFiltered = bulkCandidates.filter(p => {
        const q = bulkSearchQ.trim().toLowerCase();
        return !q || p.name?.toLowerCase().includes(q) || p.sku?.toLowerCase().includes(q);
    });
    const bulkFiltered = bulkSearchFiltered.filter(p => {
        const readiness = bulkReadinessById.get(p.product_id);
        if (bulkAutoFilter === 'ready') return readiness?.status === 'ready';
        if (bulkAutoFilter === 'review') return readiness?.status === 'review';
        return true;
    });
    const bulkSelectedSet = new Set(bulkSelectedIds);
    const bulkReadyCount = bulkFiltered.filter(p => bulkReadinessById.get(p.product_id)?.status === 'ready').length;
    const bulkSelectedCount = bulkSelectedIds.length;
    const bulkSelectableVisibleIds = getBulkSelectableProductIds(bulkFiltered);
    const bulkAllVisibleSelected = bulkSelectableVisibleIds.length > 0 && bulkSelectableVisibleIds.every(id => bulkSelectedSet.has(id));
    const bulkPublishedCount = bulkRunItems.filter(item => item.status === 'published').length;
    const bulkSkippedCount = bulkRunItems.filter(item => item.status === 'skipped').length;
    const bulkFailedCount = bulkRunItems.filter(item => item.status === 'failed').length;
    const bulkTotalCount = bulkRunItems.length;
    const bulkProcessedCount = bulkPublishedCount + bulkSkippedCount + bulkFailedCount;
    const bulkPendingCount = Math.max(0, bulkTotalCount - bulkProcessedCount - (bulkActiveProduct ? 1 : 0));
    const bulkProgressPercent = bulkTotalCount > 0
        ? Math.min(100, Math.round((bulkProcessedCount / bulkTotalCount) * 100))
        : 0;
    const bulkActiveRunItem = bulkRunItems.find(item => item.status === 'active');

    return (
        <div className="animate-in fade-in duration-500 max-w-5xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-3xl font-bold flex items-center gap-3">
                        <Store className="w-8 h-8 text-orange-500" />
                        Shopee Integration
                    </h1>
                    <p className="text-slate-500 mt-1">Gerencie sua loja na Shopee Open Platform</p>
                </div>
                {tab === 'config' && (
                    <div className="flex items-center gap-2">
                        <Link to="/admin/settings/shopee/templates"
                            className="bg-white text-slate-700 border border-slate-200 px-4 py-2.5 rounded-xl font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors shadow-sm">
                            <Tag className="w-5 h-5 text-orange-500" />
                            Templates
                        </Link>
                        <button onClick={handleSave} disabled={saving}
                            className="bg-orange-500 text-white px-6 py-2.5 rounded-xl font-semibold flex items-center gap-2 hover:bg-orange-600 transition-colors disabled:opacity-50 shadow-sm">
                            {saving ? <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Save className="w-5 h-5" />}
                            Salvar Chaves
                        </button>
                    </div>
                )}
                {tab !== 'config' && (
                    <Link to="/admin/settings/shopee/templates"
                        className="bg-white text-slate-700 border border-slate-200 px-4 py-2.5 rounded-xl font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors shadow-sm">
                        <Tag className="w-5 h-5 text-orange-500" />
                        Templates
                    </Link>
                )}
            </div>

            {/* Tabs */}
            <div className="flex gap-1 bg-slate-100 p-1 rounded-xl w-fit overflow-x-auto">
                {[
                    { id: 'config' as Tab, label: 'Configurações', icon: Key },
                    { id: 'products' as Tab, label: 'Produtos', icon: Package },
                    { id: 'bulk' as Tab, label: 'Envio em massa', icon: Upload },
                    { id: 'orders' as Tab, label: 'Pedidos', icon: ShoppingBag },
                    { id: 'finance' as Tab, label: 'Financeiro', icon: DollarSign },
                    { id: 'printers' as Tab, label: 'Impressoras', icon: Printer },
                ].map(({ id, label, icon: Icon }) => (
                    <button key={id} onClick={() => setTab(id)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                            tab === id ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700'
                        }`}>
                        <Icon className="w-4 h-4" />
                        {label}
                    </button>
                ))}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <p className="text-sm font-bold text-slate-800">Loja Shopee em uso</p>
                        <p className="text-xs text-slate-500">Produtos, anúncios, pedidos e financeiro ficam separados por conta.</p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${selectedStoreConnected ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                        {selectedStoreConnected ? 'CONECTADA' : 'DESCONECTADA'}
                    </span>
                </div>
                <div className="flex flex-wrap gap-2">
                    <button
                        type="button"
                        onClick={() => setSelectedConnectionId(PRIMARY_SHOPEE_CONNECTION_ID)}
                        className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${selectedConnectionId === PRIMARY_SHOPEE_CONNECTION_ID ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-100' : 'border-slate-200 hover:bg-slate-50'}`}
                    >
                        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500 font-black text-white">M</span>
                        <span>
                            <span className="block text-sm font-semibold text-slate-800">Mercado do Vale</span>
                            <span className="block text-xs text-slate-500">{shopeeShopId ? `Shop ID ${shopeeShopId}` : 'Sem autorização'}</span>
                        </span>
                    </button>
                    {shopeeConnections.map(connection => (
                        <button
                            key={connection.id}
                            type="button"
                            onClick={() => setSelectedConnectionId(connection.id)}
                            className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors ${selectedConnectionId === connection.id ? 'border-violet-500 bg-violet-50 ring-2 ring-violet-100' : 'border-slate-200 hover:bg-slate-50'}`}
                        >
                            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 font-black text-white">G</span>
                            <span>
                                <span className="block text-sm font-semibold text-slate-800">{connection.display_name || 'Glaucia'}</span>
                                <span className="block text-xs text-slate-500">
                                    {connection.authorization_status === 'connected' && connection.shopee_shop_id
                                        ? `Shop ID ${connection.shopee_shop_id}`
                                        : 'Aguardando autorização'}
                                </span>
                            </span>
                        </button>
                    ))}
                </div>
                <p className="mt-3 text-xs font-medium text-slate-600">Selecionada: {selectedStoreLabel}</p>
            </div>

            {/* ── Tab: Configurações ── */}
            {tab === 'config' && (
                <div className="space-y-6">
                    {/* Credentials card */}
                    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                        <div className="p-6 border-b border-slate-100 bg-slate-50 flex items-center gap-3">
                            <Key className="w-5 h-5 text-slate-500" />
                            <div>
                                <h2 className="text-base font-bold text-slate-800">Credenciais do Custom App</h2>
                                <p className="text-xs text-slate-500">Crie um app na Shopee Open Platform e copie as chaves abaixo.</p>
                            </div>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Partner ID</label>
                                    <input type="text" value={company?.shopee_partner_id || ''}
                                        onChange={(e) => company && setCompany({ ...company, shopee_partner_id: e.target.value })}
                                        className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-orange-500 bg-white"
                                        placeholder="Ex: 2031856" />
                                </div>
                                <div>
                                    <label className="block text-sm font-medium text-slate-700 mb-1">Partner Key</label>
                                    <input type="password" value={company?.shopee_partner_key || ''}
                                        onChange={(e) => company && setCompany({ ...company, shopee_partner_key: e.target.value })}
                                        className="w-full px-4 py-2 border rounded-xl focus:ring-2 focus:ring-orange-500 bg-white font-mono text-sm"
                                        placeholder="Sua chave secreta" />
                                </div>
                            </div>
                            <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                                <div className="flex items-center gap-2 text-sm text-slate-600">
                                    <AlertCircle className="w-4 h-4 text-amber-500" />
                                    Sandbox ativo se o Partner ID for do ambiente de testes.
                                </div>
                                <a href="https://open.shopee.com/" target="_blank" rel="noopener noreferrer"
                                    className="text-sm font-semibold text-orange-500 hover:text-orange-600 flex items-center gap-1">
                                    Acessar Console <ExternalLink className="w-4 h-4" />
                                </a>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                        <div className="p-6 border-b border-slate-100 bg-slate-50 flex items-center gap-3">
                            <Store className="w-5 h-5 text-slate-500" />
                            <div>
                                <h2 className="text-base font-bold text-slate-800">Lojas Shopee adicionais</h2>
                                <p className="text-xs text-slate-500">Cada loja usa autorização própria e mantém anúncios separados.</p>
                            </div>
                        </div>
                        <div className="p-6 space-y-4">
                            <div className="flex flex-col sm:flex-row gap-2">
                                <input
                                    value={newConnectionName}
                                    onChange={(event) => setNewConnectionName(event.target.value)}
                                    className="flex-1 px-4 py-2 border rounded-xl focus:ring-2 focus:ring-orange-500 bg-white"
                                    placeholder="Ex.: Loja Pernambuco"
                                />
                                <button
                                    onClick={handleCreateConnection}
                                    disabled={creatingConnection}
                                    className="px-4 py-2 rounded-xl bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
                                >
                                    {creatingConnection ? 'Criando...' : 'Adicionar loja'}
                                </button>
                            </div>
                            {shopeeConnections.length > 0 && (
                                <div className="divide-y border rounded-xl overflow-hidden">
                                    {shopeeConnections.map((connection) => (
                                        <div key={connection.id} className="p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
                                            <div>
                                                <p className="font-semibold text-slate-800">{connection.display_name}</p>
                                                <p className="text-xs text-slate-500">
                                                    {connection.authorization_status === 'connected' && connection.shopee_shop_id
                                        ? `Conectada · Pessoa física · Comprovante · Shop ID ${connection.shopee_shop_id}`
                                                        : 'Aguardando autorização do titular'}
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-2">
                                                {connection.authorization_status === 'connected' && (
                                                    <span className="px-3 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full border border-green-200 uppercase">
                                                        Conectada
                                                    </span>
                                                )}
                                                <button
                                                    onClick={() => handleConnectionOAuth(connection)}
                                                    className="px-4 py-2 bg-white text-slate-700 border border-slate-300 rounded-lg text-sm font-semibold hover:bg-slate-50"
                                                >
                                                    {connection.authorization_status === 'connected' ? 'Reconectar' : 'Autorizar loja'}
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* shopee-token-keeper-v1: vencimentos (tokens, autorização da loja e Partner Key) */}
                    <ShopeeTokenStatusCard />

                    {/* OAuth card */}
                    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
                        <div className="p-6 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <ShieldCheck className="w-5 h-5 text-slate-500" />
                                <div>
                                    <h2 className="text-base font-bold text-slate-800">Autorização OAuth 2.0</h2>
                                    <p className="text-xs text-slate-500">Vincule sua conta de Vendedor ao App.</p>
                                </div>
                            </div>
                            {shopeeConnected
                                ? <span className="px-3 py-1 bg-green-100 text-green-700 text-xs font-bold rounded-full border border-green-200 uppercase">Conectado</span>
                                : <span className="px-3 py-1 bg-slate-200 text-slate-500 text-xs font-bold rounded-full border border-slate-300 uppercase">Desconectado</span>
                            }
                        </div>
                        <div className="p-6">
                            {shopeeConnected ? (
                                <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
                                    <div>
                                        <p className="text-sm font-bold text-green-800">Autenticação Ativa</p>
                                        <p className="text-xs text-green-700 mt-1">Shop ID: <span className="font-mono bg-white px-2 py-0.5 rounded border border-green-200">{shopeeShopId}</span></p>
                                    </div>
                                    <button onClick={handleOAuthLogin}
                                        className="px-4 py-2 bg-white text-slate-700 border border-slate-300 rounded-lg text-sm font-semibold hover:bg-slate-50 transition-colors flex items-center gap-2">
                                        <RefreshCw className="w-4 h-4" />
                                        Reconectar / Atualizar Token
                                    </button>
                                </div>
                            ) : (
                                <div className="flex flex-col items-center justify-center py-8 text-center space-y-4">
                                    <div className="w-16 h-16 bg-orange-100 rounded-full flex items-center justify-center">
                                        <Store className="w-8 h-8 text-orange-500" />
                                    </div>
                                    <div>
                                        <h3 className="text-lg font-bold text-slate-800">Conecte sua Loja</h3>
                                        <p className="text-sm text-slate-500 mx-auto max-w-sm mt-1">Para sincronizar produtos, autorize este sistema a acessar sua conta da Shopee.</p>
                                    </div>
                                    <button onClick={handleOAuthLogin}
                                        className="mt-2 bg-[#ee4d2d] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#d73f21] transition-colors shadow-md shadow-orange-500/20">
                                        Autorizar com a Shopee
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

            {/* ── Tab: Produtos ── */}
            {tab === 'products' && (
                <div className="space-y-4">
                    {!isConnected && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-amber-800 text-sm">
                            <AlertCircle className="w-5 h-5 shrink-0" />
                            Conecte sua loja Shopee na aba <strong>Configurações</strong> antes de gerenciar produtos.
                        </div>
                    )}

                    {/* Import from Shopee button */}
                    {isConnected && (
                        <div className="flex justify-end">
                            <button onClick={scanLinkedCatalog} disabled={scanningLinks || loadingProducts}
                                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 transition-colors disabled:opacity-50 shadow-sm">
                                {scanningLinks ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4 text-slate-500" />}
                                Varrer anuncios de {selectedStoreLabel}
                            </button>
                        </div>
                    )}

                    {linkScanSummary && (
                        <div className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900">
                            <p className="font-semibold">Varredura concluida: os vinculados abaixo estao bloqueados para novo envio.</p>
                            <p className="mt-1 text-xs">
                                {linkScanSummary.remoteItemCount} anuncio(s) na loja · {linkScanSummary.linkedProductCount} produto(s) identificado(s) por SKU · {linkScanSummary.newLinkCount} novo(s) vinculo(s) · {linkScanSummary.unmatchedRemoteCount} sem SKU correspondente
                            </p>
                        </div>
                    )}

                    {/* Stats */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                        {[
                            { label: 'Total', value: stats.total, color: 'slate' },
                            { label: 'Ativos', value: stats.synced, color: 'green' },
                            { label: 'Inativos', value: stats.inactive, color: 'amber' },
                            { label: 'Não sincronizados', value: stats.notSynced, color: 'slate' },
                        ].map(s => (
                            <div key={s.label} className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm">
                                <p className="text-xs text-slate-500">{s.label}</p>
                                <p className="text-2xl font-bold text-slate-800 mt-0.5">{s.value}</p>
                            </div>
                        ))}
                    </div>

                    {/* Filters + Search */}
                    <div className="flex flex-col gap-3">
                        <div className="flex flex-col sm:flex-row gap-3">
                            <div className="relative flex-1">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input value={searchQ} onChange={e => setSearchQ(e.target.value)}
                                    placeholder="Buscar por nome ou SKU..."
                                    className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white" />
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="text-xs text-slate-500 whitespace-nowrap">R$</span>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="Mín"
                                    value={priceMin}
                                    onChange={e => setPriceMin(e.target.value)}
                                    className="w-24 px-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
                                />
                                <span className="text-xs text-slate-400">—</span>
                                <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    placeholder="Máx"
                                    value={priceMax}
                                    onChange={e => setPriceMax(e.target.value)}
                                    className="w-24 px-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
                                />
                                {(priceMin || priceMax) && (
                                    <button
                                        onClick={() => { setPriceMin(''); setPriceMax(''); }}
                                        className="text-xs text-slate-400 hover:text-slate-600 px-2"
                                        title="Limpar filtro de preço"
                                    >✕</button>
                                )}
                            </div>
                        </div>
                        <div className="flex gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium">
                            {([
                                ['all', 'Todos'],
                                ['synced', '🟢 Ativos'],
                                ['not_synced', '⚫ Não sincronizados'],
                                ['inactive', '🟡 Inativos'],
                            ] as [Filter, string][]).map(([id, label]) => (
                                <button key={id} onClick={() => setFilter(id)}
                                    className={`px-3 py-1.5 rounded-lg transition-all whitespace-nowrap ${filter === id ? 'bg-white shadow-sm text-slate-900' : 'text-slate-500 hover:text-slate-700'}`}>
                                    {label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Table */}
                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                        {loadingProducts ? (
                            <div className="flex items-center justify-center py-16">
                                <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
                            </div>
                        ) : filtered.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                                <Package className="w-10 h-10 mb-2 opacity-30" />
                                <p className="text-sm">Nenhum produto encontrado</p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-50 border-b border-slate-100">
                                        <tr>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Produto</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600 hidden md:table-cell">Categoria Shopee</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Status</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Preço Shopee</th>
                                            <th className="text-right px-4 py-3 font-semibold text-slate-600">Ações</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {filtered.map(p => (
                                            <React.Fragment key={p.product_id}>
                                            <tr className="hover:bg-slate-50/50 transition-colors">
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-3">
                                                        {p.images?.[0] ? (
                                                            <img src={p.images[0]} alt={p.name} className="w-10 h-10 rounded-lg object-contain bg-slate-100 shrink-0" />
                                                        ) : (
                                                            <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                                                                <Package className="w-5 h-5 text-slate-300" />
                                                            </div>
                                                        )}
                                                        <div className="min-w-0">
                                                            {renamingProductId === p.product_id ? (
                                                                <div className="flex items-center gap-1">
                                                                    <input
                                                                        autoFocus
                                                                        type="text"
                                                                        value={renameInput}
                                                                        onChange={e => setRenameInput(e.target.value)}
                                                                        onKeyDown={e => e.key === 'Enter' && handleQuickRename(p)}
                                                                        className="w-64 max-w-full px-2 py-1 border border-orange-300 rounded-lg text-sm focus:ring-1 focus:ring-orange-500"
                                                                        placeholder="Novo nome do produto"
                                                                    />
                                                                    <button
                                                                        onClick={() => handleQuickRename(p)}
                                                                        disabled={savingRenameProductId === p.product_id}
                                                                        className="p-1 rounded bg-green-500 text-white hover:bg-green-600 disabled:opacity-50"
                                                                        title="Salvar e sincronizar"
                                                                    >
                                                                        {savingRenameProductId === p.product_id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                                                    </button>
                                                                    <button
                                                                        onClick={() => { setRenamingProductId(null); setRenameInput(''); }}
                                                                        disabled={savingRenameProductId === p.product_id}
                                                                        className="p-1 rounded bg-slate-200 text-slate-600 hover:bg-slate-300 disabled:opacity-50"
                                                                        title="Cancelar"
                                                                    >
                                                                        <X className="w-3 h-3" />
                                                                    </button>
                                                                </div>
                                                            ) : p.shopee_item_id ? (
                                                                <a
                                                                    href={`https://shopee.com.br/product/${shopeeShopId}/${p.shopee_item_id}`}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="font-medium text-slate-800 hover:text-orange-600 whitespace-normal break-words flex items-start gap-1 transition-colors"
                                                                >
                                                                    <span className="whitespace-normal break-words">{p.name}</span>
                                                                    <ExternalLink className="w-3 h-3 shrink-0 text-slate-400" />
                                                                </a>
                                                            ) : (
                                                                <p className="font-medium text-slate-800 whitespace-normal break-words">{p.name}</p>
                                                            )}
                                                            <p className="text-xs text-slate-400 font-mono">{p.sku || '—'}</p>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="px-4 py-3 hidden md:table-cell">
                                                    <span className="text-xs text-slate-500">
                                                        {p.shopee_category_name || <span className="italic text-slate-300">Não mapeado</span>}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <StatusBadge status={p.status} />
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-2">
                                                        {editingPrice[p.product_id] !== undefined ? (
                                                            <>
                                                                <input
                                                                    type="number"
                                                                    step="0.01"
                                                                    autoFocus
                                                                    value={editingPrice[p.product_id] / 100}
                                                                    onChange={e => setEditingPrice(prev => ({
                                                                        ...prev,
                                                                        [p.product_id]: Math.round(parseFloat(e.target.value) * 100)
                                                                    }))}
                                                                    onBlur={e => { if (!e.target.value) setEditingPrice(prev => { const n = { ...prev }; delete n[p.product_id]; return n; }); }}
                                                                    className="w-24 px-2 py-1 border border-orange-400 rounded-lg text-xs focus:ring-1 focus:ring-orange-500"
                                                                />
                                                                {p.shopee_item_id && (
                                                                    <button onClick={() => handleUpdatePrice(p)}
                                                                        className="p-1 rounded bg-green-500 text-white hover:bg-green-600">
                                                                        <Check className="w-3 h-3" />
                                                                    </button>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <span
                                                                onClick={() => setEditingPrice(prev => ({
                                                                    ...prev,
                                                                    [p.product_id]: p.shopee_price || p.price_retail || 0
                                                                }))}
                                                                title="Clique para editar"
                                                                className="text-sm font-medium text-slate-700 cursor-pointer hover:text-orange-600 transition-colors"
                                                            >
                                                                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((p.shopee_price || p.price_retail || 0) / 100)}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                <td className="px-4 py-3">
                                                    <div className="flex items-center gap-2 justify-end">
                                                        {/* Toggle ativo/inativo */}
                                                        {p.shopee_item_id && (
                                                            <button
                                                                onClick={() => {
                                                                    setRenamingProductId(p.product_id);
                                                                    setRenameInput(p.name || '');
                                                                }}
                                                                title="Editar somente nome e sincronizar"
                                                                className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors text-slate-500"
                                                            >
                                                                <Pencil className="w-4 h-4 text-orange-500" />
                                                            </button>
                                                        )}
                                                        {p.shopee_item_id && (
                                                            <button onClick={() => handleToggleStatus(p)} title={p.status === 'active' ? 'Desativar' : 'Ativar'}
                                                                className="p-1.5 rounded-lg hover:bg-slate-100 transition-colors text-slate-500">
                                                                {p.status === 'active'
                                                                    ? <ToggleRight className="w-5 h-5 text-green-500" />
                                                                    : <ToggleLeft className="w-5 h-5 text-slate-400" />
                                                                }
                                                            </button>
                                                        )}
                                                        {p.shopee_item_id && (
                                                            <button
                                                                onClick={() => handleDeleteShopeeProductAndLink(p)}
                                                                disabled={unlinkingProductId === p.product_id}
                                                                title="Apagar da Shopee e excluir vinculo"
                                                                className="p-1.5 rounded-lg hover:bg-red-50 transition-colors text-slate-500 disabled:opacity-50"
                                                            >
                                                                {unlinkingProductId === p.product_id
                                                                    ? <Loader2 className="w-4 h-4 animate-spin text-red-500" />
                                                                    : <Trash2 className="w-4 h-4 text-red-500" />
                                                                }
                                                            </button>
                                                        )}
                                                        {/* Actions */}
                                                        {p.status === 'not_synced' ? (
                                                            linkingProductId === p.product_id ? (
                                                                <div className="flex items-center gap-1">
                                                                    <input
                                                                        autoFocus
                                                                        type="number"
                                                                        value={linkInput}
                                                                        onChange={e => setLinkInput(e.target.value)}
                                                                        onKeyDown={e => e.key === 'Enter' && handleManualLink(p)}
                                                                        placeholder="Item ID Shopee"
                                                                        className="w-28 px-2 py-1 border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-orange-500"
                                                                    />
                                                                    <button onClick={() => handleManualLink(p)}
                                                                        className="p-1 rounded bg-green-500 text-white hover:bg-green-600">
                                                                        <Check className="w-3 h-3" />
                                                                    </button>
                                                                    <button onClick={() => { setLinkingProductId(null); setLinkInput(''); }}
                                                                        className="p-1 rounded bg-slate-200 text-slate-600 hover:bg-slate-300">
                                                                        <X className="w-3 h-3" />
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <div className="flex items-center gap-1">
                                                                    <button
                                                                        onClick={() => setSyncModal(toLocalProduct(p))}
                                                                        className="px-3 py-1.5 rounded-lg text-xs font-semibold transition-all bg-[#ee4d2d] text-white hover:bg-[#d73f21]">
                                                                        Sincronizar
                                                                    </button>
                                                                    <button
                                                                        onClick={() => { setLinkingProductId(p.product_id); setLinkInput(''); }}
                                                                        title="Vincular a item já existente na Shopee"
                                                                        className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 transition-colors">
                                                                        <Tag className="w-3.5 h-3.5" />
                                                                    </button>
                                                                </div>
                                                            )
                                                        ) : (
                                                            <span title={`Item Shopee: ${p.shopee_item_id}`}
                                                                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-400 cursor-default select-none">
                                                                #{p.shopee_item_id}
                                                            </span>
                                                        )}
                                                    </div>
                                                </td>

                                                {/* Expand chevron */}
                                                <td className="px-2">
                                                    <button onClick={() => setExpandedProductId(expandedProductId === p.product_id ? null : p.product_id)}
                                                        className="p-1 rounded hover:bg-slate-100 transition-colors text-slate-400"
                                                        title="Expandir detalhes">
                                                        {expandedProductId === p.product_id
                                                            ? <ChevronDown className="w-4 h-4" />
                                                            : <ChevronRight className="w-4 h-4" />}
                                                    </button>
                                                </td>
                                            </tr>

                                            {/* ── Expanded panel ─────────────────────── */}
                                            {expandedProductId === p.product_id && (
                        <ExpandedItemPanel
                            p={p}
                            shopeeShopId={selectedShopId}
                            connectionId={selectedConnectionId}
                                                    onClose={() => setExpandedProductId(null)}
                                                    onPriceChange={val => setEditingPrice(prev => ({ ...prev, [p.product_id]: val }))}
                                                    editingPriceVal={editingPrice[p.product_id]}
                                                    onSaved={() => { setExpandedProductId(null); loadProducts(); }}
                                                />
                                            )}
                                            </React.Fragment>

                                        ))}

                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {syncModal && (
                        <ShopeeSyncModal
                            product={syncModal}
                            company={company}
                            connectionId={selectedConnectionId}
                            storeLabel={selectedStoreLabel}
                            shopeeShopId={selectedShopId}
                            historicalProducts={products}
                            variationGroups={variationGroups}
                            onClose={() => setSyncModal(null)}
                            onSuccess={() => { setSyncModal(null); loadProducts(); }}
                        />
                    )}
                </div>
            )}

            {/* ── Tab: Pedidos ── */}
            {tab === 'bulk' && (
                <div className="space-y-4">
                    {!isConnected && (
                        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-center gap-3 text-amber-800 text-sm">
                            <AlertCircle className="w-5 h-5 shrink-0" />
                            Conecte sua loja Shopee na aba <strong>Configurações</strong> antes de enviar em massa.
                        </div>
                    )}

                    <div className="overflow-hidden rounded-2xl border border-blue-200 bg-white shadow-sm">
                        <div className="flex flex-col gap-3 border-b border-blue-100 bg-blue-50 p-4 md:flex-row md:items-center md:justify-between">
                            <div>
                                <h2 className="font-bold text-blue-950">Anúncios já vinculados — não serão reenviados</h2>
                                <p className="text-xs text-blue-800">A varredura compara o SKU do anúncio e os SKUs das variações na loja selecionada.</p>
                            </div>
                            <button
                                type="button"
                                onClick={scanLinkedCatalog}
                                disabled={!isConnected || scanningLinks || loadingProducts}
                                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                            >
                                {scanningLinks ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                                {scanningLinks ? 'Varrendo...' : 'Varrer antes de enviar'}
                            </button>
                        </div>
                        {!linkScanSummary ? (
                            <div className="p-4 text-sm text-amber-800">A fila de novos envios fica bloqueada até concluir esta varredura.</div>
                        ) : (
                            <div className="border-b border-slate-100 bg-green-50 p-4 text-xs text-green-900">
                                Varredura concluída: {linkScanSummary.remoteItemCount} anúncio(s), {linkScanSummary.linkedProductCount} produto(s) identificados por SKU, {linkScanSummary.newLinkCount} novo(s) vínculo(s) e {linkScanSummary.unmatchedRemoteCount} sem correspondência local.
                            </div>
                        )}
                        <div className="max-h-72 overflow-auto divide-y divide-slate-100">
                            {linkedProducts.length === 0 ? (
                                <p className="p-4 text-sm text-slate-500">Nenhum vínculo registrado nesta conta.</p>
                            ) : linkedProducts.map(product => (
                                <div key={product.product_id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="min-w-0">
                                        <p className="truncate text-sm font-semibold text-slate-800">{product.name}</p>
                                        <p className="font-mono text-xs text-slate-500">{product.sku || 'sem SKU'}</p>
                                    </div>
                                    <a
                                        href={selectedShopId ? `https://shopee.com.br/product/${encodeURIComponent(String(selectedShopId))}/${product.shopee_item_id}` : `https://seller.shopee.com.br/portal/product/${product.shopee_item_id}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
                                    >
                                        Item #{product.shopee_item_id} <ExternalLink className="h-3 w-3" />
                                    </a>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                        {[
                            { label: 'Já vinculados', value: linkedProducts.length },
                            { label: 'Não sincronizados', value: bulkCandidates.length },
                            { label: 'Prontos para automatico', value: bulkReadinessSummary.ready },
                            { label: 'Precisam revisao', value: bulkReadinessSummary.review },
                            { label: 'Selecionados', value: bulkSelectedCount },
                        ].map(s => (
                            <div key={s.label} className="bg-white border border-slate-100 rounded-xl p-4 shadow-sm">
                                <p className="text-xs text-slate-500">{s.label}</p>
                                <p className="text-2xl font-bold text-slate-800 mt-0.5">{s.value}</p>
                            </div>
                        ))}
                    </div>

                    {bulkRunItems.length > 0 && (
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                            <div className="p-4 border-b border-slate-100 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                                <div>
                                    <h2 className="text-base font-bold text-slate-800">Histórico do lote</h2>
                                    <p className="text-xs text-slate-500">Acompanhe o que foi publicado, pulado ou falhou durante a sequencia atual.</p>
                                </div>
                                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                                    <div className="rounded-xl bg-green-50 px-3 py-2 text-green-700">
                                        <p className="font-bold text-base">{bulkPublishedCount}</p>
                                        <p>Publicados</p>
                                    </div>
                                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-slate-700">
                                        <p className="font-bold text-base">{bulkSkippedCount}</p>
                                        <p>Pulados</p>
                                    </div>
                                    <div className="rounded-xl bg-red-50 px-3 py-2 text-red-700">
                                        <p className="font-bold text-base">{bulkFailedCount}</p>
                                        <p>Falhas</p>
                                    </div>
                                </div>
                            </div>
                            <div className="border-b border-slate-100 bg-slate-50/70 p-4">
                                <div className="mb-2 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                                    <div>
                                        <p className="text-xs font-semibold uppercase text-slate-500">Progresso do envio</p>
                                        <p className="text-sm font-bold text-slate-800">
                                            {bulkProcessedCount}/{bulkTotalCount} concluídos
                                            {bulkActiveRunItem ? ` · agora: ${bulkActiveRunItem.name}` : ''}
                                        </p>
                                    </div>
                                    <div className="text-xs font-semibold text-slate-600">
                                        {bulkProgressPercent}% · {bulkPendingCount} na fila
                                    </div>
                                </div>
                                <div
                                    aria-label="Progresso do envio em massa Shopee"
                                    aria-valuemin={0}
                                    aria-valuemax={100}
                                    aria-valuenow={bulkProgressPercent}
                                    role="progressbar"
                                    className="h-3 w-full overflow-hidden rounded-full bg-slate-200"
                                >
                                    <div
                                        className="h-full rounded-full bg-orange-500 transition-all duration-500"
                                        style={{ width: `${bulkProgressPercent}%` }}
                                    />
                                </div>
                                <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-500">
                                    <span>Processados: {bulkProcessedCount}</span>
                                    <span>Em revisão: {bulkActiveProduct ? 1 : 0}</span>
                                    <span>Pendentes: {bulkPendingCount}</span>
                                </div>
                            </div>
                            <div className="divide-y divide-slate-100">
                                {bulkRunItems.map(item => {
                                    const tone =
                                        item.status === 'published' ? 'bg-green-100 text-green-700' :
                                        item.status === 'skipped' ? 'bg-slate-100 text-slate-700' :
                                        item.status === 'failed' ? 'bg-red-100 text-red-700' :
                                        item.status === 'active' ? 'bg-orange-100 text-orange-700' :
                                        'bg-slate-100 text-slate-500';
                                    const label =
                                        item.status === 'published' ? 'Publicado' :
                                        item.status === 'skipped' ? 'Pulado' :
                                        item.status === 'failed' ? 'Falhou' :
                                        item.status === 'active' ? 'Em revisao' :
                                        'Na fila';
                                    return (
                                        <div key={item.productId} className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between">
                                            <div className="min-w-0">
                                                <p className="font-medium text-slate-800 whitespace-normal break-words">{item.name}</p>
                                                <p className="text-xs text-slate-400 font-mono">{item.sku || 'sem SKU'}</p>
                                                {item.message && <p className="mt-1 text-xs text-slate-500">{item.message}</p>}
                                            </div>
                                            <span className={`w-fit rounded-lg px-2.5 py-1 text-xs font-semibold ${tone}`}>
                                                {label}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                        <div className="p-4 border-b border-slate-100 grid grid-cols-1 xl:grid-cols-[minmax(360px,1fr)_auto] gap-3 xl:items-center">
                            <div className="flex min-w-0 flex-col gap-2 md:flex-row">
                                <div className="relative min-w-[320px] flex-1">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    value={bulkSearchQ}
                                    onChange={e => setBulkSearchQ(e.target.value)}
                                    placeholder="Buscar produto não sincronizado por nome ou SKU..."
                                    className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
                                />
                                </div>
                                <select
                                    value={bulkAutoFilter}
                                    onChange={e => setBulkAutoFilter(e.target.value as BulkAutoFilter)}
                                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 focus:ring-2 focus:ring-orange-500 md:w-64"
                                >
                                    <option value="all">Todos</option>
                                    <option value="ready">Prontos para automatico</option>
                                    <option value="review">Precisam revisao</option>
                                </select>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                                <button
                                    onClick={() => selectBulkReadyProducts(bulkFiltered)}
                                    disabled={!isConnected || !linkScanSummary || loadingProducts || bulkFiltered.length === 0}
                                    className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 transition-colors disabled:opacity-50"
                                >
                                    Selecionar automaticos
                                </button>
                                <button
                                    onClick={() => setBulkSelectedIds([])}
                                    disabled={bulkSelectedCount === 0}
                                    className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 transition-colors disabled:opacity-50"
                                >
                                    Limpar seleção
                                </button>
                                <button
                                    onClick={startBulkAssistedSync}
                                    disabled={!isConnected || !linkScanSummary || loadingProducts || bulkSelectedCount === 0}
                                    className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#ee4d2d] text-white hover:bg-[#d73f21] transition-colors disabled:opacity-50 flex items-center gap-2"
                                >
                                    <Upload className="w-4 h-4" />
                                    Iniciar envio assistido
                                </button>
                            </div>
                        </div>

                        <div className="p-4 bg-orange-50 border-b border-orange-100 text-sm text-orange-900">
                            Somente produtos sem vínculo entram nesta fila. Depois da varredura, o envio abre a revisão da Shopee em sequência.
                        </div>

                        {loadingProducts ? (
                            <div className="flex items-center justify-center py-16">
                                <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
                            </div>
                        ) : bulkFiltered.length === 0 ? (
                            <div className="flex flex-col items-center justify-center py-16 text-slate-400">
                                <Package className="w-10 h-10 mb-2 opacity-30" />
                                <p className="text-sm">Nenhum produto pendente encontrado</p>
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-sm">
                                    <thead className="bg-slate-50 border-b border-slate-100">
                                        <tr>
                                            <th className="w-12 px-4 py-3 text-left">
                                                <input
                                                    type="checkbox"
                                                    checked={bulkAllVisibleSelected}
                                                    onChange={toggleBulkVisibleSelection}
                                                    disabled={!isConnected || loadingProducts || bulkSelectableVisibleIds.length === 0}
                                                    aria-label={bulkAllVisibleSelected ? 'Limpar selecao visivel' : 'Selecionar todos os itens visiveis'}
                                                    className="w-4 h-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500 disabled:opacity-50"
                                                />
                                            </th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Produto</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Preço</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Estoque</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Mídia</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Status</th>
                                            <th className="text-left px-4 py-3 font-semibold text-slate-600">Motivos</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-50">
                                        {bulkFiltered.map(p => {
                                            const hasImage = (p.images?.length || 0) > 0;
                                            const isSelected = bulkSelectedSet.has(p.product_id);
                                            const isUpdate = isBulkUpdateCandidate(p);
                                            const readiness = bulkReadinessById.get(p.product_id);
                                            const reasons = [
                                                ...(isUpdate ? [{
                                                    level: 'warning' as const,
                                                    code: 'update_existing_item',
                                                    message: 'Item ja enviado: sera atualizado na Shopee.',
                                                }] : []),
                                                ...(readiness?.blockers || []),
                                                ...(readiness?.warnings || []),
                                            ].slice(0, 3);
                                            return (
                                                <tr key={p.product_id} className={`${isUpdate ? 'bg-blue-100/80 hover:bg-blue-100 border-l-4 border-blue-600 shadow-[inset_0_0_0_1px_rgba(37,99,235,0.12)]' : 'hover:bg-slate-50/50'} transition-colors`}>
                                                    <td className="px-4 py-3">
                                                        <input
                                                            type="checkbox"
                                                            checked={isSelected}
                                                            onChange={() => toggleBulkProductSelection(p.product_id)}
                                                            className="w-4 h-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500"
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <div className="flex items-center gap-3">
                                                            {p.images?.[0] ? (
                                                                <img src={p.images[0]} alt={p.name} className="w-10 h-10 rounded-lg object-contain bg-slate-100 shrink-0" />
                                                            ) : (
                                                                <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center shrink-0">
                                                                    <Package className="w-5 h-5 text-slate-300" />
                                                                </div>
                                                            )}
                                                            <div className="min-w-0">
                                                                <p className="font-medium text-slate-800 whitespace-normal break-words">{p.name}</p>
                                                                <p className="text-xs text-slate-400 font-mono">{p.sku || '—'}</p>
                                                            </div>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-700">
                                                        {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((p.price_retail || 0) / 100)}
                                                    </td>
                                                    <td className="px-4 py-3 text-slate-700">{p.stock_quantity ?? 0}</td>
                                                    <td className="px-4 py-3">
                                                        <div className="flex items-center gap-2 text-xs">
                                                            <span className={`px-2 py-1 rounded-lg ${hasImage ? 'bg-green-100 text-green-700' : 'bg-amber-100 text-amber-700'}`}>
                                                                {hasImage ? `${p.images?.length} imagem(ns)` : 'sem imagem'}
                                                            </span>
                                                            {p.video_url && <span className="px-2 py-1 rounded-lg bg-blue-100 text-blue-700">vídeo</span>}
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {readiness?.status === 'ready' ? (
                                                            <span className={`text-xs font-semibold ${isUpdate ? 'inline-flex rounded-full bg-blue-700 text-white px-2 py-1 shadow-sm' : 'text-green-700'}`}>
                                                                {isUpdate ? 'Atualização pronta' : 'Automatico pronto'}
                                                            </span>
                                                        ) : (
                                                            <span className={`text-xs font-semibold ${isUpdate ? 'inline-flex rounded-full bg-blue-700 text-white px-2 py-1 shadow-sm' : 'text-amber-700'}`}>
                                                                {isUpdate ? 'Revisar atualização' : 'Revisar mídia'}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        {reasons.length === 0 ? (
                                                            <span className="text-xs text-slate-400">Sem bloqueios</span>
                                                        ) : (
                                                            <div className="space-y-1">
                                                                {reasons.map(reason => (
                                                                    <p key={`${p.product_id}-${reason.code}`} className={`text-xs ${reason.level === 'blocker' ? 'text-red-700' : reason.code === 'update_existing_item' ? 'font-medium text-blue-800' : 'text-amber-700'}`}>
                                                                        {reason.message}
                                                                    </p>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>

                    {bulkActiveProduct && (
                        <>
                        <div
                            data-bulk-skip-bar
                            className="fixed left-1/2 top-4 z-[80] w-[min(92vw,520px)] -translate-x-1/2 rounded-2xl bg-slate-900 px-4 py-3 text-xs font-semibold text-white shadow-lg"
                        >
                            <div className="flex items-center justify-between gap-3">
                                <span className="min-w-0 truncate">
                                    Envio em massa {bulkCurrentPosition || 1}/{bulkQueueIds.length || 1} · {bulkActiveRunItem?.name || bulkActiveProduct.name}
                                </span>
                                <button
                                    type="button"
                                    onClick={skipBulkActiveProduct}
                                    title="Pula este produto e abre o próximo do lote"
                                    className="shrink-0 rounded-full bg-white/10 px-3 py-1 text-white transition-colors hover:bg-white/20"
                                >
                                    Pular este produto
                                </button>
                            </div>
                        </div>
                        <ShopeeSyncModal
                            key={bulkActiveProduct.id}
                            product={bulkActiveProduct}
                            company={company}
                            connectionId={selectedConnectionId}
                            storeLabel={selectedStoreLabel}
                            shopeeShopId={selectedShopId}
                            historicalProducts={products}
                            variationGroups={variationGroups}
                            autoPublish={Boolean(bulkAutoPreset)}
                            bulkAutoPreset={bulkAutoPreset}
                            onBulkAutoPresetReady={setBulkAutoPreset}
                            onClose={closeBulkAssistedSync}
                            onSuccess={handleBulkModalSuccess}
                            onError={handleBulkModalError}
                        />
                        </>
                    )}
                </div>
            )}

            {tab === 'orders' && (
                <ShopeeOrdersTab key={selectedConnectionId} isConnected={isConnected} connectionId={selectedConnectionId} initialStatusFilter={requestedOrderStatus} />
            )}

            {/* ── Tab: Financeiro ── */}
            {tab === 'finance' && (
                <ShopeeFinanceTab key={selectedConnectionId} connectionId={selectedConnectionId} />
            )}

            {/* ── Tab: Impressoras ── */}
            {tab === 'printers' && (
                <ShopeePrintersTab />
            )}
        </div>
    );
}

// ─── Sync Modal ───────────────────────────────────────────────────────────────
export function ShopeeSyncModal({
    product, company, historicalProducts, variationGroups, connectionId = PRIMARY_SHOPEE_CONNECTION_ID, storeLabel = 'Mercado do Vale (M)', shopeeShopId = null, autoPublish = false, bulkAutoPreset = null, onBulkAutoPresetReady, onPublished, onClose, onSuccess, onError
}: { product: LocalProduct; company: Company | null; historicalProducts: ShopeeProduct[]; variationGroups?: ShopeeVariationGroup[]; connectionId?: string; storeLabel?: string; shopeeShopId?: string | null; autoPublish?: boolean; bulkAutoPreset?: ShopeeBulkAutoPreset | null; onBulkAutoPresetReady?: (preset: ShopeeBulkAutoPreset) => void; onPublished?: (publishedProductIds?: string[]) => void; onClose: () => void; onSuccess: (publishedProductIds?: string[]) => void; onError?: (message: string) => void }) {
    const shopeeConnectionUrl = useCallback(
        (url: string) => withShopeeConnection(url, connectionId),
        [connectionId],
    );
    const [step, setStep] = useState<1 | 2 | 3>(1);
    const [catSearch, setCatSearch] = useState('');
    const [allCatTree, setAllCatTree] = useState<any[]>([]);
    const [catBreadcrumb, setCatBreadcrumb] = useState<any[]>([]); // stack of parent nodes
    const [loadingCats, setLoadingCats] = useState(false);
    const [selectedCat, setSelectedCat] = useState<any>(null);
    const [attributes, setAttributes] = useState<ShopeeAttributeField[]>([]);
    const [loadingAttrs, setLoadingAttrs] = useState(false);
    const [attributesLoadedForCategoryId, setAttributesLoadedForCategoryId] = useState('');
    const [attrValues, setAttrValues] = useState<Record<number, string | string[]>>({});
    const [brandOptions, setBrandOptions] = useState<ShopeeBrandOption[]>([]);
    const [selectedBrandId, setSelectedBrandId] = useState('');
    const [loadingBrands, setLoadingBrands] = useState(false);
    const [syncing, setSyncing] = useState(false);
    const [publishWithVariations, setPublishWithVariations] = useState(false);
    const [selectedVariationGroupId, setSelectedVariationGroupId] = useState('');
    const [vpsVariationGroup, setVpsVariationGroup] = useState<ShopeeVariationGroup | null>(null);
    const [persistingVariationGroup, setPersistingVariationGroup] = useState(false);

    const initialDefaults = resolveShopeeSyncDefaults(product);
    const defaultDescription = initialDefaults.description;
    const defaultStock = initialDefaults.stock;
    const [blingPhysicalDefaults, setBlingPhysicalDefaults] = useState<{ weightKg?: number; dimensions?: LocalProduct['dimensions'] } | null>(null);
    const defaultWeightKg = (() => {
        const directWeight = Number(product.weight_kg);
        if (Number.isFinite(directWeight) && directWeight > 0) return directWeight;

        const shippingWeight = Number(product.shipping_weight);
        if (Number.isFinite(shippingWeight) && shippingWeight > 0) return shippingWeight / 1000;

        const blingWeight = Number(blingPhysicalDefaults?.weightKg);
        if (Number.isFinite(blingWeight) && blingWeight > 0) return blingWeight;

        return 0.3;
    })();
    const initialVariationGroupForGallery = (variationGroups || []).find((group) =>
        group.parent.id === product.id || group.children.some((child) => child.id === product.id)
    );
    const initialGalleryUrls = initialVariationGroupForGallery
        ? buildMarketplaceParentGallery(
            initialVariationGroupForGallery.parent,
            initialVariationGroupForGallery.children,
            { minimumCount: 3, maxCount: 9 }
        )
        : collectMarketplaceProductImages(product).slice(0, 9);
    const primaryImage = initialGalleryUrls[0] || '';
    const gtinValue = (product.eans || []).find((ean) => typeof ean === 'string' && ean.trim()) || '';
    const initialGtinMode = gtinValue && isNoGtinValue(gtinValue) ? 'no_gtin' : 'code';
    const initialGtinInput = initialGtinMode === 'code' ? gtinValue.trim() : '';
    const normalizedDimensions = normalizeProductDimensions(product.dimensions) as Record<string, any> | null;
    const blingDimensions = normalizeProductDimensions(blingPhysicalDefaults?.dimensions) as Record<string, any> | null;
    const specsPackageLength = readPositiveSpecValue(product.specs, ['dimensions.depth_cm', 'dimensions.depth', 'dimensions.length_cm', 'dimensions.length', 'dimensions.comprimento', 'dimensions.profundidade', 'depth_cm', 'depth', 'length_cm', 'length', 'comprimento', 'profundidade']);
    const specsPackageWidth = readPositiveSpecValue(product.specs, ['dimensions.width_cm', 'dimensions.width', 'dimensions.largura', 'width_cm', 'width', 'largura']);
    const specsPackageHeight = readPositiveSpecValue(product.specs, ['dimensions.height_cm', 'dimensions.height', 'dimensions.altura', 'height_cm', 'height', 'altura']);
    const packageLength = Number(
        normalizedDimensions?.depth_cm ??
        normalizedDimensions?.depth ??
        normalizedDimensions?.length_cm ??
        normalizedDimensions?.length ??
        normalizedDimensions?.comprimento ??
        normalizedDimensions?.profundidade ??
        0
    ) || specsPackageLength || Number(product.shipping_length ?? 0) || Number(
        blingDimensions?.depth_cm ??
        blingDimensions?.depth ??
        blingDimensions?.length_cm ??
        blingDimensions?.length ??
        blingDimensions?.comprimento ??
        blingDimensions?.profundidade ??
        0
    ) || 0;
    const packageWidth = Number(
        normalizedDimensions?.width_cm ??
        normalizedDimensions?.width ??
        normalizedDimensions?.largura ??
        0
    ) || specsPackageWidth || Number(product.shipping_width ?? 0) || Number(
        blingDimensions?.width_cm ??
        blingDimensions?.width ??
        blingDimensions?.largura ??
        0
    ) || 0;
    const packageHeight = Number(
        normalizedDimensions?.height_cm ??
        normalizedDimensions?.height ??
        normalizedDimensions?.altura ??
        0
    ) || specsPackageHeight || Number(product.shipping_height ?? 0) || Number(
        blingDimensions?.height_cm ??
        blingDimensions?.height ??
        blingDimensions?.altura ??
        0
    ) || 0;
    const packageDimension = useMemo(() => ({
        package_length: Math.max(1, Math.round(packageLength || 20)),
        package_width: Math.max(1, Math.round(packageWidth || 15)),
        package_height: Math.max(1, Math.round(packageHeight || 10)),
    }), [packageHeight, packageLength, packageWidth]);
    const defaultVideoUrl = (() => {
        if (typeof product.video_url === 'string' && product.video_url.trim()) {
            return product.video_url.trim();
        }
        return buildSynologyVideoUrl(company?.synologyVideoBaseUrl, product.sku, company?.synologyVideoExtension);
    })();

    const [itemName, setItemName] = useState((product.name || '').slice(0, 120));
    const [itemDescription, setItemDescription] = useState(defaultDescription);
    const [shopeePrice, setShopeePrice] = useState((product.price_retail || 0) / 100);
    const [shopeeStock, setShopeeStock] = useState(defaultStock);
    const [shopeeCalcTaxes, setShopeeCalcTaxes] = useState('0');
    const [shopeeCalcExtras, setShopeeCalcExtras] = useState('0');
    const [shopeeCalcMargin, setShopeeCalcMargin] = useState('10');
    const [gtinMode, setGtinMode] = useState<'code' | 'no_gtin'>(initialGtinMode);
    const [gtinInput, setGtinInput] = useState(initialGtinInput);
    const [mediaImages, setMediaImages] = useState<EditableImage[]>(() =>
        initialGalleryUrls.map((image) => ({ image_url: image }))
    );
    const [mediaVideos, setMediaVideos] = useState<EditableVideo[]>(() =>
        defaultVideoUrl ? [{ file_name: defaultVideoUrl.split('/').pop() || 'video.mp4', video_url: defaultVideoUrl }] : []
    );
    const [mediaBusy, setMediaBusy] = useState(false);
    const [syncDebugEntries, setSyncDebugEntries] = useState<SyncDebugEntry[]>([]);
    const [syncSteps, setSyncSteps] = useState<SyncStep[]>(() => createShopeeSyncSteps());
    const [syncResult, setSyncResult] = useState<SyncResult | null>(null);
    const syncDebugEntriesRef = useRef<SyncDebugEntry[]>([]);
    const descriptionDirtyRef = useRef(false);
    const titleDirtyRef = useRef(false);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const videoInputRef = useRef<HTMLInputElement>(null);
    const templateAutoAppliedRef = useRef(false);
    const explicitCategoryLockedRef = useRef(false);
    const autoPublishAdvancedRef = useRef(false);
    const autoPublishStartedRef = useRef(false);
    const variationGalleryAppliedRef = useRef('');
    const activeFieldTemplate = useMemo(() => resolveShopeeFieldTemplate(product), [product]);
    const [shopeeTemplates, setShopeeTemplates] = useState<ShopeeTemplate[]>([]);
    const [selectedTemplateId, setSelectedTemplateId] = useState('');
    const [suggestedTemplateId, setSuggestedTemplateId] = useState('');
    const [modelShopeeAttributeDefaults, setModelShopeeAttributeDefaults] = useState<Record<string, string | string[]>>({});
    const selectedShopeeTemplate = useMemo(
        () => shopeeTemplates.find((template) => template.id === selectedTemplateId) || null,
        [selectedTemplateId, shopeeTemplates]
    );
    const titleSafety = useMemo(
        () => analyzeShopeeTitleSafety(itemName, selectedShopeeTemplate?.dangerousTerms || []),
        [itemName, selectedShopeeTemplate]
    );
    const availableVariationGroups = useMemo(() => {
        const groups = variationGroups || [];
        if (!vpsVariationGroup || groups.some((group) => group.id === vpsVariationGroup.id)) return groups;
        return [...groups, vpsVariationGroup];
    }, [variationGroups, vpsVariationGroup]);
    useEffect(() => {
        if (!product.offer_type || product.shopee_strategy !== 'variation') return;
        const offerGroup = availableVariationGroups.find((group) =>
            group.children.some((child) => child.id === product.id)
        );
        if (!offerGroup) return;
        setPublishWithVariations(true);
        setSelectedVariationGroupId((current) => current || offerGroup.id);
    }, [availableVariationGroups, product.id, product.offer_type, product.shopee_strategy]);
    const nameSuggestedVariationGroup = useMemo(() => suggestShopeeVariationGroupByName(
        product,
        historicalProducts.map((candidate) => toLocalProduct(candidate))
    ), [historicalProducts, product]);
    const suggestedVariationGroup = useMemo(() => {
        const alreadyGrouped = availableVariationGroups.some((group) =>
            group.parent.id === product.id ||
            group.children.some((child) => child.id === product.id)
        );
        if (alreadyGrouped) return null;

        return nameSuggestedVariationGroup;
    }, [availableVariationGroups, nameSuggestedVariationGroup, product.id]);
    const rawSelectedVariationGroup = useMemo(
        () => availableVariationGroups.find((group) => group.id === selectedVariationGroupId) || null,
        [availableVariationGroups, selectedVariationGroupId]
    );
    const selectedVariationGroup = useMemo(() => {
        if (!rawSelectedVariationGroup) return null;
        if (!nameSuggestedVariationGroup) return rawSelectedVariationGroup;

        const selectedIds = new Set([
            rawSelectedVariationGroup.parent.id,
            ...rawSelectedVariationGroup.children.map((child) => child.id),
        ]);
        const nameSuggestionTouchesSelectedGroup = [
            nameSuggestedVariationGroup.parent,
            ...nameSuggestedVariationGroup.children,
        ].some((candidate) => selectedIds.has(candidate.id));

        if (!nameSuggestionTouchesSelectedGroup) return rawSelectedVariationGroup;

        return normalizeShopeeVariationGroupForPublish({
            ...rawSelectedVariationGroup,
            children: [
                ...rawSelectedVariationGroup.children,
                ...nameSuggestedVariationGroup.children,
            ],
        });
    }, [nameSuggestedVariationGroup, rawSelectedVariationGroup]);
    useEffect(() => {
        if (!publishWithVariations || !selectedVariationGroup) return;
        if (variationGalleryAppliedRef.current === selectedVariationGroup.id) return;

        const galleryUrls = buildMarketplaceParentGallery(
            selectedVariationGroup.parent,
            selectedVariationGroup.children,
            { minimumCount: 3, maxCount: 9 }
        );
        setMediaImages((current) => {
            const next: EditableImage[] = galleryUrls.map((imageUrl) => ({ image_url: imageUrl }));
            const seen = new Set(galleryUrls);
            for (const image of current) {
                if (next.length >= 9) break;
                const imageUrl = String(image.image_url || '').trim();
                if (imageUrl && seen.has(imageUrl)) continue;
                if (imageUrl) seen.add(imageUrl);
                next.push(image);
            }
            return next;
        });
        variationGalleryAppliedRef.current = selectedVariationGroup.id;
    }, [publishWithVariations, selectedVariationGroup]);
    const variationDimensions = useMemo(
        () => selectedVariationGroup ? detectShopeeVariationDimensions(selectedVariationGroup) : [],
        [selectedVariationGroup]
    );
    const variationValidation = useMemo(
        () => selectedVariationGroup ? validateShopeeVariationGroup(selectedVariationGroup, variationDimensions) : null,
        [selectedVariationGroup, variationDimensions]
    );
    const existingVariationItemId = useMemo(
        () => {
            if (rawSelectedVariationGroup) {
                const selectedGroupItemId = findExistingShopeeItemIdForGroup(
                    [rawSelectedVariationGroup.parent, ...rawSelectedVariationGroup.children],
                    product
                );
                if (selectedGroupItemId) return selectedGroupItemId;
            }

            return findExistingShopeeItemIdForGroup(
                availableVariationGroups.flatMap((group) => [group.parent, ...group.children]),
                product
            );
        },
        [availableVariationGroups, product, rawSelectedVariationGroup]
    );

    useEffect(() => {
        const alreadyLoaded = availableVariationGroups.some((group) =>
            group.parent.id === product.id ||
            group.children.some((child) => child.id === product.id)
        );
        if (alreadyLoaded) return;

        const parentId = product.parent_id || product.id;
        if (!parentId) return;

        let cancelled = false;

        const loadVpsVariationGroup = async () => {
            try {
                const [parentProduct, children] = await Promise.all([
                    vpsApiService.getProductById(parentId, true),
                    vpsApiService.getProductsByParentId(parentId),
                ]);
                if (cancelled) return;
                if (!parentProduct || !Array.isArray(children) || children.length < 2) {
                    setVpsVariationGroup(null);
                    return;
                }

                const ids = children.map((child: any) => String(child.id));
                const records = await shopeeProductService.getByProductIds(ids);
                if (cancelled) return;

                const itemIdByProductId = new Map((records || []).map((record: any) => [
                    String(record.product_id),
                    Number(record.shopee_item_id) || null,
                ]));

                const parentLocalProduct = toLocalProductFromVpsProduct(parentProduct, normalizePositiveId(parentProduct?.shopee_item_id));
                const childProducts = children.map((child: any) =>
                    toLocalProductFromVpsProduct(child, itemIdByProductId.get(String(child.id)) || normalizePositiveId(child.shopee_item_id))
                );
                const groupChildren = productLooksLikeVariationOption(parentLocalProduct)
                    ? [parentLocalProduct, ...childProducts.filter((child) => child.id !== parentLocalProduct.id)]
                    : childProducts;

                setVpsVariationGroup(normalizeShopeeVariationGroupForPublish({
                    id: String(parentId),
                    parent: parentLocalProduct,
                    children: groupChildren,
                }));
            } catch (error) {
                console.warn('[Shopee Sync] Failed to load VPS variation group:', error);
                if (!cancelled) setVpsVariationGroup(null);
            }
        };

        loadVpsVariationGroup();

        return () => {
            cancelled = true;
        };
    }, [availableVariationGroups, product.id, product.parent_id]);

    const findTemplateCategoryNode = useCallback((categoryId?: number | null) => {
        if (!categoryId) return null;
        const stack = [...allCatTree];
        while (stack.length > 0) {
            const current = stack.shift();
            if (Number(current?.category_id) === Number(categoryId)) return current;
            stack.push(...getCategoryChildren(current));
        }
        return null;
    }, [allCatTree]);

    const applyTemplate = useCallback((template: ShopeeTemplate, options: { force?: boolean } = {}) => {
        const applied = applyShopeeTemplateToProduct(product, template);

        if (applied.title && (options.force || !titleDirtyRef.current)) {
            setItemName(applied.title.slice(0, 120));
        }

        if (applied.description && (options.force || !descriptionDirtyRef.current)) {
            setItemDescription(normalizeShopeeDescription(applied.description));
        }

        if (applied.price) {
            setShopeePrice(applied.price);
        }

        if (applied.gtinMode === 'no_gtin') {
            setGtinMode('no_gtin');
            setGtinInput('');
        } else if (applied.gtinMode === 'blank') {
            setGtinMode('code');
            setGtinInput('');
        }

        const attributeProductContext = {
            ...product,
            package_length: packageDimension.package_length,
            package_width: packageDimension.package_width,
            package_height: packageDimension.package_height,
        };
        const fieldTemplateValues = attributes.length > 0
            ? buildShopeeTemplateAttributeValues(attributes, product, activeFieldTemplate)
            : {};
        const mergedAttributeValues = alignShopeeAttributeDefaultsToOptions(attributes, mergeShopeeAttributeDefaults({
            universalDefaults: resolveUniversalShopeeAttributeDefaults(shopeeTemplates),
            fieldTemplateDefaults: fieldTemplateValues,
            selectedTemplateDefaults: applied.attributeValues,
            modelDefaults: modelShopeeAttributeDefaults,
            product: attributeProductContext,
        }));

        setAttrValues((current) => withShopeeNativeConditionAttributeDefault(attributes, { ...current, ...mergedAttributeValues }));

    }, [activeFieldTemplate, attributes, modelShopeeAttributeDefaults, packageDimension, product, shopeeTemplates]);

    // Carrega toda a árvore de categorias ao abrir o modal
    useEffect(() => {
        setLoadingCats(true);
        fetch(shopeeConnectionUrl('/api/shopee-catalog?action=categories'))
            .then(r => r.json())
            .then(data => setAllCatTree(buildCategoryTree(data.response?.category_list || [])))
            .catch(() => toast.error('Erro ao carregar categorias.'))
            .finally(() => setLoadingCats(false));
    }, [shopeeConnectionUrl]);

    const reloadShopeeTemplates = useCallback(async (options: { applySuggestion?: boolean } = {}) => {
        try {
            const templates = await shopeeTemplateService.list();
            setShopeeTemplates(templates);

            const suggested = resolveBestShopeeTemplate(product, templates);
            setSuggestedTemplateId(suggested?.id || '');

            setSelectedTemplateId((current) => {
                if (current && templates.some((template) => template.id === current)) return current;
                if (options.applySuggestion && suggested) return suggested.id;
                return '';
            });

            if (options.applySuggestion && suggested) {
                applyTemplate(suggested);
            }
        } catch (error) {
            console.warn('[Shopee Sync] Failed to load templates:', error);
        }
    }, [applyTemplate, product]);

    useEffect(() => {
        reloadShopeeTemplates({ applySuggestion: true });
    }, [reloadShopeeTemplates]);

    useEffect(() => {
        let active = true;
        explicitCategoryLockedRef.current = false;
        const resolveInitialCategory = async () => {
            let catId = product.shopee_category_id;
            let catName = product.shopee_category_name;

            if (!catId && product.model_id) {
                try {
                    const modelData = await modelService.getById(product.model_id);
                    setModelShopeeAttributeDefaults(extractModelShopeeAttributeDefaults(modelData));
                    const tmpl = modelData?.template_values;
                    if (tmpl?.shopee_category_id) {
                        catId = tmpl.shopee_category_id;
                        catName = tmpl.shopee_category_name || 'Categoria do Modelo';
                    }
                } catch (e) {
                    console.warn('[ShopeeSyncModal] Erro ao carregar categoria do modelo:', e);
                }
            } else if (!product.model_id) {
                setModelShopeeAttributeDefaults({});
            }

            if (active && catId) {
                selectCategory({
                    category_id: catId,
                    display_category_name: catName || `Categoria #${catId}`
                }, { lockCategory: true });
            }
        };

        resolveInitialCategory();
        return () => {
            active = false;
        };
    }, [product.id, product.model_id, product.shopee_category_id, product.shopee_category_name]);

    useEffect(() => {
        if (!bulkAutoPreset?.templateId || shopeeTemplates.length === 0) return;
        if (selectedTemplateId === bulkAutoPreset.templateId) return;

        const template = shopeeTemplates.find((candidate) => candidate.id === bulkAutoPreset.templateId);
        if (!template) return;

        setSelectedTemplateId(template.id);
        applyTemplate(template, { force: true });
    }, [applyTemplate, bulkAutoPreset, selectedTemplateId, shopeeTemplates]);

    useEffect(() => {
        const handleTemplatesUpdated = (event: StorageEvent) => {
            if (event.key === 'shopee_templates_updated') {
                reloadShopeeTemplates();
            }
        };
        const handleFocus = () => reloadShopeeTemplates();
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                reloadShopeeTemplates();
            }
        };

        window.addEventListener('storage', handleTemplatesUpdated);
        window.addEventListener('focus', handleFocus);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            window.removeEventListener('storage', handleTemplatesUpdated);
            window.removeEventListener('focus', handleFocus);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [reloadShopeeTemplates]);

    useEffect(() => {
        const groups = availableVariationGroups;
        const matching = groups.find((group) =>
            group.parent.id === product.id ||
            group.children.some((child) => child.id === product.id)
        );
        if (!matching) {
            setSelectedVariationGroupId('');
            setPublishWithVariations(false);
            return;
        }
        setSelectedVariationGroupId(matching.id);
        setPublishWithVariations(true);
    }, [availableVariationGroups, product.id]);

    const persistSuggestedVariationGroup = useCallback(async () => {
        if (!suggestedVariationGroup || persistingVariationGroup) return;

        setPersistingVariationGroup(true);
        try {
            const result = await vpsApiService.updateProductVariationGroup(
                suggestedVariationGroup.parent.id,
                suggestedVariationGroup.children.map((child) => child.id)
            );

            if (!result.ok) {
                throw new Error('Falha ao gravar grupo de variacoes na VPS.');
            }

            setVpsVariationGroup(suggestedVariationGroup);
            setSelectedVariationGroupId(suggestedVariationGroup.id);
            setPublishWithVariations(true);
            toast.success(`Grupo criado com ${suggestedVariationGroup.children.length} variacoes.`);
        } catch (error: any) {
            toast.error(error?.message || 'Erro ao criar grupo de variacoes.');
        } finally {
            setPersistingVariationGroup(false);
        }
    }, [persistingVariationGroup, suggestedVariationGroup]);

    useEffect(() => {
        const blingId = Number(product.bling_id);
        const hasProductWeight = Number(product.weight_kg) > 0 || Number(product.shipping_weight) > 0;
        const hasProductDimensions = packageLength > 0 && packageWidth > 0 && packageHeight > 0;
        const shouldRefreshFromBling = !product.description || Number(product.stock_quantity ?? 0) <= 0 || !hasProductWeight || !hasProductDimensions;
        if (!shouldRefreshFromBling) return;
        if (!Number.isFinite(blingId) || blingId <= 0) return;

        let cancelled = false;

        const loadBlingDefaults = async () => {
            try {
                const detail = await fetchBlingProductDetail(blingId);
                if (!detail) return;
                if (cancelled) return;

                const resolved = resolveShopeeSyncDefaults(product, detail);

                if (!descriptionDirtyRef.current && resolved.description) {
                    setItemDescription(resolved.description);
                }

                setShopeeStock(resolved.stock);

                if (resolved.weightKg || resolved.dimensions) {
                    setBlingPhysicalDefaults({
                        weightKg: resolved.weightKg,
                        dimensions: resolved.dimensions,
                    });
                }
            } catch (error) {
                console.error('[Shopee Sync] Failed to load Bling defaults:', error);
            }
        };

        loadBlingDefaults();

        return () => {
            cancelled = true;
        };
    }, [packageHeight, packageLength, packageWidth, product]);

    // Nível atual da árvore
    const currentCatLevel: any[] = catBreadcrumb.length === 0
        ? allCatTree
        : getCategoryChildren(catBreadcrumb[catBreadcrumb.length - 1]);

    const displayedCats = catSearch.trim()
        ? searchShopeeCategories(allCatTree, catSearch, 40)
        : currentCatLevel;

    const suggestedCategories = useMemo(
        () => suggestShopeeCategories({
            productName: product.name || '',
            categoryTree: allCatTree,
            historicalProducts: historicalProducts.filter((entry) => String(entry.product_id) !== String(product.id)),
            limit: 3,
        }),
        [allCatTree, historicalProducts, product.id, product.name]
    );

    const parsedPrice = (() => {
        const value = Number.parseFloat(String(shopeePrice || '').replace(',', '.'));
        if (Number.isFinite(value) && value > 0) return value;
        return Number(((product.price_retail || 0) / 100).toFixed(2));
    })();
    const parsedStock = Math.max(0, Number.parseInt(String(shopeeStock || '0'), 10) || 0);
    const availableImages = mediaImages;
    const availableVideos = mediaVideos;
    const attributesReady = Boolean(selectedCat?.category_id) &&
        attributesLoadedForCategoryId === String(selectedCat.category_id);
    const anatelState = getShopeeAnatelAttributeState(attributes, attrValues);
    const requiredAttributes = attributes.filter((attr) =>
        !(anatelState.omitLicense && attr.attribute_id === anatelState.licenseAttributeId) &&
        (attr.mandatory || attr.attribute_id === anatelState.parentAttributeId ||
            (anatelState.requiresLicense && attr.attribute_id === anatelState.licenseAttributeId))
    );
    const optionalAttributes = attributes.filter((attr) =>
        !requiredAttributes.includes(attr) &&
        !(anatelState.omitLicense && attr.attribute_id === anatelState.licenseAttributeId)
    );
    const missingRequiredAttributes = requiredAttributes.filter((attr) => !hasFilledAttributeValue(attrValues[attr.attribute_id]));
    const debugText = syncDebugEntries
        .map((entry) => `[${entry.timestamp}] ${entry.stage}\n${entry.payload}`)
        .join('\n\n');
    const sellerProductUrl = syncResult?.itemId
        ? `https://seller.shopee.com.br/portal/product/${syncResult.itemId}`
        : '';
    const publicProductUrl = syncResult?.itemId && shopeeShopId
        ? `https://shopee.com.br/product/${encodeURIComponent(String(shopeeShopId))}/${syncResult.itemId}`
        : '';

    const updateSyncStep = (key: SyncStepKey, status: SyncStepStatus, detail?: string) => {
        setSyncSteps((prev) => prev.map((step) =>
            step.key === key ? { ...step, status, detail } : step
        ));
    };
    const setSyncStepRunning = (key: SyncStepKey, detail?: string) => updateSyncStep(key, 'running', detail);
    const setSyncStepDone = (key: SyncStepKey, detail?: string) => updateSyncStep(key, 'done', detail);
    const setSyncStepSkipped = (key: SyncStepKey, detail?: string) => updateSyncStep(key, 'skipped', detail);
    const setSyncStepError = (key: SyncStepKey, detail?: string) => updateSyncStep(key, 'error', detail);

    const persistShopeeProductLink = async (shopeeItemId: number | string | null | undefined) => {
        const itemId = normalizePositiveId(shopeeItemId);
        if (!itemId) return null;

        await shopeeProductService.upsert({
            product_id: product.id,
            connection_id: connectionId,
            shopee_item_id: itemId,
            shopee_category_id: selectedCat?.category_id ?? product.shopee_category_id ?? null,
            shopee_category_name: selectedCat?.display_category_name || product.shopee_category_name || null,
            shopee_price: Math.round(parsedPrice * 100),
            status: 'active',
            last_synced_at: new Date().toISOString(),
        });

        return itemId;
    };

    const updateAttributeValue = (attributeId: number, value: string | string[]) => {
        setAttrValues((prev) => ({ ...prev, [attributeId]: value }));
    };

    const addImageFiles = async (files: FileList | null) => {
        if (!files) return;
        const selected = Array.from(files).slice(0, Math.max(0, 9 - mediaImages.length));
        if (selected.length === 0) return;

        try {
            const newImages: EditableImage[] = [];
            for (const file of selected) {
                if (!file.type.startsWith('image/')) continue;
                const dataUrl = await readFileAsDataUrl(file);
                newImages.push({ data_url: dataUrl, file_name: file.name });
            }
            if (newImages.length > 0) {
                setMediaImages(prev => [...prev, ...newImages].slice(0, 9));
            }
        } catch {
            toast.error('Falha ao ler uma das imagens selecionadas.');
        }
    };

    const addVideoFiles = async (files: FileList | null) => {
        if (!files) return;
        const selected = Array.from(files);
        if (selected.length === 0) return;

        try {
            const newVideos: EditableVideo[] = [];
            for (const file of selected) {
                if (!file.type.startsWith('video/')) continue;
                const dataUrl = await readFileAsDataUrl(file);
                newVideos.push({ data_url: dataUrl, file_name: file.name });
            }
            if (newVideos.length > 0) {
                setMediaVideos(newVideos.slice(0, 1));
                if (newVideos.length > 1 || mediaVideos.length > 0) {
                    toast.info('A Shopee geralmente permite apenas 1 video por item. Mantivemos somente o primeiro.');
                }
            }
        } catch {
            toast.error('Falha ao ler o video selecionado.');
        }
    };

    const handleCatClick = (cat: any) => {
        if (!isLeafCategory(cat)) {
            // Navega para o próximo nível
            setCatBreadcrumb(prev => [...prev, cat]);
            setCatSearch('');
        } else {
            // Categoria folha — seleciona
            selectCategory(cat, { lockCategory: true });
        }
    };

    const selectCategory = async (cat: any, options: { lockCategory?: boolean } = { lockCategory: true }) => {
        if (options.lockCategory) {
            explicitCategoryLockedRef.current = true;
        }
        setSelectedCat(cat);
        setStep(2);
        setAttributes([]);
        setAttributesLoadedForCategoryId('');
        setLoadingAttrs(true);
        setLoadingBrands(true);
        setAttrValues({});
        setBrandOptions([]);
        setSelectedBrandId('');
        try {
            const inferredBrandName = inferShopeeBrandName(product);
            const brandParams = new URLSearchParams({
                action: 'brand_list',
                category_id: String(cat.category_id),
                brand_name: inferredBrandName,
            });
            const promises: Promise<any>[] = [
                fetch(shopeeConnectionUrl(`/api/shopee-catalog?action=attributes&category_id=${cat.category_id}`)).then(res => res.json()),
                fetch(shopeeConnectionUrl(`/api/shopee-catalog?${brandParams.toString()}`)).then(res => res.json()),
            ];
            if (product.model_id) {
                promises.push(modelService.getById(product.model_id).catch(() => null));
            }
            const [data, brandDataRaw, modelData] = await Promise.all(promises);

            if (data.error && data.error !== '') {
                throw new Error(data.message || data.error);
            }
            const normalizedAttributes = normalizeShopeeAttributes(data);
            setAttributes(normalizedAttributes);
            setAttributesLoadedForCategoryId(String(cat.category_id));
            const templateValues = buildShopeeTemplateAttributeValues(normalizedAttributes, product, activeFieldTemplate);
            const universalTemplateValues = resolveUniversalShopeeAttributeDefaults(shopeeTemplates);
            const selectedTemplateValues = selectedShopeeTemplate?.attributeDefaults || {};
            const modelDefaults = extractModelShopeeAttributeDefaults(modelData);
            setModelShopeeAttributeDefaults(modelDefaults);
            const attributeProductContext = {
                ...product,
                package_length: packageDimension.package_length,
                package_width: packageDimension.package_width,
                package_height: packageDimension.package_height,
            };
            const mergedTemplateValues = withShopeeNativeConditionAttributeDefault(normalizedAttributes, alignShopeeAttributeDefaultsToOptions(normalizedAttributes, mergeShopeeAttributeDefaults({
                universalDefaults: universalTemplateValues,
                fieldTemplateDefaults: templateValues,
                selectedTemplateDefaults: selectedTemplateValues,
                modelDefaults,
                product: attributeProductContext,
            })));
            if (Object.keys(mergedTemplateValues).length > 0) {
                setAttrValues(mergedTemplateValues as Record<number, string | string[]>);
            }
            const brandData = brandDataRaw;
            if (brandData.error && brandData.error !== '') {
                console.warn('[Shopee Sync] Failed to load brand list:', brandData);
            } else {
                const nextBrandOptions = normalizeShopeeBrandOptions(brandData);
                setBrandOptions(nextBrandOptions);
                const matchedBrand = findShopeeBrandOption(nextBrandOptions, inferredBrandName);
                if (matchedBrand) {
                    setSelectedBrandId(String(matchedBrand.brand_id));
                }
            }
        } catch { toast.error('Erro ao carregar atributos.'); }
        finally {
            setLoadingAttrs(false);
            setLoadingBrands(false);
        }
    };

    useEffect(() => {
        if (!selectedShopeeTemplate?.shopeeCategoryId || allCatTree.length === 0) return;
        if (selectedCat && Number(selectedCat.category_id) === Number(selectedShopeeTemplate.shopeeCategoryId)) return;
        if (bulkAutoPreset?.categoryId && Number(selectedShopeeTemplate.shopeeCategoryId) !== Number(bulkAutoPreset.categoryId)) return;
        if (explicitCategoryLockedRef.current && !bulkAutoPreset?.categoryId) return;

        const templateCategory = findTemplateCategoryNode(selectedShopeeTemplate.shopeeCategoryId);
        if (templateCategory) {
            selectCategory(templateCategory, { lockCategory: false });
        }
    }, [allCatTree, bulkAutoPreset, findTemplateCategoryNode, selectedCat, selectedShopeeTemplate]);

    useEffect(() => {
        if (!bulkAutoPreset?.categoryId || allCatTree.length === 0) return;
        if (selectedCat && Number(selectedCat.category_id) === Number(bulkAutoPreset.categoryId)) return;

        const presetCategory = findTemplateCategoryNode(bulkAutoPreset.categoryId);
        if (presetCategory) {
            selectCategory(presetCategory, { lockCategory: false });
        }
    }, [allCatTree, bulkAutoPreset, findTemplateCategoryNode, selectedCat]);

    useEffect(() => {
        if (templateAutoAppliedRef.current) return;
        if (selectedShopeeTemplate || selectedCat || !activeFieldTemplate || allCatTree.length === 0) return;

        const templateCategory = findShopeeTemplateCategory(allCatTree, activeFieldTemplate);
        if (!templateCategory) return;

        templateAutoAppliedRef.current = true;
        selectCategory(templateCategory, { lockCategory: false });
    }, [activeFieldTemplate, allCatTree, selectedCat, selectedShopeeTemplate]);

    const collectShopeeBrandInfo = async () => {
        const selectedBrand = brandOptions.find((brand) => String(brand.brand_id) === String(selectedBrandId));
        if (selectedBrand) {
            return {
                brand_id: selectedBrand.brand_id,
                original_brand_name: selectedBrand.original_brand_name || selectedBrand.label,
            };
        }

        return {
            brand_id: 0,
            original_brand_name: (inferShopeeBrandName(product) || 'NoBrand').trim() || 'NoBrand',
        };
    };

    const buildAttributePayload = () => {
        return attributes
            .filter((attr) => !shouldSkipShopeeAttributePayload(attr, activeFieldTemplate) ||
                attr.attribute_id === anatelState.parentAttributeId ||
                (anatelState.requiresLicense && attr.attribute_id === anatelState.licenseAttributeId))
            .filter((attr) => !(anatelState.omitLicense && attr.attribute_id === anatelState.licenseAttributeId))
            .filter((attr) => hasFilledAttributeValue(attrValues[attr.attribute_id]) || getShopeeNativeConditionAttributeValue(attr))
            .map((attr) => {
                const currentValue = attrValues[attr.attribute_id];
                const nativeConditionValue = getShopeeNativeConditionAttributeValue(attr);
                const rawValue = hasFilledAttributeValue(currentValue) ? currentValue : nativeConditionValue;
                const valueList = (Array.isArray(rawValue) ? rawValue : [rawValue])
                    .map((entry) => String(entry || '').trim())
                    .filter(Boolean);

                const attributeValueList = valueList
                    .map((entry) => normalizeShopeeAttributeEntryForPayload(attr, entry))
                    .filter((entry) => String(entry || '').trim())
                    .map((entry) => buildShopeeAttributeValuePayload(attr, entry));

                return attributeValueList.length > 0 ? {
                    attribute_id: attr.attribute_id,
                    attribute_value_list: attributeValueList,
                } : null;
            })
            .filter(Boolean);
    };

    const renderAttributeField = (attr: ShopeeAttributeField) => {
        const currentValue = attrValues[attr.attribute_id];

        if (attr.input_kind === 'searchable') {
            const flatValue = Array.isArray(currentValue) ? currentValue[0] || '' : currentValue || '';
            return (
                <SearchableAttributeCombobox
                    attributeId={attr.attribute_id}
                    value={flatValue}
                    placeholder={attr.label}
                    connectionId={connectionId}
                    onChange={(next) => updateAttributeValue(attr.attribute_id, next)}
                />
            );
        }

        if (attr.input_kind === 'multiselect') {
            const selectedValues = Array.isArray(currentValue)
                ? currentValue.map((value) => getShopeeSelectFormValue(attr, String(value || ''))).filter(Boolean)
                : [];
            return (
                <div className="space-y-2">
                    <select
                        multiple
                        value={selectedValues}
                        onChange={(event) => {
                            const values = Array.from(event.currentTarget.selectedOptions).map((option) => option.value);
                            updateAttributeValue(attr.attribute_id, values);
                        }}
                        className="w-full min-h-[120px] px-3 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
                    >
                        {attr.attribute_value_list.map((option) => (
                            <option key={`${attr.attribute_id}-${option.value_id}-${option.raw_name}`} value={getShopeeOptionFormValue(option)}>
                                {option.label}
                            </option>
                        ))}
                    </select>
                    <p className="text-[11px] text-slate-400">Use Ctrl para selecionar mais de uma opcao.</p>
                </div>
            );
        }

        if (attr.input_kind === 'select') {
            const flatValue = Array.isArray(currentValue) ? currentValue[0] || '' : currentValue || '';
            return (
                <select
                    value={getShopeeSelectFormValue(attr, String(flatValue || ''))}
                    onChange={(event) => updateAttributeValue(attr.attribute_id, event.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
                >
                    <option value="">Selecione...</option>
                    {attr.attribute_value_list.map((option) => (
                        <option key={`${attr.attribute_id}-${option.value_id}-${option.raw_name}`} value={getShopeeOptionFormValue(option)}>
                            {option.label}
                        </option>
                    ))}
                </select>
            );
        }

        return (
            <input
                type="text"
                value={Array.isArray(currentValue) ? currentValue[0] || '' : currentValue || ''}
                onChange={(event) => updateAttributeValue(attr.attribute_id, event.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500 bg-white"
                placeholder={attr.label}
            />
        );
    };

    const handleAdvance = () => {
        if (!attributesReady) {
            toast.error('Aguarde a confirmação dos atributos da categoria Shopee.');
            return;
        }
        if (anatelState.errors.length > 0) {
            toast.error(anatelState.errors[0]);
            return;
        }
        if (missingRequiredAttributes.length > 0) {
            toast.error(`Preencha os atributos obrigatorios: ${missingRequiredAttributes.map((attr) => attr.label).join(', ')}`);
            return;
        }

        if (availableImages.length === 0) {
            toast.error('O produto precisa ter pelo menos 1 imagem para ser publicado na Shopee.');
            return;
        }

        setStep(3);
    };

    const pushSyncDebug = (stage: string, payload: unknown) => {
        const serialized = (() => {
            try {
                return typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
            } catch {
                return String(payload);
            }
        })();

        const entry = {
            stage,
            timestamp: new Date().toLocaleTimeString('pt-BR', { hour12: false }),
            payload: serialized.slice(0, 4000),
        };
        syncDebugEntriesRef.current = [...syncDebugEntriesRef.current, entry];
        setSyncDebugEntries((prev) => [
            ...prev,
            entry,
        ]);
    };

    const postShopeeDebug = async (action: string, body: Record<string, any>, debugLabel: string = action) => {
        pushSyncDebug(`${debugLabel}:request`, body);

        const res = await fetch(shopeeConnectionUrl(`/api/shopee-catalog?action=${action}`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });

        const text = await res.text();
        let data: any = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = null;
        }

        pushSyncDebug(`${debugLabel}:response`, {
            httpStatus: res.status,
            ok: res.ok,
            body: data ?? text,
        });

        if (!res.ok) {
            const rawMessage = data?.message || data?.error || text || `HTTP ${res.status}`;
            // video_upload_timeout (408): a Shopee aceitou o upload mas ainda esta
            // transcodificando/validando o video. O video_upload_id retornado nesse
            // estado NAO esta pronto para uso no add_item — se for repassado, a Shopee
            // rejeita com "invalid or expired vid". Por isso lancamos o erro aqui e
            // deixamos o chamador (postShopeeDebugWithRetry) reenviar o upload_video
            // ate obter um HTTP 200 limpo, em vez de usar um vid prematuro.
            const friendlyMessage =
                action === 'upload_video' && String(rawMessage).includes('error_not_found')
                    ? 'O backend atual nao suporta upload_video. O localhost esta usando uma API remota sem essa rota.'
                    : rawMessage;
            throw new Error(`[${action}] ${friendlyMessage}`);
        }

        if (data?.error && data.error !== '') {
            const rawMessage = data.message || data.error;
            const friendlyMessage =
                action === 'upload_video' && String(rawMessage).includes('error_not_found')
                    ? 'O backend atual nao suporta upload_video. O localhost esta usando uma API remota sem essa rota.'
                    : rawMessage;
            throw new Error(`[${action}] ${friendlyMessage}`);
        }

        return data;
    };

    const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

    const postShopeeDebugWithRetry = async (
        action: string,
        body: Record<string, any>,
        debugLabel: string = action,
        options: { retries?: number; delaysMs?: number[]; shouldRetry?: (error: any) => boolean } = {},
    ) => {
        const retries = Math.max(0, options.retries ?? 2);
        const delaysMs = options.delaysMs || [4000, 9000];
        const shouldRetry = options.shouldRetry || (() => false);
        let lastError: any = null;

        for (let attempt = 0; attempt <= retries; attempt += 1) {
            try {
                return await postShopeeDebug(action, body, attempt === 0 ? debugLabel : `${debugLabel}:attempt_${attempt + 1}`);
            } catch (error: any) {
                lastError = error;
                const canRetry = attempt < retries && shouldRetry(error);
                if (!canRetry) throw error;

                const delayMs = delaysMs[Math.min(attempt, delaysMs.length - 1)] || 4000;
                pushSyncDebug(`${debugLabel}:retry`, {
                    attempt: attempt + 1,
                    next_attempt: attempt + 2,
                    delay_ms: delayMs,
                    message: error?.message || error,
                });
                await wait(delayMs);
            }
        }

        throw lastError;
    };

    const getShopeeDebug = async (action: string, debugLabel: string = action, queryParams?: Record<string, any>) => {
        const searchParams = new URLSearchParams({ action });
        Object.entries(queryParams || {}).forEach(([key, value]) => {
            if (value !== undefined && value !== null && String(value).trim() !== '') {
                searchParams.set(key, String(value));
            }
        });

        pushSyncDebug(`${debugLabel}:request`, { action, ...(queryParams || {}) });

        const res = await fetch(shopeeConnectionUrl(`/api/shopee-catalog?${searchParams.toString()}`));
        const text = await res.text();
        let data: any = null;
        try {
            data = text ? JSON.parse(text) : null;
        } catch {
            data = null;
        }

        pushSyncDebug(`${debugLabel}:response`, {
            httpStatus: res.status,
            ok: res.ok,
            body: data ?? text,
        });

        if (!res.ok) {
            throw new Error(`[${action}] ${data?.message || data?.error || text || `HTTP ${res.status}`}`);
        }

        return data;
    };

    const collectShopeeStockContext = async () => {
        const locationIds = new Set<string>();
        let merchantId = '';

        try {
            const shopInfo = await getShopeeDebug('shop_info', 'stock_context:shop_info');
            const shopInfoMerchantId = String(
                shopInfo?.response?.main_account_id ||
                shopInfo?.response?.merchant_id ||
                shopInfo?.main_account_id ||
                shopInfo?.merchant_id ||
                ''
            ).trim();

            if (shopInfoMerchantId) {
                merchantId = shopInfoMerchantId;
            }

            pushSyncDebug('stock_context:shop_info_summary', {
                merchant_id: merchantId || null,
                shop_id: shopInfo?.response?.shop_id || shopInfo?.shop_id || null,
                shop_name: shopInfo?.response?.shop_name || shopInfo?.shop_name || null,
            });
        } catch (error: any) {
            pushSyncDebug('stock_context:shop_info:error', error?.message || error);
        }

        for (const probe of [
            { action: 'warehouse_detail', label: 'stock_context:warehouse_detail' },
            { action: 'warehouse_list', label: 'stock_context:warehouse_list' },
            { action: 'warehouse_locations', label: 'stock_context:warehouse_locations' },
        ]) {
            try {
                const data = await getShopeeDebug(
                    probe.action,
                    probe.label,
                    probe.action === 'warehouse_locations' && merchantId ? { merchant_id: merchantId } : undefined
                );
                extractShopeeLocationIds(data).forEach((value) => locationIds.add(value));
            } catch (error: any) {
                pushSyncDebug(`${probe.label}:error`, error?.message || error);
            }
        }

        const resolved = Array.from(locationIds);
        pushSyncDebug('add_item:stock_context_summary', {
            merchant_id: merchantId || null,
            location_ids: resolved,
            location_count: resolved.length,
        });

        return resolved;
    };

    const normalizeShopeeDuplicateLookup = (value: unknown) =>
        String(value ?? '').trim().toLowerCase();

    const isShopeeVideoDispatcherError = (message: unknown) =>
        /mms error|get video dispatcher info fail|video dispatcher|242400101/i.test(String(message ?? ''));

    const getShopeeSavedVideoCount = (item: any) => {
        const videoInfo = item?.video_info;
        if (Array.isArray(videoInfo)) return videoInfo.length;
        if (Array.isArray(videoInfo?.video_list)) return videoInfo.video_list.length;
        if (Array.isArray(videoInfo?.video_id_list)) return videoInfo.video_id_list.length;
        return videoInfo?.video_id ? 1 : 0;
    };

    const findExistingShopeeItemForDuplicate = async (payload: Record<string, any>) => {
        const targetSku = normalizeShopeeDuplicateLookup(payload.item_sku);
        const targetName = normalizeShopeeDuplicateLookup(payload.item_name);

        for (const item_status of ['NORMAL', 'UNLIST']) {
            try {
                const catalog = await getShopeeDebug('get_full_catalog', `duplicate_lookup:${item_status}`, {
                    item_status,
                    page_size: 100,
                });
                const items = catalog?.response?.item_list || [];
                const match = Array.isArray(items)
                    ? items.find((item: any) => {
                        const itemSku = normalizeShopeeDuplicateLookup(item?.item_sku);
                        const itemName = normalizeShopeeDuplicateLookup(item?.item_name);
                        return (targetSku && itemSku === targetSku) || (targetName && itemName === targetName);
                    })
                    : null;

                if (match?.item_id) {
                    pushSyncDebug('duplicate_lookup:match', {
                        item_status,
                        item_id: match.item_id,
                        item_sku: match.item_sku || null,
                        item_name: match.item_name || null,
                        has_model: match.has_model ?? null,
                    });
                    return match;
                }
            } catch (error: any) {
                pushSyncDebug('duplicate_lookup:error', {
                    item_status,
                    message: error?.message || String(error),
                });
            }
        }

        pushSyncDebug('duplicate_lookup:not_found', {
            item_sku: payload.item_sku || null,
            item_name: payload.item_name || null,
        });
        return null;
    };

    const collectShopeeLogisticInfo = async () => {
        try {
            const data = await getShopeeDebug('logistics_channel_list', 'logistics_context:channel_list');
            const channelList =
                data?.response?.logistics_channel_list ||
                data?.response?.logistic_channel_list ||
                data?.response?.channel_list ||
                data?.logistics_channel_list ||
                data?.logistic_channel_list ||
                [];

            const logisticInfo = (Array.isArray(channelList) ? channelList : [])
                .filter((channel: any) => channel?.enabled === true || channel?.enabled === 1 || channel?.enabled === 'true')
                .map((channel: any) => {
                    const logisticId = Number(
                        channel?.logistic_id ??
                        channel?.logistics_channel_id ??
                        channel?.logistic_channel_id ??
                        channel?.channel_id
                    );

                    if (!Number.isFinite(logisticId) || logisticId <= 0) return null;
                    return { logistic_id: logisticId, enabled: true };
                })
                .filter(Boolean);

            pushSyncDebug('logistics_context:summary', {
                channel_count: Array.isArray(channelList) ? channelList.length : 0,
                enabled_channel_count: logisticInfo.length,
                logistic_info: logisticInfo,
            });

            if (logisticInfo.length > 0) return logisticInfo;
        } catch (error: any) {
            pushSyncDebug('logistics_context:channel_list:error', error?.message || error);
        }

        return [{ logistic_id: 80031, enabled: true }];
    };

    const publishShopeeItemWithStockFallback = async (basePayload: Record<string, any>, parsedStockValue: number) => {
        const locationIds = await collectShopeeStockContext();
        const variants = buildShopeeAddItemStockVariants({
            stock: parsedStockValue,
            locationIds,
        });

        pushSyncDebug('add_item:stock_variants', variants.map((variant) => ({
            key: variant.key,
            label: variant.label,
            stock_fields: variant.stockFields,
        })));

        let lastError: any = null;

        for (const variant of variants) {
            const payload = applyShopeeStockFields(basePayload, variant.stockFields);
            pushSyncDebug('add_item:payload_preview', {
                variant: variant.key,
                payload_keys: Object.keys(payload),
                image_count: Array.isArray(payload?.image?.image_id_list) ? payload.image.image_id_list.length : 0,
                video_count: Array.isArray(payload?.video_upload_id) ? payload.video_upload_id.length : 0,
                attribute_ids: Array.isArray(payload.attribute_list) ? payload.attribute_list.map((attr: any) => attr.attribute_id) : [],
                attribute_debug: summarizeShopeeAttributePayloadForDebug(payload, attributes),
                brand: payload.brand,
                logistic_info: payload.logistic_info,
                stock_fields: variant.stockFields,
                payload,
            });

            try {
                const data = await postShopeeDebugWithRetry('add_item', payload, `add_item:${variant.key}`, {
                    retries: 2,
                    delaysMs: [5000, 12000],
                    shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
                });
                pushSyncDebug('add_item:variant_success', {
                    variant: variant.key,
                    label: variant.label,
                });
                return data;
            } catch (error: any) {
                lastError = error;
                pushSyncDebug('add_item:variant_error', {
                    variant: variant.key,
                    label: variant.label,
                    message: error?.message || error,
                    attribute_debug: summarizeShopeeAttributePayloadForDebug(payload, attributes),
                });

                if (isShopeeAttributeValidationError(error?.message || error)) {
                    const sanitized = pruneOptionalCustomAttributePayload(payload, attributes);
                    if (sanitized.removedAttributes.length > 0) {
                        pushSyncDebug('add_item:attribute_retry_without_optional_custom_values', {
                            variant: variant.key,
                            label: variant.label,
                            removed_attribute_ids: sanitized.removedAttributes.map((attr: any) => attr.attribute_id),
                            removed_attributes: sanitized.removedAttributes,
                            attribute_debug: summarizeShopeeAttributePayloadForDebug(sanitized.payload, attributes),
                            message: error?.message || error,
                        });

                        try {
                            const data = await postShopeeDebugWithRetry('add_item', sanitized.payload, `add_item:${variant.key}:without_optional_custom_attributes`, {
                                retries: 2,
                                delaysMs: [5000, 12000],
                                shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
                            });
                            pushSyncDebug('add_item:variant_success', {
                                variant: `${variant.key}:without_optional_custom_attributes`,
                                label: `${variant.label} sem atributos opcionais customizados`,
                            });
                            return data;
                        } catch (retryError: any) {
                            lastError = retryError;
                            pushSyncDebug('add_item:variant_error', {
                                variant: `${variant.key}:without_optional_custom_attributes`,
                                label: `${variant.label} sem atributos opcionais customizados`,
                                message: retryError?.message || retryError,
                            });

                            if (!isShopeeSellerStockConstraintError(retryError?.message)) {
                                throw retryError;
                            }

                            continue;
                        }
                    }
                }

                if (isShopeeVideoDispatcherError(error?.message) && Array.isArray(payload.video_upload_id) && payload.video_upload_id.length > 0) {
                    const retryPayload = { ...payload };
                    delete retryPayload.video_upload_id;
                    pushSyncDebug('add_item:video_dispatcher_retry_without_video', {
                        variant: variant.key,
                        label: variant.label,
                        removed_video_upload_id: payload.video_upload_id,
                        message: error?.message || error,
                    });

                    try {
                        const data = await postShopeeDebugWithRetry('add_item', retryPayload, `add_item:${variant.key}:without_video`, {
                            retries: 2,
                            delaysMs: [5000, 12000],
                            shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
                        });
                        pushSyncDebug('add_item:variant_success', {
                            variant: `${variant.key}:without_video`,
                            label: `${variant.label} sem video`,
                        });
                        return {
                            ...data,
                            omitted_video_upload_id: true,
                        };
                    } catch (retryError: any) {
                        lastError = retryError;
                        pushSyncDebug('add_item:variant_error', {
                            variant: `${variant.key}:without_video`,
                            label: `${variant.label} sem video`,
                            message: retryError?.message || retryError,
                        });

                        if (!isShopeeSellerStockConstraintError(retryError?.message)) {
                            throw retryError;
                        }

                        continue;
                    }
                }

                if (!isShopeeSellerStockConstraintError(error?.message)) {
                    throw error;
                }
            }
        }

        throw lastError || new Error('Falha ao publicar produto na Shopee.');
    };

    const publishShopeeVariationItem = async (
        basePayload: Record<string, any>,
        variationPayload: Record<string, any>,
        variationPayloadParts: { tier_variation: any[]; model_list: any[] },
        parsedStockValue: number,
    ) => {
        try {
            return await postShopeeDebugWithRetry('add_item', variationPayload, 'add_item:variation', {
                retries: 2,
                delaysMs: [5000, 12000],
                shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
            });
        } catch (error: any) {
            if (isShopeeAttributeValidationError(error?.message || error)) {
                const sanitized = pruneOptionalCustomAttributePayload(variationPayload, attributes);
                if (sanitized.removedAttributes.length > 0) {
                    pushSyncDebug('add_item:attribute_retry_without_optional_custom_values', {
                        variant: 'variation',
                        removed_attribute_ids: sanitized.removedAttributes.map((attr: any) => attr.attribute_id),
                        removed_attributes: sanitized.removedAttributes,
                        attribute_debug: summarizeShopeeAttributePayloadForDebug(sanitized.payload, attributes),
                        message: error?.message || error,
                    });
                    return await postShopeeDebugWithRetry('add_item', sanitized.payload, 'add_item:variation:without_optional_custom_attributes', {
                        retries: 2,
                        delaysMs: [5000, 12000],
                        shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
                    });
                }
            }

            if (!isShopeeSellerStockConstraintError(error?.message)) {
                throw error;
            }

            pushSyncDebug('add_item:variation_direct_error', {
                message: error?.message || error,
                fallback: 'create base item then init_tier_variation',
            });
        }

        let createdItem: any = null;
        try {
            createdItem = await publishShopeeItemWithStockFallback(basePayload, parsedStockValue);
        } catch (error: any) {
            const message = String(error?.message || error || '');
            if (!/duplicate|duplicad/i.test(message)) throw error;

            const existingItem = await findExistingShopeeItemForDuplicate(basePayload);
            if (!existingItem?.item_id) throw error;

            createdItem = {
                response: existingItem,
                reused_duplicate_item: true,
            };
            pushSyncDebug('add_item:variation_fallback_duplicate_reused', {
                item_id: existingItem.item_id,
                item_sku: existingItem.item_sku || null,
                item_name: existingItem.item_name || null,
            });
        }
        const itemId = Number(createdItem?.response?.item_id);
        pushSyncDebug('add_item:variation_fallback_base', {
            item_id: Number.isFinite(itemId) && itemId > 0 ? itemId : null,
            response: createdItem?.response || null,
        });

        if (!Number.isFinite(itemId) || itemId <= 0) {
            throw new Error('Shopee criou o item base, mas nao retornou item_id para inicializar as variacoes.');
        }

        if (createdItem?.reused_duplicate_item) {
            const modelListData = await getShopeeDebug('get_model_list', 'duplicate_variation:model_list_before_update', {
                item_id: itemId,
            });
            const existingModelList = modelListData?.response?.model || modelListData?.response?.model_list || [];
            if (Array.isArray(existingModelList) && existingModelList.length > 0) {
                const modelListForUpdate = mergeShopeeModelIdsBySku(variationPayloadParts.model_list, existingModelList);
                pushSyncDebug('duplicate_variation:update_existing_models', {
                    item_id: itemId,
                    existing_model_count: existingModelList.length,
                    requested_skus: variationPayloadParts.model_list.map((model: any) => model.model_sku),
                    matched_skus: modelListForUpdate
                        .filter((model: any) => Number(model?.model_id) > 0)
                        .map((model: any) => model.model_sku),
                });

                const updateData = await postShopeeDebug('update_model', {
                    item_id: itemId,
                    tier_variation: variationPayloadParts.tier_variation,
                    model: modelListForUpdate,
                }, 'duplicate_variation:update_model');

                return {
                    ...createdItem,
                    response: {
                        ...(createdItem?.response || {}),
                        item_id: itemId,
                        update_model: updateData?.response || updateData,
                    },
                };
            }
        }

        const initData = await postShopeeDebugWithRetry('init_tier_variation', {
            item_id: itemId,
            tier_variation: variationPayloadParts.tier_variation,
            model: variationPayloadParts.model_list,
        }, 'init_tier_variation', {
            retries: 2,
            delaysMs: [5000, 12000],
            shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
        });

        return {
            ...createdItem,
            response: {
                ...(createdItem?.response || {}),
                item_id: itemId,
                init_tier_variation: initData?.response || initData,
            },
        };
    };

    const handleSync = async () => {
        if (titleSafety.hasBlocks) {
            toast.error('Corrija os termos bloqueados no nome final da Shopee antes de publicar.');
            return;
        }

        if (publishWithVariations) {
            if (!selectedVariationGroup || !variationValidation?.ok) {
                toast.error('Revise o grupo de variacoes antes de publicar.');
                return;
            }
        }

        if (!selectedCat?.category_id) {
            toast.error('Selecione uma categoria antes de publicar.');
            setStep(1);
            return;
        }

        if (!attributesReady) {
            toast.error('Não foi possível conferir os atributos da categoria Shopee. Selecione-a novamente.');
            setStep(1);
            return;
        }

        if (anatelState.errors.length > 0) {
            toast.error(anatelState.errors[0]);
            setStep(2);
            return;
        }

        if (missingRequiredAttributes.length > 0) {
            toast.error(`Preencha os atributos obrigatorios: ${missingRequiredAttributes.map((attr) => attr.label).join(', ')}`);
            setStep(2);
            return;
        }

        if (availableImages.length === 0) {
            toast.error('O produto precisa ter pelo menos 1 imagem para ser publicado na Shopee.');
            setStep(2);
            return;
        }

        setSyncing(true);
        setMediaBusy(true);
        setSyncDebugEntries([]);
        setSyncSteps(createShopeeSyncSteps());
        setSyncResult(null);
        syncDebugEntriesRef.current = [];
        try {
            setSyncStepRunning('validate', 'Conferindo dados antes do envio');
            assertShopeeSearchableAttributesSelected(attributes, attrValues, pushSyncDebug);
            const attributeList = buildAttributePayload();
            const cleanItemName = (itemName.trim() || product.name || '').slice(0, 120);
            const cleanItemSku = String(product.sku || '').trim().slice(0, 100);
            const variationParentIdentity = publishWithVariations && selectedVariationGroup
                ? buildShopeeVariationParentIdentity(selectedVariationGroup, {
                    fallbackName: cleanItemName,
                    fallbackSku: cleanItemSku,
                })
                : null;
            const publishItemName = (variationParentIdentity?.item_name || cleanItemName).slice(0, 120);
            const publishItemSku = (variationParentIdentity?.item_sku || cleanItemSku || '').slice(0, 100) || undefined;
            const cleanDescription = (normalizeShopeeDescription(itemDescription) || cleanItemName).slice(0, 3000);
            const existingProductItemId = normalizePositiveId(product.shopee_item_id);
            let proactiveDuplicateItem: any = null;
            let proactiveDuplicateItemId: number | null = null;
            if (!existingVariationItemId && !existingProductItemId) {
                proactiveDuplicateItem = await findExistingShopeeItemForDuplicate({
                    item_sku: publishItemSku,
                    item_name: publishItemName,
                });
                proactiveDuplicateItemId = normalizePositiveId(proactiveDuplicateItem?.item_id);
            }
            const resolvedExistingVariationItemId = publishWithVariations
                ? existingVariationItemId || proactiveDuplicateItemId
                : existingVariationItemId;
            const resolvedExistingProductItemId = publishWithVariations
                ? existingProductItemId
                : existingProductItemId || proactiveDuplicateItemId;

            pushSyncDebug('existing_variation_item_id_source', {
                local_variation_item_id: existingVariationItemId || null,
                local_product_item_id: existingProductItemId || null,
                proactive_duplicate_item_id: proactiveDuplicateItemId,
                resolved_variation_item_id: resolvedExistingVariationItemId || null,
                resolved_product_item_id: resolvedExistingProductItemId || null,
                duplicate_item_sku: proactiveDuplicateItem?.item_sku || null,
                duplicate_item_name: proactiveDuplicateItem?.item_name || null,
            });

            if (resolvedExistingProductItemId && !existingProductItemId) {
                await persistShopeeProductLink(resolvedExistingProductItemId);
                pushSyncDebug('duplicate_lookup:local_link_saved', {
                    item_id: resolvedExistingProductItemId,
                    product_id: product.id,
                    reason: 'proactive duplicate match',
                });
            }

            const imageIdList: string[] = [];
            const videoUploadIdList: string[] = [];
            let videoUploadSkipped = false;
            let videoAlreadyPresentOnShopee = false;
            const expectedVideoCandidateCount = availableVideos.filter((video) =>
                Boolean(video.video_id || video.video_url || (video.data_url && video.data_url.startsWith('data:video/')))
            ).length;
            const weightValue = Number(defaultWeightKg.toFixed(3));
            const cleanGtin = gtinInput.trim();
            const gtinPayloadValue = gtinMode === 'no_gtin'
                ? 'SEM GTIN'
                : cleanGtin;

            pushSyncDebug('add_item:stock_diagnostics', {
                raw_shopeeStock_state: shopeeStock,
                parsedStock,
                product_stock_quantity: product.stock_quantity ?? null,
                track_inventory: product.track_inventory ?? null,
                selected_category_id: selectedCat.category_id,
                required_attributes_count: requiredAttributes.length,
                filled_attributes_count: attributeList.length,
                selected_brand_id: selectedBrandId || null,
                product_brand: product.brand || null,
                inferred_brand: inferShopeeBrandName(product) || null,
                video_candidates_count: expectedVideoCandidateCount,
                video_candidates: availableVideos.map((video) => ({
                    has_video_id: Boolean(video.video_id),
                    has_video_url: Boolean(video.video_url),
                    has_data_url: Boolean(video.data_url),
                    file_name: video.file_name || null,
                })),
                item_sku: publishItemSku || null,
                gtin_mode: gtinMode,
                gtin_value: gtinPayloadValue || null,
            });
            setSyncStepDone('validate', `${attributeList.length} atributo(s) prontos`);

            setSyncStepRunning('download_images', `Preparando ${availableImages.length} foto(s)`);
            const imageUploadInputs: Array<{ image_id?: string; data_url?: string; file_name?: string }> = [];
            for (const image of availableImages) {
                if (image.image_id) {
                    imageUploadInputs.push({ image_id: String(image.image_id), file_name: image.file_name });
                    continue;
                }

                if (!image.data_url && !image.image_url) continue;
                const resolvedImageDataUrl = image.data_url || (image.image_url ? await readRemoteUrlAsDataUrl(image.image_url) : '');
                if (!resolvedImageDataUrl) continue;
                imageUploadInputs.push({
                    data_url: resolvedImageDataUrl,
                    file_name: image.file_name || 'image.jpg',
                });
            }
            setSyncStepDone('download_images', `${imageUploadInputs.length} foto(s) prontas`);

            setSyncStepRunning('upload_images', `Enviando ${imageUploadInputs.length} foto(s)`);
            for (const image of imageUploadInputs) {
                if (image.image_id) {
                    imageIdList.push(String(image.image_id));
                    continue;
                }
                const uploadData = await postShopeeDebug('upload_image', {
                    image_data_url: image.data_url,
                    file_name: image.file_name || 'image.jpg',
                });
                const uploadedId = uploadData?.response?.image_info?.image_id || uploadData?.response?.image_id;
                if (!uploadedId) {
                    throw new Error(uploadData?.message || uploadData?.error || 'Falha no upload de imagem');
                }
                imageIdList.push(String(uploadedId));
            }
            setSyncStepDone('upload_images', `${imageIdList.length} foto(s) na Shopee`);

            if (imageIdList.length === 0) {
                throw new Error('O produto precisa ter pelo menos 1 imagem valida para publicar.');
            }

            const variationImageIdsByProductId: Record<string, string> = {};
            if (publishWithVariations && selectedVariationGroup) {
                for (const child of selectedVariationGroup.children) {
                    const firstImage = Array.isArray(child.images)
                        ? child.images
                            .map((image) => (typeof image === 'string' ? image.trim() : ''))
                            .find(Boolean) || ''
                        : '';
                    if (!firstImage) {
                        pushSyncDebug('variation_image:missing', {
                            product_id: child.id,
                            sku: child.sku || null,
                            name: child.name || null,
                            image_count: Array.isArray(child.images) ? child.images.length : 0,
                        });
                        continue;
                    }
                    if (typeof firstImage === 'string' && firstImage.startsWith('sg-')) {
                        variationImageIdsByProductId[child.id] = firstImage;
                        continue;
                    }
                    try {
                        const resolvedImageDataUrl = typeof firstImage === 'string'
                            ? await readRemoteUrlAsDataUrl(firstImage)
                            : '';
                        if (!resolvedImageDataUrl) continue;
                        const uploadData = await postShopeeDebug('upload_image', {
                            image_data_url: resolvedImageDataUrl,
                            file_name: `${child.sku || child.id}.jpg`,
                        }, `upload_image:variation:${child.sku || child.id}`);
                        const uploadedId = uploadData?.response?.image_info?.image_id || uploadData?.response?.image_id;
                        if (uploadedId) variationImageIdsByProductId[child.id] = String(uploadedId);
                    } catch (error: any) {
                        pushSyncDebug('variation_image:skipped', {
                            product_id: child.id,
                            sku: child.sku || null,
                            image_url: firstImage,
                            reason: error?.message || String(error),
                        });
                        continue;
                    }
                }
                pushSyncDebug('variation_image:coverage', {
                    uploaded_count: Object.keys(variationImageIdsByProductId).length,
                    child_count: selectedVariationGroup.children.length,
                    missing: selectedVariationGroup.children
                        .filter((child) => !variationImageIdsByProductId[child.id])
                        .map((child) => ({
                            product_id: child.id,
                            sku: child.sku || null,
                            name: child.name || null,
                        })),
                });
            }

            setSyncStepRunning('prepare_video', `${expectedVideoCandidateCount} video(s) encontrado(s)`);
            if (expectedVideoCandidateCount > 0 && resolvedExistingVariationItemId) {
                try {
                    const existingVideoData = await getShopeeDebug('get_item_base_info', 'video_precheck:existing_item', {
                        item_id_list: resolvedExistingVariationItemId,
                    });
                    const existingItem = existingVideoData?.response?.item_list?.[0] || null;
                    const existingVideoCount = getShopeeSavedVideoCount(existingItem);
                    videoAlreadyPresentOnShopee = existingVideoCount > 0;
                    pushSyncDebug('video_precheck:existing_item_summary', {
                        item_id: resolvedExistingVariationItemId,
                        saved_video_count: existingVideoCount,
                        will_upload_video: !videoAlreadyPresentOnShopee,
                    });
                } catch (error: any) {
                    pushSyncDebug('video_precheck:existing_item_error', {
                        item_id: resolvedExistingVariationItemId,
                        message: error?.message || String(error),
                    });
                }
            }
            setSyncStepDone(
                'prepare_video',
                expectedVideoCandidateCount > 0
                    ? (videoAlreadyPresentOnShopee ? 'Video ja existe na Shopee' : 'Video pronto para envio')
                    : 'Sem video para enviar'
            );

            if (videoAlreadyPresentOnShopee) {
                setSyncStepSkipped('upload_video', 'Item ja possui video salvo');
                pushSyncDebug('upload_video:skipped_existing_video', {
                    item_id: resolvedExistingVariationItemId,
                    reason: 'Item Shopee ja possui video salvo.',
                });
            } else if (expectedVideoCandidateCount === 0) {
                setSyncStepSkipped('upload_video', 'Nenhum video selecionado');
            } else {
                setSyncStepRunning('upload_video', 'Enviando video a Shopee');
                for (const video of availableVideos) {
                    if (video.video_id) {
                        videoUploadIdList.push(String(video.video_id));
                        continue;
                    }

                    const resolvedVideoDataUrl = video.data_url?.startsWith('data:video/')
                        ? video.data_url
                        : '';
                    if (!video.video_url && !resolvedVideoDataUrl) continue;

                    try {
                        const videoUploadPayload = {
                            ...(video.video_url ? { video_url: video.video_url } : { video_data_url: resolvedVideoDataUrl }),
                            file_name: video.file_name || 'video.mp4',
                        };
                        // Retry enquanto o video ainda estiver sendo processado pela Shopee:
                        // o upload_video so devolve um video_upload_id valido para uso no add_item
                        // quando retorna HTTP 200 limpo. Em 408 video_upload_timeout o ID retornado
                        // ainda nao esta pronto, por isso reenviamos o upload ate ficar pronto.
                        const uploadData = await postShopeeDebugWithRetry('upload_video', videoUploadPayload, 'upload_video', {
                            retries: 3,
                            delaysMs: [6000, 10000, 15000],
                            shouldRetry: (error: any) => isShopeeVideoStillProcessingMessage(error?.message),
                        });
                        const uploadedId = uploadData?.response?.video_upload_id || uploadData?.response?.video_id;
                        if (!uploadedId) {
                            throw new Error(uploadData?.message || uploadData?.error || 'Falha no upload de video');
                        }
                        videoUploadIdList.push(String(uploadedId));
                    } catch (error: any) {
                        if (isUnsupportedVideoUploadMessage(error?.message)) {
                            videoUploadSkipped = true;
                            setSyncStepSkipped('upload_video', 'Backend sem suporte a upload_video');
                            pushSyncDebug('upload_video:skipped', 'Backend atual sem suporte a upload_video. Vamos publicar sem video.');
                            break;
                        }
                        throw error;
                    }
                }
                if (!videoUploadSkipped) {
                    setSyncStepDone('upload_video', `${videoUploadIdList.length} video(s) enviado(s)`);
                }
            }

            setSyncStepRunning('publish_item', publishWithVariations ? 'Publicando anuncio com variacoes' : 'Publicando anuncio simples');
            const logisticInfo = await collectShopeeLogisticInfo();
            const brandInfo = await collectShopeeBrandInfo();
            const basePayload = {
                original_price: parsedPrice,
                description: cleanDescription,
                item_name: publishItemName,
                item_sku: publishItemSku,
                category_id: selectedCat.category_id,
                attribute_list: attributeList,
                logistic_info: logisticInfo,
                image: {
                    image_id_list: imageIdList
                },
                ...(videoUploadIdList.length > 0 ? { video_upload_id: videoUploadIdList } : {}),
                weight: weightValue,
                dimension: packageDimension,
                brand: brandInfo,
                ...(gtinPayloadValue ? {
                    tax_info: { gtin: gtinPayloadValue },
                    gtin_code: gtinPayloadValue,
                } : {}),
                item_status: 'NORMAL',
                condition: 'NEW',
            };

            const variationPayloadParts = publishWithVariations && selectedVariationGroup
                ? buildShopeeVariationModels(selectedVariationGroup, variationDimensions, {
                    imageIdsByProductId: variationImageIdsByProductId,
                    gtinMode: gtinMode === 'no_gtin' ? 'no_gtin' : 'child',
                })
                : null;

            const finalPayload = variationPayloadParts
                ? {
                    ...basePayload,
                    item_sku: undefined,
                    tier_variation: variationPayloadParts.tier_variation,
                    model_list: variationPayloadParts.model_list,
                }
                : basePayload;
            const existingVariationModelData = variationPayloadParts && resolvedExistingVariationItemId
                ? await getShopeeDebug('get_model_list', 'existing_variation:model_list_before_update', {
                    item_id: resolvedExistingVariationItemId,
                })
                : null;
            const existingVariationModelList = existingVariationModelData?.response?.model || existingVariationModelData?.response?.model_list || [];
            const variationModelListForPublish = variationPayloadParts && resolvedExistingVariationItemId
                ? mergeShopeeModelIdsBySku(variationPayloadParts.model_list, existingVariationModelList)
                : variationPayloadParts?.model_list || [];
            const shouldInitExistingVariation = Boolean(
                variationPayloadParts &&
                resolvedExistingVariationItemId &&
                selectedVariationGroup &&
                shouldInitTierVariationForExistingItem(existingVariationModelList, selectedVariationGroup.children)
            );
            if (variationPayloadParts && resolvedExistingVariationItemId) {
                pushSyncDebug('existing_variation:model_id_merge', {
                    item_id: resolvedExistingVariationItemId,
                    existing_model_count: Array.isArray(existingVariationModelList) ? existingVariationModelList.length : 0,
                    requested_skus: variationPayloadParts.model_list.map((model: any) => model.model_sku),
                    matched_skus: variationModelListForPublish
                        .filter((model: any) => Number(model?.model_id) > 0)
                        .map((model: any) => model.model_sku),
                    next_action: shouldInitExistingVariation ? 'init_tier_variation' : 'update_model',
                });
            }
            const data = variationPayloadParts
                ? resolvedExistingVariationItemId
                    ? shouldInitExistingVariation
                        ? await postShopeeDebugWithRetry('init_tier_variation', {
                            item_id: resolvedExistingVariationItemId,
                            tier_variation: variationPayloadParts.tier_variation,
                            model: variationPayloadParts.model_list,
                        }, 'existing_variation:init_tier_variation', {
                            retries: 2,
                            delaysMs: [5000, 12000],
                            shouldRetry: (error) => isShopeeGtinValidationRateLimitError(error?.message || error),
                        })
                        : await postShopeeDebug('update_model', {
                            item_id: resolvedExistingVariationItemId,
                            tier_variation: variationPayloadParts.tier_variation,
                            model: variationModelListForPublish,
                        }, 'add_item:existing_variation')
                    : await publishShopeeVariationItem(basePayload, finalPayload, {
                        tier_variation: variationPayloadParts.tier_variation,
                        model_list: variationModelListForPublish,
                    }, parsedStock)
                : resolvedExistingProductItemId
                    ? await postShopeeDebug('update_item', {
                        ...omitShopeeNativeConditionAttributeForUpdateItem(finalPayload),
                        item_id: resolvedExistingProductItemId,
                    }, 'update_item:existing_item')
                    : await publishShopeeItemWithStockFallback(finalPayload, parsedStock);
            setSyncStepDone('publish_item', 'Anuncio aceito pela Shopee');

            // Save to VPS
            const shopeeItemId = resolvedExistingVariationItemId || resolvedExistingProductItemId || data.response?.item_id;
            const videoUploadIdsForPostPublish = data?.omitted_video_upload_id ? [] : videoUploadIdList;
            let publishedModelList: any[] = [];
            let shouldKeepDebugOpen = false;
            let variationModelListVerificationFailed = false;
            let missingPublishedVariationSkus: string[] = [];
            if (shopeeItemId) {
                try {
                    setSyncStepRunning('update_stock', 'Conferindo estoque/preco na Shopee');
                    if (!publishWithVariations) {
                        const stockPayload = buildShopeeUpdateStockPayload({
                            itemId: shopeeItemId,
                            stock: parsedStock,
                        });
                        const stockUpdate = await postShopeeDebug('update_stock', stockPayload, 'post_publish:update_stock');
                        pushSyncDebug('post_publish:update_stock_summary', {
                            item_id: shopeeItemId,
                            stock: parsedStock,
                            response: stockUpdate?.response || null,
                        });
                    }

                    const verification = await getShopeeDebug('get_item_base_info', 'post_publish:verification', {
                        item_id_list: shopeeItemId,
                    });
                    const savedItem = verification?.response?.item_list?.[0] || null;
                    const savedVideoInfo = savedItem?.video_info;
                    const savedVideoCount = getShopeeSavedVideoCount(savedItem);
                    const expectedBrandId = Number(brandInfo?.brand_id || 0);
                    const savedBrandId = Number(savedItem?.brand?.brand_id || 0);
                    shouldKeepDebugOpen =
                        (expectedBrandId > 0 && savedBrandId !== expectedBrandId) ||
                        (expectedVideoCandidateCount > 0 && !videoAlreadyPresentOnShopee && savedVideoCount === 0) ||
                        videoUploadSkipped;
                    pushSyncDebug('post_publish:summary', {
                        item_id: shopeeItemId,
                        expected_brand: brandInfo,
                        saved_brand: savedItem?.brand || null,
                        expected_video_candidates: expectedVideoCandidateCount,
                        expected_video_upload_ids: videoUploadIdsForPostPublish,
                        video_already_present_on_shopee: videoAlreadyPresentOnShopee,
                        omitted_video_upload_id: Boolean(data?.omitted_video_upload_id),
                        saved_video_count: savedVideoCount,
                    });

                    if (publishWithVariations) {
                        const modelListData = await getShopeeDebug('get_model_list', 'post_publish:model_list', {
                            item_id: shopeeItemId,
                        });
                        publishedModelList = modelListData?.response?.model || modelListData?.response?.model_list || [];
                        missingPublishedVariationSkus = selectedVariationGroup
                            ? getMissingShopeeVariationSkus(selectedVariationGroup.children, publishedModelList)
                            : [];
                        pushSyncDebug('post_publish:model_list_summary', {
                            item_id: shopeeItemId,
                            expected_skus: selectedVariationGroup?.children.map((child) => child.sku || null) || [],
                            returned_skus: publishedModelList.map((model: any) => model?.model_sku || null),
                            missing_skus: missingPublishedVariationSkus,
                        });
                    }

                    if (expectedVideoCandidateCount > 0 && videoUploadIdsForPostPublish.length > 0 && savedVideoCount === 0) {
                        const attachData = await postShopeeDebug('update_item', {
                            item_id: shopeeItemId,
                            video_upload_id: videoUploadIdsForPostPublish,
                        }, 'post_publish:attach_video');
                        pushSyncDebug('post_publish:attach_video_summary', attachData);

                        const afterAttach = await getShopeeDebug('get_item_base_info', 'post_publish:video_recheck', {
                            item_id_list: shopeeItemId,
                        });
                        const recheckedItem = afterAttach?.response?.item_list?.[0] || null;
                        const recheckedVideoInfo = recheckedItem?.video_info;
                        const recheckedVideoCount = getShopeeSavedVideoCount(recheckedItem);
                        shouldKeepDebugOpen = recheckedVideoCount === 0;
                        pushSyncDebug('post_publish:video_recheck_summary', {
                            saved_video_count: recheckedVideoCount,
                            video_info: recheckedVideoInfo || null,
                        });
                    }
                    setSyncStepDone('update_stock', publishWithVariations ? 'Variacoes conferidas' : `${parsedStock} un. sincronizadas`);
                } catch (verifyError: any) {
                    setSyncStepError('update_stock', verifyError?.message || 'Falha na conferencia pos-publicacao');
                    pushSyncDebug('post_publish:verification_error', verifyError?.message || verifyError);
                    shouldKeepDebugOpen = true;
                    if (publishWithVariations) variationModelListVerificationFailed = true;
                }
            } else {
                setSyncStepSkipped('update_stock', 'Shopee nao retornou item_id');
            }

            if (publishWithVariations && variationModelListVerificationFailed) {
                throw new Error('A Shopee aceitou o envio, mas nao foi possivel confirmar as variacoes. Verifique o debug antes de marcar como publicado.');
            }

            if (publishWithVariations && missingPublishedVariationSkus.length > 0) {
                throw new Error(`A Shopee publicou o item ${shopeeItemId}, mas nao retornou estas variacoes: ${missingPublishedVariationSkus.join(', ')}.`);
            }

            try {
                window.localStorage.setItem(
                    'shopee:lastSyncDebug',
                    syncDebugEntriesRef.current.map((entry) => `[${entry.timestamp}] ${entry.stage}\n${entry.payload}`).join('\n\n')
                );
            } catch {
                // Best-effort debug recovery only.
            }
            setSyncStepRunning('save_link', 'Gravando vinculo Shopee no sistema');
            await persistShopeeProductLink(shopeeItemId);

            if (publishWithVariations && selectedVariationGroup) {
                const modelMatches = matchShopeeModelsBySku(selectedVariationGroup.children, publishedModelList);
                for (const child of selectedVariationGroup.children) {
                    const match = modelMatches.get(child.id);
                    await shopeeProductService.upsert({
                        product_id: child.id,
                        connection_id: connectionId,
                        shopee_item_id: shopeeItemId,
                        shopee_model_id: match?.shopee_model_id ?? null,
                        shopee_model_sku: match?.shopee_model_sku ?? child.sku ?? null,
                        shopee_model_name: match?.shopee_model_name ?? null,
                        shopee_tier_index: match?.shopee_tier_index ?? null,
                        shopee_category_id: selectedCat.category_id,
                        shopee_category_name: selectedCat.display_category_name,
                        shopee_price: Math.round(Number(child.price_retail || 0)),
                        status: 'active',
                        last_synced_at: new Date().toISOString(),
                    });
                }
            }
            setSyncStepDone('save_link', `Item ${shopeeItemId} vinculado`);

            toast.success(existingProductItemId ? 'Produto atualizado na Shopee!' : 'Produto publicado na Shopee! 🎉');
            if (videoUploadSkipped) {
                toast.info('Produto publicado sem vídeo porque o backend atual ainda não suporta upload_video.');
            }
            if (shouldKeepDebugOpen) {
                toast.warning('A Shopee publicou, mas nao confirmou marca/video. Mantive o debug aberto para copiar.');
                setSyncResult({
                    status: 'success',
                    itemId: normalizePositiveId(shopeeItemId),
                    message: 'Produto publicado, mas a Shopee nao confirmou todos os detalhes. Confira os logs.',
                    publishedProductIds: [product.id],
                });
                return;
            }
            onBulkAutoPresetReady?.({
                templateId: selectedTemplateId || undefined,
                categoryId: Number(selectedCat.category_id),
                categoryName: getCategoryPathLabel(selectedCat) || selectedCat.display_category_name,
            });
            const syncedProductIds = publishWithVariations && selectedVariationGroup
                ? Array.from(new Set([
                    product.id,
                    selectedVariationGroup.parent.id,
                    ...selectedVariationGroup.children.map((child) => child.id),
                ]))
                : [product.id];
            setSyncResult({
                status: 'success',
                itemId: normalizePositiveId(shopeeItemId),
                message: existingProductItemId ? 'Produto atualizado na Shopee.' : 'Produto publicado na Shopee.',
                publishedProductIds: syncedProductIds,
            });
            onPublished?.(syncedProductIds);
        } catch (e: any) {
            pushSyncDebug('sync:error', e?.message || e);
            const errorMessage = e?.message || 'Erro ao sincronizar produto.';
            setSyncSteps((prev) => prev.map((step) =>
                step.status === 'running' ? { ...step, status: 'error', detail: errorMessage } : step
            ));
            setSyncResult({ status: 'error', message: errorMessage });
            toast.error(errorMessage);
        } finally {
            setMediaBusy(false);
            setSyncing(false);
        }
    };

    useEffect(() => {
        if (!autoPublish) return;
        if (syncing || mediaBusy || loadingAttrs || loadingBrands || loadingCats) return;

        const variationBlocked = publishWithVariations && (!selectedVariationGroup || !variationValidation?.ok);
        const matchesBulkAutoPreset = !bulkAutoPreset?.categoryId ||
            Number(selectedCat?.category_id) === Number(bulkAutoPreset.categoryId);
        const canPublish =
            !titleSafety.hasBlocks &&
            !variationBlocked &&
            matchesBulkAutoPreset &&
            Boolean(selectedCat?.category_id) &&
            attributesReady &&
            anatelState.errors.length === 0 &&
            missingRequiredAttributes.length === 0 &&
            availableImages.length > 0;

        if (!canPublish) return;

        if (step === 2 && !autoPublishAdvancedRef.current) {
            autoPublishAdvancedRef.current = true;
            setStep(3);
            return;
        }

        if (step === 3 && !autoPublishStartedRef.current) {
            autoPublishStartedRef.current = true;
            handleSync();
        }
    }, [
        autoPublish,
        bulkAutoPreset,
        syncing,
        mediaBusy,
        loadingAttrs,
        loadingBrands,
        loadingCats,
        publishWithVariations,
        selectedVariationGroup,
        variationValidation,
        titleSafety.hasBlocks,
        selectedCat,
        attributesReady,
        anatelState.errors.length,
        missingRequiredAttributes.length,
        availableImages.length,
        step,
    ]);

    return (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] overflow-y-auto">
                {/* Modal header */}
                <div className="flex items-center justify-between p-6 border-b border-slate-100">
                    <div>
                        <h2 className="text-lg font-bold text-slate-800">Sincronizar com Shopee</h2>
                        <p className="text-xs text-slate-500 truncate max-w-sm">{product.name}</p>
                    </div>
                    <button onClick={onClose} className="p-2 hover:bg-slate-100 rounded-lg"><X className="w-5 h-5" /></button>
                </div>

                {/* Steps indicator */}
                <div className="flex items-center gap-2 px-6 py-4 border-b border-slate-50">
                    {[['1', 'Categoria'], ['2', 'Dados'], ['3', 'Confirmar']].map(([n, label], i) => (
                        <React.Fragment key={n}>
                            <div className={`flex items-center gap-1.5 text-xs font-semibold ${step >= parseInt(n) ? 'text-orange-500' : 'text-slate-400'}`}>
                                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${step >= parseInt(n) ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-400'}`}>{n}</span>
                                <span className="hidden sm:inline">{label}</span>
                            </div>
                            {i < 2 && <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />}
                        </React.Fragment>
                    ))}
                </div>

                <div className="px-6 py-4 border-b border-slate-100 bg-orange-50/40 space-y-3">
                    {(availableVariationGroups.length > 0 || suggestedVariationGroup) && (
                        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                <div>
                                    <p className="text-sm font-bold text-slate-800">Variações Shopee</p>
                                    <p className="text-xs text-slate-500">Use quando vários produtos locais devem virar um único anúncio com opções.</p>
                                </div>
                                <label className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700">
                                    <input
                                        type="checkbox"
                                        checked={publishWithVariations}
                                        onChange={(event) => setPublishWithVariations(event.target.checked)}
                                        className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                                    />
                                    Publicar como anuncio com variacoes
                                </label>
                            </div>
                            {suggestedVariationGroup && !rawSelectedVariationGroup && (
                                <div className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-3 text-sm text-orange-900">
                                    <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                        <div>
                                            <p className="font-bold">Grupo sugerido: {suggestedVariationGroup.parent.name}</p>
                                            <p className="text-xs">{suggestedVariationGroup.children.length} variacoes encontradas pelo nome base.</p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={persistSuggestedVariationGroup}
                                            disabled={persistingVariationGroup}
                                            className="inline-flex items-center justify-center rounded-lg bg-[#ee4d2d] px-3 py-2 text-xs font-bold text-white hover:bg-[#d73f21] disabled:opacity-50"
                                        >
                                            {persistingVariationGroup ? 'Criando...' : 'Criar grupo de variacoes'}
                                        </button>
                                    </div>
                                </div>
                            )}
                            {publishWithVariations && (
                                <div className="grid gap-3 md:grid-cols-[1fr_auto]">
                                    <select
                                        value={selectedVariationGroupId}
                                        onChange={(event) => setSelectedVariationGroupId(event.target.value)}
                                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm"
                                    >
                                        <option value="">Selecione um grupo de variacoes...</option>
                                        {availableVariationGroups.map((group) => (
                                            <option key={group.id} value={group.id}>
                                                {group.parent.name} ({group.children.length} variacoes)
                                            </option>
                                        ))}
                                    </select>
                                    <span className={`rounded-lg px-3 py-2 text-xs font-bold ${!selectedVariationGroup ? 'bg-slate-50 text-slate-600' : variationValidation?.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                                        {!selectedVariationGroup ? 'Selecione grupo' : variationValidation?.ok ? 'Pronto para variacoes' : 'Revisao necessaria'}
                                    </span>
                                </div>
                            )}
                            {publishWithVariations && existingVariationItemId && (
                                <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700">
                                    Adicionar variacao ao anuncio existente #{existingVariationItemId}
                                </div>
                            )}
                            {publishWithVariations && variationValidation && (variationValidation.blockers.length > 0 || variationValidation.warnings.length > 0) && (
                                <div className="space-y-1 text-xs">
                                    {variationValidation.blockers.map((issue, index) => (
                                        <p key={`blocker-${index}`} className="text-red-700">{issue.message}</p>
                                    ))}
                                    {variationValidation.warnings.map((issue, index) => (
                                        <p key={`warning-${index}`} className="text-amber-700">{issue.message}</p>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-3 md:items-end">
                        <label>
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Template da Shopee</span>
                            <select
                                value={selectedTemplateId}
                                onChange={(event) => {
                                    const nextId = event.target.value;
                                    setSelectedTemplateId(nextId);
                                    const template = shopeeTemplates.find((entry) => entry.id === nextId);
                                    if (template) applyTemplate(template, { force: true });
                                }}
                                className="w-full rounded-lg border border-orange-100 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-orange-200 outline-none"
                            >
                                <option value="">Sem template</option>
                                {shopeeTemplates.map((template) => (
                                    <option key={template.id} value={template.id}>
                                        {template.name}{template.id === suggestedTemplateId ? ' (sugerido)' : ''}
                                    </option>
                                ))}
                            </select>
                        </label>
                        <div className="flex gap-2">
                            <Link
                                to="/admin/settings/shopee/templates"
                                target="_blank"
                                className="inline-flex items-center justify-center rounded-lg border border-orange-200 bg-white px-3 py-2 text-sm font-semibold text-orange-700 hover:bg-orange-50"
                            >
                                Editar templates
                            </Link>
                            <button
                                type="button"
                                disabled={!selectedShopeeTemplate}
                                onClick={() => selectedShopeeTemplate && applyTemplate(selectedShopeeTemplate, { force: true })}
                                className="inline-flex items-center justify-center rounded-lg bg-orange-500 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                            >
                                Aplicar template
                            </button>
                        </div>
                    </div>

                    <label className="block">
                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Nome final na Shopee</span>
                        <input
                            value={itemName}
                            maxLength={120}
                            onChange={(event) => {
                                titleDirtyRef.current = true;
                                setItemName(event.target.value);
                            }}
                            className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2 ${
                                titleSafety.hasBlocks
                                    ? 'border-red-300 focus:ring-red-100'
                                    : titleSafety.hasWarnings
                                        ? 'border-amber-300 focus:ring-amber-100'
                                        : 'border-orange-100 focus:ring-orange-200'
                            }`}
                        />
                    </label>

                    {titleSafety.matches.length > 0 && (
                        <div className={`rounded-lg border px-3 py-2 text-sm ${titleSafety.hasBlocks ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
                            <div className="flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
                                <span>
                                    {titleSafety.hasBlocks ? 'Corrija os termos bloqueados antes de publicar.' : 'O titulo tem termos sensiveis. Revise antes de publicar.'}
                                </span>
                                {titleSafety.suggestedTitle && titleSafety.suggestedTitle !== itemName && (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            titleDirtyRef.current = true;
                                            setItemName(titleSafety.suggestedTitle.slice(0, 120));
                                        }}
                                        className="rounded-md bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                    >
                                        Aplicar titulo sugerido
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>

                <div className="p-6 space-y-4">
                    {/* Step 1: Category Tree */}
                    {step === 1 && (
                        <div className="space-y-3">
                            <p className="text-sm text-slate-600">Navegue pelas categorias ou busque pelo nome.</p>

                            {/* Search */}
                            <div className="relative">
                                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                                <input
                                    value={catSearch}
                                    onChange={e => setCatSearch(e.target.value)}
                                    placeholder="Buscar categoria..."
                                    className="w-full pl-9 pr-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-orange-500"
                                />
                            </div>

                            {/* Breadcrumb */}
                            {!catSearch && catBreadcrumb.length > 0 && (
                                <div className="flex items-center gap-1 flex-wrap text-xs text-slate-500">
                                    <button
                                        onClick={() => setCatBreadcrumb([])}
                                        className="hover:text-orange-500 font-medium"
                                    >Todas</button>
                                    {catBreadcrumb.map((bc, i) => (
                                        <React.Fragment key={bc.category_id}>
                                            <ChevronRight className="w-3 h-3 shrink-0" />
                                            <button
                                                onClick={() => setCatBreadcrumb(prev => prev.slice(0, i + 1))}
                                                className="hover:text-orange-500 font-medium"
                                            >{bc.display_category_name}</button>
                                        </React.Fragment>
                                    ))}
                                </div>
                            )}

                            {!catSearch.trim() && suggestedCategories.length > 0 && (
                                <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3 space-y-2">
                                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                                        <Tag className="w-4 h-4 text-blue-500" />
                                        <span>Sugestões automáticas</span>
                                    </div>
                                    <p className="text-xs text-slate-500">
                                        Baseadas no nome deste produto e no histórico dos itens já sincronizados.
                                    </p>
                                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                                        {suggestedCategories.map(cat => (
                                            <button
                                                key={`suggested-${cat.category_id}`}
                                                onClick={() => selectCategory(cat)}
                                                className="w-full min-w-0 text-left px-3 py-2.5 rounded-xl border border-blue-200 bg-white hover:bg-blue-50 transition-colors"
                                            >
                                                <span className="block text-sm font-medium text-slate-800">{cat.display_category_name}</span>
                                                <span className="block text-[11px] text-slate-500 line-clamp-2">{cat.__pathLabel || getCategoryPathLabel(cat)}</span>
                                                {cat.reason && (
                                                    <span className="block text-[11px] text-blue-600 mt-1 line-clamp-2">{cat.reason}</span>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Category list */}
                            <div className="rounded-2xl border border-slate-200 bg-white p-2">
                                <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                                    {catSearch.trim() ? 'Resultados da busca' : 'Categorias deste nível'}
                                </div>
                                <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
                                {loadingCats ? (
                                    <div className="flex items-center justify-center py-8">
                                        <Loader2 className="w-5 h-5 animate-spin text-orange-500" />
                                    </div>
                                ) : displayedCats.length === 0 ? (
                                    <p className="text-center text-xs text-slate-400 py-6">Nenhuma categoria encontrada</p>
                                ) : displayedCats.map(cat => {
                                    const hasChildren = !isLeafCategory(cat);
                                    const categoryPath = cat.__pathLabel || getCategoryPathLabel(cat);
                                    return (
                                        <button
                                            key={cat.category_id}
                                            onClick={() => handleCatClick(cat)}
                                            className="w-full text-left px-4 py-2.5 rounded-xl hover:bg-orange-50 border border-transparent hover:border-orange-200 transition-all text-sm flex items-center justify-between group"
                                        >
                                            <span className="min-w-0 pr-3">
                                                <span className="block font-medium text-slate-800">{cat.display_category_name}</span>
                                                {categoryPath && (
                                                    <span className="block text-[11px] text-slate-400 truncate">{categoryPath}</span>
                                                )}
                                            </span>
                                            {hasChildren
                                                ? <span className="text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full shrink-0">abrir</span>
                                                : <span className="text-[10px] text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">selecionar</span>
                                            }
                                        </button>
                                    );
                                })}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Step 2: Attributes */}
                    {step === 2 && (
                        <div className="space-y-4">
                            <div className="rounded-2xl border border-orange-100 bg-orange-50/70 px-4 py-3">
                                <div className="flex items-center gap-2 text-sm">
                                    <Tag className="w-4 h-4 text-orange-500" />
                                    <span className="font-medium text-slate-700">Categoria selecionada</span>
                                </div>
                                <div className="mt-1 text-sm font-semibold text-orange-600">
                                    {selectedCat?.__pathLabel || getCategoryPathLabel(selectedCat)}
                                </div>
                            </div>
                            <div className="rounded-2xl border border-orange-100 bg-gradient-to-br from-orange-50 via-white to-amber-50 p-4">
                                <div className="space-y-4">
                                    <div className="flex flex-col sm:flex-row gap-4">
                                        {primaryImage ? (
                                            <img src={primaryImage} alt={product.name} className="w-24 h-24 rounded-2xl object-contain bg-white border border-orange-100 shrink-0" />
                                        ) : (
                                            <div className="w-24 h-24 rounded-2xl bg-white border border-orange-100 flex items-center justify-center shrink-0">
                                                <Package className="w-8 h-8 text-slate-300" />
                                            </div>
                                        )}

                                        <div className="min-w-0 flex-1 space-y-3">
                                            <div className="flex flex-wrap gap-2">
                                                <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-600">
                                                    SKU: {product.sku || 'Sem SKU'}
                                                </span>
                                                <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-700">
                                                    Estoque Bling/VPS: {parsedStock}
                                                </span>
                                                <span className="px-2.5 py-1 rounded-full bg-blue-50 border border-blue-200 text-[11px] font-semibold text-blue-700">
                                                    Imagens: {availableImages.length}/9
                                                </span>
                                                <span className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-700">
                                                    Atributos: {requiredAttributes.length} obrig. / {optionalAttributes.length} op.
                                                </span>
                                            </div>

                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                                                <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
                                                    <div className="text-slate-400 uppercase tracking-wide">Marca</div>
                                                    <div className="font-semibold text-slate-700 mt-0.5">{product.brand || 'NoBrand'}</div>
                                                </div>
                                                <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
                                                    <div className="text-slate-400 uppercase tracking-wide">Peso</div>
                                                    <div className="font-semibold text-slate-700 mt-0.5">{defaultWeightKg.toFixed(2)} kg</div>
                                                </div>
                                                <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
                                                    <div className="text-slate-400 uppercase tracking-wide">NCM</div>
                                                    <div className="font-semibold text-slate-700 mt-0.5">{product.ncm || 'Nao informado'}</div>
                                                </div>
                                                <div className="rounded-xl bg-white border border-slate-200 px-3 py-2">
                                                    <div className="text-slate-400 uppercase tracking-wide">GTIN / EAN</div>
                                                    <div className="font-semibold text-slate-700 mt-0.5 truncate">{gtinValue || 'Nao informado'}</div>
                                                </div>
                                            </div>

                                            {(packageLength > 0 || packageWidth > 0 || packageHeight > 0) && (
                                                <div className="text-[11px] text-slate-500">
                                                    Embalagem base do cadastro: {packageLength || 0} x {packageWidth || 0} x {packageHeight || 0} cm
                                                </div>
                                            )}

                                            <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                                                <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-2">
                                                    <div>
                                                        <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">SKU principal</label>
                                                        <input
                                                            value={product.sku || ''}
                                                            readOnly
                                                            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-mono text-slate-600"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Marca Shopee</label>
                                                        <select
                                                            value={selectedBrandId}
                                                            onChange={(e) => setSelectedBrandId(e.target.value)}
                                                            disabled={loadingBrands}
                                                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-400 focus:ring-2 focus:ring-orange-200 outline-none"
                                                        >
                                                            <option value="">
                                                                {loadingBrands ? 'Buscando marcas...' : `Marca livre (${inferShopeeBrandName(product) || 'NoBrand'})`}
                                                            </option>
                                                            {brandOptions.map((brand) => (
                                                                <option key={`${brand.brand_id}-${brand.original_brand_name}`} value={String(brand.brand_id)}>
                                                                    {brand.label}
                                                                </option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                {!loadingBrands && inferShopeeBrandName(product) && !selectedBrandId && (
                                                    <p className="text-[11px] text-amber-600">A lista oficial de marcas da Shopee nao retornou "{inferShopeeBrandName(product)}". Vamos enviar como marca livre e manter os atributos especificos preenchidos.</p>
                                                )}
                                            </div>

                                            {activeFieldTemplate && (
                                                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
                                                    Template aplicado: <strong>{activeFieldTemplate.label}</strong>. Revise apenas modelo, cor, GTIN, preco, estoque e midias antes de publicar.
                                                </div>
                                            )}

                                            <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2">
                                                <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-2">
                                                    <div>
                                                        <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Tipo de GTIN</label>
                                                        <select
                                                            value={gtinMode}
                                                            onChange={(e) => setGtinMode(e.target.value as 'code' | 'no_gtin')}
                                                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:ring-2 focus:ring-orange-200 outline-none"
                                                        >
                                                            <option value="code">Informar GTIN/EAN</option>
                                                            <option value="no_gtin">Produto sem GTIN</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">GTIN / EAN</label>
                                                        <input
                                                            value={gtinInput}
                                                            onChange={(e) => setGtinInput(e.target.value)}
                                                            disabled={gtinMode === 'no_gtin'}
                                                            placeholder={gtinMode === 'no_gtin' ? 'Sera enviado como SEM GTIN' : 'ex: 7891234560123'}
                                                            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm disabled:bg-slate-100 disabled:text-slate-400 focus:ring-2 focus:ring-orange-200 outline-none"
                                                        />
                                                    </div>
                                                </div>
                                                {gtinMode === 'no_gtin' && (
                                                    <p className="text-[11px] text-amber-600">A Shopee recebera este item como sem GTIN.</p>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {optionalAttributes.length > 0 && (
                                        <div className="space-y-3 pt-3 border-t border-slate-100">
                                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Opcionais</p>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                {optionalAttributes.map((attr) => (
                                                    <div key={`optional-${attr.attribute_id}`} className="space-y-1.5">
                                                        <label className="block text-xs font-semibold text-slate-700">{attr.label}</label>
                                                        {renderAttributeField(attr)}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Fotos e video</p>
                                    <span className="text-[11px] text-slate-500">
                                        Fotos: {availableImages.length}/9 • Video: {availableVideos.length}/1
                                    </span>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                    <button
                                        type="button"
                                        onClick={() => imageInputRef.current?.click()}
                                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                                    >
                                        <ImageIcon className="w-3.5 h-3.5" /> Adicionar fotos
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => videoInputRef.current?.click()}
                                        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                                    >
                                        <Video className="w-3.5 h-3.5" /> Adicionar video
                                    </button>
                                </div>

                                <input
                                    ref={imageInputRef}
                                    type="file"
                                    accept="image/*"
                                    multiple
                                    className="hidden"
                                    onChange={e => {
                                        addImageFiles(e.target.files);
                                        e.currentTarget.value = '';
                                    }}
                                />
                                <input
                                    ref={videoInputRef}
                                    type="file"
                                    accept="video/*"
                                    className="hidden"
                                    onChange={e => {
                                        addVideoFiles(e.target.files);
                                        e.currentTarget.value = '';
                                    }}
                                />

                                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                                    {availableImages.map((img, idx) => {
                                        const src = img.image_url || img.data_url || '';
                                        return (
                                            <div key={`${img.image_id || 'new'}-${idx}`} className="relative border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                                                {src ? (
                                                    <img src={src} alt={`Imagem ${idx + 1}`} className="w-full aspect-square object-contain" />
                                                ) : (
                                                    <div className="w-full aspect-square flex items-center justify-center text-xs text-slate-400">Imagem {idx + 1}</div>
                                                )}
                                                <button
                                                    type="button"
                                                    onClick={() => setMediaImages(prev => prev.filter((_, i) => i !== idx))}
                                                    className="absolute top-1 right-1 bg-white/90 text-red-500 rounded-full p-1 border border-red-100 hover:bg-red-50"
                                                    title="Remover foto"
                                                >
                                                    <Trash2 className="w-3 h-3" />
                                                </button>
                                            </div>
                                        );
                                    })}
                                </div>

                                {availableVideos.length > 0 && (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                        {availableVideos.map((vid, idx) => {
                                            const src = vid.data_url || vid.video_url || undefined;
                                            return (
                                                <div key={`${vid.video_id || 'new'}-${idx}`} className="relative border border-slate-200 rounded-lg p-2 bg-slate-50">
                                                    <div className="flex items-center justify-between gap-2 mb-2">
                                                        <span className="text-xs font-medium text-slate-600 truncate">
                                                            {vid.video_id ? `Video ID: ${vid.video_id}` : (vid.file_name || `Video ${idx + 1}`)}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setMediaVideos(prev => prev.filter((_, i) => i !== idx))}
                                                            className="bg-white/90 text-red-500 rounded-full p-1 border border-red-100 hover:bg-red-50"
                                                            title="Remover video"
                                                        >
                                                            <Trash2 className="w-3 h-3" />
                                                        </button>
                                                    </div>
                                                    {src ? (
                                                        src.startsWith('data:video/') ? (
                                                            <video src={src} controls className="w-full aspect-video rounded" />
                                                        ) : (
                                                            <div className="w-full aspect-video rounded border border-dashed border-slate-200 flex flex-col items-center justify-center text-xs text-slate-400 bg-white px-4 text-center">
                                                                <span className="font-medium text-slate-500">Vídeo do sistema pronto para envio</span>
                                                                <span className="mt-1 break-all">{vid.file_name || 'Arquivo remoto'}</span>
                                                            </div>
                                                        )
                                                    ) : vid.thumbnail_url ? (
                                                        <img src={vid.thumbnail_url} alt="Thumbnail do video" className="w-full aspect-video object-contain rounded bg-white" />
                                                    ) : null}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                            {loadingAttrs ? (
                                <div className="rounded-2xl border border-slate-200 bg-white flex items-center justify-center py-8">
                                    <Loader2 className="w-6 h-6 animate-spin text-orange-500" />
                                </div>
                            ) : (
                                <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 max-h-72 overflow-y-auto">
                                    {anatelState.parentAttributeId && (
                                        <p className="text-xs text-amber-700">Informe se o produto possui Bluetooth, Wi-Fi ou RF. Se selecionar Sim, preencha o número da licença Anatel informado pelo fabricante.</p>
                                    )}
                                    {requiredAttributes.map((attr) => (
                                        <div key={attr.attribute_id}>
                                            <label className="block text-xs font-semibold text-slate-700 mb-1">
                                                {attr.label}
                                                <span className="text-red-400 ml-1">*</span>
                                            </label>
                                            {renderAttributeField(attr)}
                                        </div>
                                    ))}
                                    {requiredAttributes.length === 0 && (
                                        <p className="text-sm text-slate-500 text-center py-4">Nenhum atributo obrigatório para esta categoria.</p>
                                    )}
                                </div>
                            )}
                            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Preco de venda na Shopee (R$)</label>
                                    <input type="number" step="0.01" value={shopeePrice}
                                        onChange={e => setShopeePrice(parseFloat(e.target.value || '0'))}
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm" />
                                </div>
                                <div>
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">Estoque inicial</label>
                                    <input
                                        type="number"
                                        value={shopeeStock}
                                        readOnly
                                        title="Estoque vindo do Bling"
                                        className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 text-sm text-slate-600 cursor-not-allowed"
                                    />
                                    <p className="mt-1 text-[11px] text-slate-500">Vem do Bling e nao deve ser editado aqui.</p>
                                </div>
                                </div>
                                {shopeePrice > 0 && (() => {
                                    const val = Number(shopeePrice) || 0;
                                    const comissao = val * 0.20;
                                    let taxaFixa = 0;
                                    if (val < 80) taxaFixa = 4;
                                    else if (val < 100) taxaFixa = 16;
                                    else if (val < 200) taxaFixa = 20;
                                    else if (val < 500) taxaFixa = 26;
                                    else taxaFixa = 28;

                                    const impostoDec = (parseFloat(shopeeCalcTaxes.replace(',', '.')) || 0) / 100;
                                    const impostoReal = val * impostoDec;
                                    const extraDespesas = parseFloat(shopeeCalcExtras.replace(',', '.')) || 0;
                                    const custoProduto = (product.price_cost || 0) / 100;
                                    const liquidoShopee = val - comissao - taxaFixa;
                                    const lucroReal = liquidoShopee - custoProduto - impostoReal - extraDespesas;
                                    const margemDec = (parseFloat(shopeeCalcMargin.replace(',', '.')) || 0) / 100;
                                    const denominator = 1 - 0.20 - impostoDec - margemDec;

                                    let precoSugerido = 0;
                                    if (denominator > 0) {
                                        const brackets = [
                                            { max: 79.99, taxa: 4 },
                                            { max: 99.99, taxa: 16 },
                                            { max: 199.99, taxa: 20 },
                                            { max: 499.99, taxa: 26 },
                                            { max: Infinity, taxa: 28 },
                                        ];
                                        for (const bracket of brackets) {
                                            const calculated = (custoProduto + extraDespesas + bracket.taxa) / denominator;
                                            if (calculated <= bracket.max) {
                                                precoSugerido = calculated;
                                                break;
                                            }
                                        }
                                        if (!precoSugerido) precoSugerido = (custoProduto + extraDespesas + 28) / denominator;
                                    }

                                    return (
                                        <div className="rounded-xl border border-orange-100 bg-orange-50/60 p-3 space-y-3">
                                            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                                <div className="flex items-center gap-2">
                                                    <div className="w-8 h-8 rounded-full bg-orange-100 flex items-center justify-center text-orange-600">
                                                        <Calculator className="w-4 h-4" />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-semibold text-orange-800">Simulador de Ganhos Shopee</p>
                                                        <p className="text-[10px] text-orange-600/80">Comissao de 20% + taxa fixa CNPJ</p>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <div className="flex items-center gap-1.5">
                                                        <label className="text-[10px] font-medium text-slate-500">Imposto (%)</label>
                                                        <input type="text" inputMode="decimal" value={shopeeCalcTaxes}
                                                            onChange={e => setShopeeCalcTaxes(e.target.value.replace(/[^0-9.,]/g, ''))}
                                                            className="w-14 px-1.5 py-1 border border-slate-200 rounded text-xs focus:ring-1 focus:ring-orange-500 text-center" />
                                                    </div>
                                                    <div className="flex items-center gap-1.5">
                                                        <label className="text-[10px] font-medium text-slate-500">Extras (R$)</label>
                                                        <input type="text" inputMode="decimal" value={shopeeCalcExtras}
                                                            onChange={e => setShopeeCalcExtras(e.target.value.replace(/[^0-9.,]/g, ''))}
                                                            className="w-16 px-1.5 py-1 border border-slate-200 rounded text-xs focus:ring-1 focus:ring-orange-500 text-center" />
                                                    </div>
                                                    <div className="flex items-center gap-1.5 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
                                                        <label className="text-[10px] font-bold text-indigo-700">Meta Lucro (%)</label>
                                                        <input type="text" inputMode="decimal" value={shopeeCalcMargin}
                                                            onChange={e => setShopeeCalcMargin(e.target.value.replace(/[^0-9.,]/g, ''))}
                                                            className="w-12 px-1 py-0.5 border border-indigo-200 rounded text-xs font-bold text-indigo-700 focus:ring-1 focus:ring-indigo-500 bg-white text-center" />
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="rounded-lg border border-orange-100/70 bg-white/70 p-2">
                                                <div className="flex flex-wrap items-center justify-between gap-4 text-xs font-medium text-slate-600">
                                                    <div className="flex flex-col items-end">
                                                        <span className="text-red-500">- R$ {comissao.toFixed(2)} <span className="text-[9px] text-slate-400 font-normal">(20%)</span></span>
                                                        <span className="text-red-500">- R$ {taxaFixa.toFixed(2)} <span className="text-[9px] text-slate-400 font-normal">(Fixo)</span></span>
                                                    </div>
                                                    <div className="flex flex-col">
                                                        <span className="text-[10px] text-slate-400 uppercase">Recebivel Shopee</span>
                                                        <span className={`text-sm font-bold ${liquidoShopee > 0 ? 'text-emerald-600' : 'text-slate-600'}`}>R$ {liquidoShopee.toFixed(2)}</span>
                                                    </div>
                                                    <div className="flex flex-col gap-0.5 text-[10px] text-slate-500">
                                                        <span>Custo: <strong className="text-slate-700">R$ {custoProduto.toFixed(2)}</strong></span>
                                                        {impostoReal > 0 && <span>Imposto: <strong className="text-red-500">-R$ {impostoReal.toFixed(2)}</strong></span>}
                                                        {extraDespesas > 0 && <span>Extras: <strong className="text-red-500">-R$ {extraDespesas.toFixed(2)}</strong></span>}
                                                    </div>
                                                    <div className="flex flex-col bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-100">
                                                        <span className="text-[10px] text-blue-600/80 uppercase mb-0.5 font-bold">Sobra estimada</span>
                                                        <span className={`text-base font-black ${lucroReal > 0 ? 'text-blue-700' : 'text-red-600'}`}>R$ {lucroReal.toFixed(2)}</span>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="flex flex-col gap-2 rounded-lg border border-indigo-200 bg-indigo-50/80 p-2.5 md:flex-row md:items-center md:justify-between">
                                                <div className="flex items-center gap-2">
                                                    <Tag className="w-4 h-4 text-indigo-500" />
                                                    <div>
                                                        <p className="text-[11px] font-bold text-indigo-800">Preco sugerido de venda</p>
                                                        <p className="text-[9px] text-indigo-600/80 leading-tight">Calculado para meta de {shopeeCalcMargin}% liquidos depois das taxas informadas.</p>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-3">
                                                    <span className="text-lg font-black text-indigo-700">
                                                        {precoSugerido > 0 ? `R$ ${precoSugerido.toFixed(2)}` : 'INVALIDO'}
                                                    </span>
                                                    <button type="button" onClick={() => setShopeePrice(precoSugerido)}
                                                        disabled={precoSugerido <= 0}
                                                        title="Aplicar preco sugerido"
                                                        className="px-2 py-1 text-[10px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-md transition disabled:opacity-50">
                                                        Aplicar sugestao
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                            <div className="rounded-2xl border border-slate-200 bg-white p-4">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">Descricao do anuncio</label>
                                <textarea
                                    value={itemDescription}
                                    onChange={e => {
                                        descriptionDirtyRef.current = true;
                                        setItemDescription(e.target.value);
                                    }}
                                    onBlur={() => setItemDescription(current => normalizeShopeeDescription(current))}
                                    rows={7}
                                    className="w-full px-3 py-2 border border-slate-200 rounded-2xl text-sm focus:ring-2 focus:ring-orange-500"
                                    placeholder="Descricao que sera enviada para a Shopee"
                                />
                                <p className="mt-1 text-[10px] text-slate-500">Titulos, paragrafos e listas do cadastro sao convertidos automaticamente em texto compativel com a Shopee.</p>
                            </div>
                            {missingRequiredAttributes.length > 0 && (
                                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                                    Faltam atributos obrigatorios: <strong>{missingRequiredAttributes.map((attr) => attr.label).join(', ')}</strong>
                                </div>
                            )}
                            {availableImages.length === 0 && (
                                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                                    Este produto ainda nao tem imagem valida para enviar a Shopee.
                                </div>
                            )}
                            <button onClick={handleAdvance}
                                className="w-full py-2.5 bg-orange-500 text-white rounded-xl font-semibold hover:bg-orange-600 transition-colors text-sm">
                                Avançar → Confirmar
                            </button>
                        </div>
                    )}

                    {/* Step 3: Confirm */}
                    {step === 3 && (
                        <div className="space-y-4">
                            <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-sm">
                                <div className="flex justify-between"><span className="text-slate-500">Produto</span><span className="font-medium text-slate-800 text-right max-w-[60%]">{product.name}</span></div>
                                <div className="flex justify-between gap-3"><span className="text-slate-500">Categoria</span><span className="font-medium text-orange-600 text-right max-w-[60%]">{selectedCat?.__pathLabel || getCategoryPathLabel(selectedCat)}</span></div>
                                <div className="flex justify-between"><span className="text-slate-500">Preço</span><span className="font-semibold text-slate-800">R$ {shopeePrice.toFixed(2)}</span></div>
                                <div className="flex justify-between"><span className="text-slate-500">Estoque</span><span className="font-medium">{shopeeStock} un.</span></div>
                                <div className="flex justify-between"><span className="text-slate-500">Atributos preenchidos</span><span className="font-medium">{Object.keys(attrValues).length}</span></div>
                                <div className="flex justify-between"><span className="text-slate-500">Fotos / Video</span><span className="font-medium">{availableImages.length} / {availableVideos.length}</span></div>
                            </div>
                            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <p className="text-sm font-bold text-slate-800">Progresso do envio</p>
                                        <p className="text-xs text-slate-500">Cada etapa muda para OK assim que a Shopee responde.</p>
                                    </div>
                                    {(syncing || mediaBusy) && (
                                        <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-3 py-1 text-xs font-bold text-orange-700">
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                            Enviando
                                        </span>
                                    )}
                                </div>
                                <div className="grid gap-2 md:grid-cols-2">
                                    {syncSteps.map((syncStep) => (
                                        <div
                                            key={syncStep.key}
                                            className={`rounded-lg border px-3 py-2 ${
                                                syncStep.status === 'done'
                                                    ? 'border-emerald-200 bg-emerald-50'
                                                    : syncStep.status === 'running'
                                                        ? 'border-orange-200 bg-orange-50'
                                                        : syncStep.status === 'error'
                                                            ? 'border-red-200 bg-red-50'
                                                            : syncStep.status === 'skipped'
                                                                ? 'border-slate-200 bg-slate-50'
                                                                : 'border-slate-200 bg-white'
                                            }`}
                                        >
                                            <div className="flex items-center gap-2">
                                                {syncStep.status === 'running' ? (
                                                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-orange-600" />
                                                ) : syncStep.status === 'done' ? (
                                                    <Check className="h-4 w-4 shrink-0 text-emerald-600" />
                                                ) : syncStep.status === 'error' ? (
                                                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                                                ) : syncStep.status === 'skipped' ? (
                                                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                                                ) : (
                                                    <span className="h-4 w-4 shrink-0 rounded-full border border-slate-300" />
                                                )}
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex items-center justify-between gap-2">
                                                        <span className="truncate text-xs font-bold text-slate-800">{syncStep.label}</span>
                                                        <span className="shrink-0 text-[11px] font-bold uppercase text-slate-500">
                                                            {syncStep.status === 'done'
                                                                ? 'OK'
                                                                : syncStep.status === 'running'
                                                                    ? '...'
                                                                    : syncStep.status === 'error'
                                                                        ? 'Erro'
                                                                        : syncStep.status === 'skipped'
                                                                            ? 'Pulado'
                                                                            : 'Aguardando'}
                                                        </span>
                                                    </div>
                                                    {syncStep.detail && (
                                                        <p className="mt-0.5 truncate text-[11px] text-slate-500">{syncStep.detail}</p>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                            {syncResult?.status === 'success' && (
                                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-3">
                                    <div className="flex items-start gap-3">
                                        <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
                                        <div>
                                            <p className="text-sm font-bold text-emerald-900">{syncResult.message || 'Produto enviado com sucesso.'}</p>
                                            {syncResult.itemId && <p className="text-xs text-emerald-700">Item Shopee #{syncResult.itemId}</p>}
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => onSuccess(syncResult.publishedProductIds || [product.id])}
                                            className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700"
                                        >
                                            Enviar outro produto
                                        </button>
                                        {sellerProductUrl && (
                                            <a
                                                href={sellerProductUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50"
                                            >
                                                <ExternalLink className="h-4 w-4" />
                                                Ver no Seller
                                            </a>
                                        )}
                                        {publicProductUrl && (
                                            <a
                                                href={publicProductUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50"
                                            >
                                                <ExternalLink className="h-4 w-4" />
                                                Ver anuncio
                                            </a>
                                        )}
                                    </div>
                                </div>
                            )}
                            {syncResult?.status === 'error' && (
                                <div className="rounded-xl border border-red-200 bg-red-50 p-4 space-y-3">
                                    <div className="flex items-start gap-3">
                                        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                                        <div>
                                            <p className="text-sm font-bold text-red-900">Falha no envio</p>
                                            <p className="text-xs text-red-700">{syncResult.message || 'Erro ao sincronizar produto.'}</p>
                                        </div>
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const text = debugText || syncResult.message || 'Sem logs disponiveis.';
                                                navigator.clipboard.writeText(text);
                                                toast.success('Logs copiados.');
                                            }}
                                            className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-3 py-2 text-sm font-bold text-red-700 hover:bg-red-50"
                                        >
                                            Copiar logs do erro
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (autoPublish && onError) onError(syncResult.message || 'Erro ao sincronizar produto.');
                                                else onClose();
                                            }}
                                            className="inline-flex items-center justify-center rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-700"
                                        >
                                            Fechar
                                        </button>
                                    </div>
                                </div>
                            )}
                            <details open={syncDebugEntries.length > 0} className="rounded-xl border border-slate-200 bg-white">
                                <summary className="cursor-pointer list-none px-4 py-3 flex items-center justify-between gap-3 text-sm font-semibold text-slate-700">
                                    <span>Debug da publicação</span>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={(event) => {
                                                event.preventDefault();
                                                if (!debugText) return;
                                                navigator.clipboard.writeText(debugText);
                                                toast.success('Debug copiado.');
                                            }}
                                            className="px-2 py-1 rounded-md border border-slate-200 text-[11px] text-slate-500 hover:bg-slate-50"
                                        >
                                            Copiar
                                        </button>
                                        <span className="text-xs text-slate-400">{syncDebugEntries.length} eventos</span>
                                    </div>
                                </summary>
                                <div className="border-t border-slate-100 px-4 py-3 space-y-3 max-h-[50vh] overflow-y-auto">
                                    {syncDebugEntries.length === 0 ? (
                                        <p className="text-xs text-slate-400">Ao clicar em publicar, vamos registrar aqui cada request e response da API.</p>
                                    ) : syncDebugEntries.map((entry, index) => (
                                        <div key={`${entry.timestamp}-${index}`} className="rounded-lg bg-slate-50 border border-slate-200">
                                            <div className="px-3 py-2 border-b border-slate-200 flex items-center justify-between gap-3">
                                                <span className="text-xs font-semibold text-slate-700">{entry.stage}</span>
                                                <span className="text-[11px] text-slate-400">{entry.timestamp}</span>
                                            </div>
                                            <pre className="px-3 py-2 text-[11px] text-slate-600 whitespace-pre-wrap break-words overflow-x-auto">{entry.payload}</pre>
                                        </div>
                                    ))}
                                </div>
                            </details>
                            {!syncResult && <button onClick={handleSync} disabled={syncing || mediaBusy}
                                className="w-full py-3 bg-[#ee4d2d] text-white rounded-xl font-bold hover:bg-[#d73f21] transition-colors flex items-center justify-center gap-2 disabled:opacity-60">
                                {(syncing || mediaBusy) ? <><Loader2 className="w-4 h-4 animate-spin" />Publicando...</> : <><Upload className="w-4 h-4" />Publicar em {storeLabel}</>}
                            </button>}
                            <button onClick={() => setStep(2)} className="w-full py-2 text-slate-500 text-sm hover:text-slate-800">← Voltar e ajustar</button>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}


// ─── Expanded Item Panel ───────────────────────────────────────────────────────
function ExpandedItemPanel({
    p, shopeeShopId, connectionId, onClose, onPriceChange, editingPriceVal, onSaved,
}: {
    p: ShopeeProduct;
    shopeeShopId: string | null;
    connectionId: string;
    onClose: () => void;
    onPriceChange: (val: number) => void;
    editingPriceVal?: number;
    onSaved: () => void;
}) {
    const shopeeConnectionUrl = useCallback(
        (url: string) => withShopeeConnection(url, connectionId),
        [connectionId],
    );
    const postShopeeDebugWithRetry = async (
        action: string,
        body: Record<string, any>,
        _debugLabel: string = action,
        options: { retries?: number; delaysMs?: number[]; shouldRetry?: (error: any) => boolean } = {},
    ) => {
        const retries = Math.max(0, options.retries ?? 0);
        const delaysMs = options.delaysMs || [];
        const shouldRetry = options.shouldRetry || (() => false);

        for (let attempt = 0; ; attempt += 1) {
            try {
                const response = await fetch(shopeeConnectionUrl(`/api/shopee-catalog?action=${encodeURIComponent(action)}`), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body),
                });
                const data = await response.json().catch(() => null);
                if (!response.ok || data?.error) {
                    throw new Error(data?.message || data?.error || `HTTP ${response.status}`);
                }
                return data;
            } catch (error) {
                if (attempt >= retries || !shouldRetry(error)) throw error;
                const delayMs = delaysMs[Math.min(attempt, Math.max(0, delaysMs.length - 1))] || 0;
                if (delayMs > 0) await new Promise((resolve) => window.setTimeout(resolve, delayMs));
            }
        }
    };
    const isNoGtinValue = (value: string) => {
        const normalized = String(value || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .toUpperCase()
            .replace(/\s+/g, ' ');
        return normalized === 'SEM GTIN' || normalized === 'SEM_GTIN' || normalized === 'NAO POSSUI' || normalized === 'ISENTO';
    };

    const [saving, setSaving] = useState(false);
    const [attrs, setAttrs] = useState<any[]>([]);
    const [loadingAttrs, setLoadingAttrs] = useState(false);
    const [attrsLoaded, setAttrsLoaded] = useState(false);
    const [attrValues, setAttrValues] = useState<Record<number, string>>({});
    const anatelEditState = getShopeeAnatelAttributeState(attrs, attrValues);
    const [effectiveCategoryId, setEffectiveCategoryId] = useState(p.shopee_category_id || '');
    const descRef = useRef<HTMLTextAreaElement>(null);
    const [form, setForm] = useState({
        item_name:      p.name || '',
        description:    '',
        item_sku:       p.sku || '',
        price:          ((p.shopee_price || p.price_retail || 0) / 100).toFixed(2),
        item_weight:    '',
        package_length: '',
        package_width:  '',
        package_height: '',
        condition:      'NEW' as 'NEW' | 'USED',
        ncm:            '',
        gtin:           '',
        gtin_mode:      'code' as 'code' | 'no_gtin',
    });
    const setF = (k: keyof typeof form, v: string) => setForm(prev => ({ ...prev, [k]: v }));
    const [loadingItem, setLoadingItem] = useState(false);
    
    // Calculator extra states
    const [calcTaxes, setCalcTaxes] = useState('0');
    const [calcExtras, setCalcExtras] = useState('0');
    const [calcMargin, setCalcMargin] = useState('10');
    const [mediaImages, setMediaImages] = useState<EditableImage[]>([]);
    const [mediaVideos, setMediaVideos] = useState<EditableVideo[]>([]);
    const [mediaBusy, setMediaBusy] = useState(false);
    const imageInputRef = useRef<HTMLInputElement>(null);
    const videoInputRef = useRef<HTMLInputElement>(null);

    // Load current item data from Shopee on mount to pre-populate form
    useEffect(() => {
        if (!p.shopee_item_id) return;
        setLoadingItem(true);
        fetch(shopeeConnectionUrl(`/api/shopee-catalog?action=get_item_base_info&item_id_list=${p.shopee_item_id}`))
            .then(r => r.json())
            .then(d => {
                // DEBUG: log full raw response
                console.log('[Shopee Panel] full response:', JSON.stringify(d).substring(0, 2000));

                if (d.error && d.error !== '') {
                    toast.error(`Shopee API: ${d.message || d.error}`);
                    return;
                }
                const item = d.response?.item_list?.[0];
                if (!item) {
                    toast.error('Shopee não retornou dados do item');
                    return;
                }

                const resolvedGtin =
                    item.tax_info?.gtin ||
                    item.gtin_code ||
                    item.gtin ||
                    item.ean ||
                    '';
                const gtinMode = isNoGtinValue(resolvedGtin) ? 'no_gtin' : 'code';

                console.log('[Shopee Panel] item keys:', Object.keys(item));
                console.log('[Shopee Panel] weight:', item.weight, '| dimension:', JSON.stringify(item.dimension), '| tax_info:', JSON.stringify(item.tax_info), '| description length:', item.description?.length);

                // Extended description fallback (HTML blocks format)
                const extDesc = item.description_info?.extended_description?.field_list
                    ?.filter((f: any) => f.field_type === 'text')
                    .map((f: any) => f.text).join('\n') || '';

                const dim = item.dimension || {};
                const existingImages: EditableImage[] = [];
                const imageIds = Array.isArray(item.image?.image_id_list) ? item.image.image_id_list : [];
                const imageUrls = Array.isArray(item.image?.image_url_list) ? item.image.image_url_list : [];
                for (let i = 0; i < Math.max(imageIds.length, imageUrls.length); i += 1) {
                    existingImages.push({
                        image_id: imageIds[i] ? String(imageIds[i]) : undefined,
                        image_url: imageUrls[i] ? String(imageUrls[i]) : undefined,
                    });
                }
                setMediaImages(existingImages);

                const existingVideos: EditableVideo[] = [];
                const videoList = Array.isArray(item.video_info?.video_list) ? item.video_info.video_list : [];
                const videoIdList = Array.isArray(item.video_info?.video_id_list) ? item.video_info.video_id_list : [];
                for (const v of videoList) {
                    existingVideos.push({
                        video_id: v?.video_id ? String(v.video_id) : undefined,
                        thumbnail_url: v?.thumbnail_url ? String(v.thumbnail_url) : undefined,
                    });
                }
                for (const id of videoIdList) {
                    if (!existingVideos.find(v => v.video_id === String(id))) {
                        existingVideos.push({ video_id: String(id) });
                    }
                }
                if (item.video_info?.video_id && !existingVideos.find(v => v.video_id === String(item.video_info.video_id))) {
                    existingVideos.push({ video_id: String(item.video_info.video_id) });
                }
                setMediaVideos(existingVideos);

                setForm(prev => ({
                    ...prev,
                    item_name:      item.item_name      || prev.item_name,
                    description:    item.description    || extDesc || '',
                    item_sku:       item.item_sku       || prev.item_sku,
                    item_weight:    item.weight         != null ? String(item.weight) : '',
                    package_length: dim.package_length  != null ? String(dim.package_length) : '',
                    package_width:  dim.package_width   != null ? String(dim.package_width)  : '',
                    package_height: dim.package_height  != null ? String(dim.package_height) : '',
                    condition:      item.condition === 'USED' ? 'USED' : 'NEW',
                    ncm:            item.tax_info?.ncm  || '',
                    gtin:           gtinMode === 'no_gtin' ? '' : resolvedGtin,
                    gtin_mode:      gtinMode,
                    price: item.price_info?.[0]?.original_price != null
                        ? String(item.price_info[0].original_price)
                        : prev.price,
                }));

                // Pre-populate category attribute values (Resolução, Garantia, etc.)
                if (Array.isArray(item.attribute_list) && item.attribute_list.length > 0) {
                    const attrMap: Record<number, string> = {};
                    for (const attr of item.attribute_list) {
                        const v = attr.attribute_value_list?.[0];
                        if (!v) continue;
                        // Always use original_value_name (text) to match select option values
                        attrMap[attr.attribute_id] = v.original_value_name || '';
                    }
                    if (Object.keys(attrMap).length > 0) setAttrValues(attrMap);
                }
                // Resolve category id from live API (covers cases where VPS has null)
                if (item.category_id) setEffectiveCategoryId(String(item.category_id));
                // Auto-resize description textarea
                setTimeout(() => {
                    if (descRef.current) {
                        descRef.current.style.height = 'auto';
                        descRef.current.style.height = descRef.current.scrollHeight + 'px';
                    }
                }, 50);
            })
            .catch((e) => { console.error('[Shopee Panel] fetch error:', e); toast.error('Erro ao buscar dados da Shopee'); })
            .finally(() => setLoadingItem(false));
    }, [p.shopee_item_id, shopeeConnectionUrl]);


    // Load category attributes — uses effectiveCategoryId (from Shopee live data) as fallback
    useEffect(() => {
        if (!effectiveCategoryId) return;
        setAttrsLoaded(false);
        setLoadingAttrs(true);
        fetch(shopeeConnectionUrl(`/api/shopee-catalog?action=attributes&category_id=${effectiveCategoryId}`))
            .then(async r => {
                const data = await r.json();
                if (!r.ok || data?.error) throw new Error(data?.message || data?.error || 'Falha ao carregar atributos Shopee');
                return data;
            })
            .then((d) => {
                const attrList = extractShopeeAttributeTree(d);
                setAttrs(attrList);
                setAttrsLoaded(true);
            })
            .catch(() => { setAttrs([]); })
            .finally(() => setLoadingAttrs(false));
    }, [effectiveCategoryId, shopeeConnectionUrl]);

    const handleSave = async () => {
        if (!p.shopee_item_id) { toast.error('Produto sem Item ID na Shopee.'); return; }
        if (effectiveCategoryId && !attrsLoaded) { toast.error('Não foi possível conferir os atributos da categoria Shopee. Reabra o produto e tente novamente.'); return; }
        const anatelState = getShopeeAnatelAttributeState(attrs, attrValues);
        if (anatelState.errors.length > 0) { toast.error(anatelState.errors[0]); return; }
        setSaving(true);
        try {
            const payload: Record<string, any> = { item_id: p.shopee_item_id };
            if (form.item_name.trim())    payload.item_name      = form.item_name.trim();
            if (form.description.trim())  payload.description    = normalizeShopeeDescription(form.description);
            if (form.item_sku.trim())     payload.item_sku       = form.item_sku.trim();
            if (form.item_weight)         payload.item_weight    = parseFloat(form.item_weight);
            if (form.package_length)      payload.package_length = parseInt(form.package_length);
            if (form.package_width)       payload.package_width  = parseInt(form.package_width);
            if (form.package_height)      payload.package_height = parseInt(form.package_height);
            payload.condition = form.condition;

            // Tax info
            if (form.ncm.trim() || form.gtin.trim() || form.gtin_mode === 'no_gtin') {
                payload.tax_info = {};
                if (form.ncm.trim())  payload.tax_info.ncm  = form.ncm.trim();
                if (form.gtin_mode === 'no_gtin') {
                    payload.tax_info.gtin = 'SEM GTIN';
                    payload.gtin_code = 'SEM GTIN';
                } else if (form.gtin.trim()) {
                    payload.tax_info.gtin = form.gtin.trim();
                    payload.gtin_code = form.gtin.trim();
                }
            }

            // Dynamic category attributes (INMETRO, ANATEL, etc.)
            const attrList = Object.entries(attrValues)
                .filter(([, v]) => v?.trim())
                .filter(([id]) => !(anatelState.omitLicense && Number(id) === anatelState.licenseAttributeId))
                .map(([id, val]) => {
                    const attrId = parseInt(id);
                    const attrDef = attrs.find((a: any) => a.attribute_id === attrId);
                    let valId = 0;
                    if (attrDef && Array.isArray(attrDef.attribute_value_list)) {
                        const opt = attrDef.attribute_value_list.find((o: any) => o.name === val.trim() || o.original_value_name === val.trim());
                        if (opt && opt.value_id) valId = opt.value_id;
                    }
                    return {
                        attribute_id: attrId,
                        attribute_value_list: [{ value_id: valId, original_value_name: val.trim() }],
                    };
                });
            if (attrList.length > 0) payload.attribute_list = attrList;

            // Upload/edição de mídia (fotos e vídeos)
            if (mediaImages.length === 0) {
                throw new Error('O item precisa de pelo menos 1 foto.');
            }

            setMediaBusy(true);
            const imageIdList: string[] = [];
            for (const image of mediaImages) {
                if (image.image_id) {
                    imageIdList.push(image.image_id);
                    continue;
                }

                if (!image.data_url) {
                    continue;
                }

                const uploadRes = await fetch(shopeeConnectionUrl('/api/shopee-catalog?action=upload_image'), {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ image_data_url: image.data_url, file_name: image.file_name || 'image.jpg' }),
                });
                const uploadData = await uploadRes.json();
                const uploadedId = uploadData?.response?.image_info?.image_id || uploadData?.response?.image_id;
                if (!uploadedId) {
                    throw new Error(uploadData?.message || uploadData?.error || 'Falha no upload de imagem');
                }
                imageIdList.push(String(uploadedId));
            }
            payload.image = { image_id_list: imageIdList };

            const videoUploadIdList: string[] = [];
            for (const video of mediaVideos) {
                if (video.video_id) {
                    videoUploadIdList.push(video.video_id);
                    continue;
                }

                if (!video.data_url && !video.video_url) {
                    continue;
                }

                const uploadData = await postShopeeDebugWithRetry('upload_video', {
                    ...(video.data_url ? { video_data_url: video.data_url } : {}),
                    ...(video.video_url ? { video_url: video.video_url } : {}),
                    file_name: video.file_name || 'video.mp4',
                }, 'edit_item:upload_video', {
                    retries: 3,
                    delaysMs: [6000, 10000, 15000],
                    shouldRetry: (error: any) => isShopeeVideoStillProcessingMessage(error?.message || error),
                });
                const uploadedId = uploadData?.response?.video_upload_id || uploadData?.response?.video_id;
                if (!uploadedId) {
                    throw new Error(uploadData?.message || uploadData?.error || 'Falha no upload de vídeo');
                }
                videoUploadIdList.push(String(uploadedId));
            }
            payload.video_upload_id = videoUploadIdList;

            const promises: Promise<any>[] = [
                fetch(shopeeConnectionUrl('/api/shopee-catalog?action=update_item'), {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                }).then(r => r.json()),
            ];
            const priceVal = parseFloat(form.price);
            if (!isNaN(priceVal) && priceVal > 0) {
                const priceList = await buildShopeePriceList(p.shopee_item_id, priceVal, connectionId);
                promises.push(fetch(shopeeConnectionUrl('/api/shopee-catalog?action=update_price'), {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ item_id: p.shopee_item_id, price_list: priceList }),
                }).then(r => r.json()));
            }

            const results = await Promise.all(promises);
            const errs = results.filter(r => r.error || r.message?.toLowerCase().includes('error'));
            if (errs.length > 0) throw new Error(errs[0].message || errs[0].error);
            toast.success('Item atualizado na Shopee!');
            onSaved();
        } catch (e: any) {
            toast.error(`Erro: ${e.message}`);
        } finally {
            setMediaBusy(false);
            setSaving(false);
        }
    };

    const addImageFiles = async (files: FileList | null) => {
        if (!files) return;
        const selected = Array.from(files).slice(0, Math.max(0, 9 - mediaImages.length));
        if (selected.length === 0) return;

        try {
            const newImages: EditableImage[] = [];
            for (const file of selected) {
                if (!file.type.startsWith('image/')) continue;
                const dataUrl = await readFileAsDataUrl(file);
                newImages.push({ data_url: dataUrl, file_name: file.name });
            }
            if (newImages.length > 0) {
                setMediaImages(prev => [...prev, ...newImages].slice(0, 9));
            }
        } catch {
            toast.error('Falha ao ler uma das imagens selecionadas.');
        }
    };

    const addVideoFiles = async (files: FileList | null) => {
        if (!files) return;
        const selected = Array.from(files);
        if (selected.length === 0) return;

        try {
            const newVideos: EditableVideo[] = [];
            for (const file of selected) {
                if (!file.type.startsWith('video/')) continue;
                const dataUrl = await readFileAsDataUrl(file);
                newVideos.push({ data_url: dataUrl, file_name: file.name });
            }
            if (newVideos.length > 0) {
                setMediaVideos(prev => [...prev, ...newVideos].slice(0, 1));
                if (newVideos.length > 1 || mediaVideos.length > 0) {
                    toast.info('A Shopee geralmente permite apenas 1 vídeo por item. Mantivemos somente o primeiro.');
                }
            }
        } catch {
            toast.error('Falha ao ler o vídeo selecionado.');
        }
    };

    const inp = (label: string, k: keyof typeof form, type = 'text', ph = '', cls = '') => (
        <div className={`flex flex-col gap-1 ${cls}`}>
            <label className="text-xs font-medium text-slate-500">{label}</label>
            <input type={type} value={form[k]} placeholder={ph}
                onChange={e => setF(k, e.target.value)}
                className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white" />
        </div>
    );

    return (
        <tr className="bg-orange-50/40">
            <td colSpan={6} className="px-6 py-5 border-t border-orange-100">
                {/* Header */}
                <div className="flex items-center gap-2 mb-5">
                    <span className="text-sm font-semibold text-slate-700">✏️ Editar na Shopee</span>
                    {loadingItem && <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-400" />}
                    {p.shopee_item_id && (
                        <a href={`https://shopee.com.br/product/${shopeeShopId}/${p.shopee_item_id}`}
                            target="_blank" rel="noopener noreferrer"
                            className="text-xs font-mono text-orange-500 hover:underline flex items-center gap-0.5">
                            #{p.shopee_item_id} <ExternalLink className="w-3 h-3" />
                        </a>
                    )}
                    {!p.shopee_category_id && (
                        <span className="text-xs text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full">
                            ⚠️ Sem categoria — atributos (INMETRO/ANATEL) indisponíveis
                        </span>
                    )}
                </div>

                {/* ── Informações básicas */}
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-2">Informações Básicas</p>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                    <div className="col-span-2 flex flex-col gap-1">
                        <label className="text-xs font-medium text-slate-500">Nome (Shopee)</label>
                        <input type="text" value={form.item_name} onChange={e => setF('item_name', e.target.value)}
                            className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white" />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-slate-500">SKU Shopee</label>
                        <input type="text" value={form.item_sku} placeholder={p.sku || ''}
                            onChange={e => setF('item_sku', e.target.value)}
                            className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white" />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-slate-500">Preço (R$)</label>
                        <input type="number" step="0.01" value={form.price} placeholder="0.00"
                            onChange={e => setF('price', e.target.value)}
                            className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white" />
                    </div>
                </div>

                {/* ── Calculadora Shopee */}
                {parseFloat(form.price) > 0 && (
                    <div className="mb-4 bg-orange-50/50 border border-orange-100 rounded-xl p-3 flex flex-col gap-3">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                                <div className="w-8 h-8 rounded-full bg-orange-100 flex items-center justify-center text-orange-600">
                                    <Calculator className="w-4 h-4" />
                                </div>
                                <div>
                                    <p className="text-xs font-semibold text-orange-800">Simulador de Ganhos Shopee</p>
                                    <p className="text-[10px] text-orange-600/80">Comissão de 20% (Frete Grátis) + Taxa Fixa CNPJ</p>
                                </div>
                            </div>
                            
                            <div className="flex flex-wrap items-center gap-2">
                                <div className="flex items-center gap-1.5">
                                    <label className="text-[10px] font-medium text-slate-500">Imposto (%)</label>
                                    <input type="text" inputMode="decimal" value={calcTaxes} onChange={e => setCalcTaxes(e.target.value.replace(/[^0-9.,]/g, ''))}
                                        className="w-14 px-1.5 py-1 border border-slate-200 rounded text-xs focus:ring-1 focus:ring-orange-500 text-center" />
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <label className="text-[10px] font-medium text-slate-500">Extras (R$)</label>
                                    <input type="text" inputMode="decimal" value={calcExtras} onChange={e => setCalcExtras(e.target.value.replace(/[^0-9.,]/g, ''))}
                                        className="w-16 px-1.5 py-1 border border-slate-200 rounded text-xs focus:ring-1 focus:ring-orange-500 text-center" />
                                </div>
                                <div className="flex items-center gap-1.5 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
                                    <label className="text-[10px] font-bold text-indigo-700">Meta Lucro (%)</label>
                                    <input type="text" inputMode="decimal" value={calcMargin} onChange={e => setCalcMargin(e.target.value.replace(/[^0-9.,]/g, ''))}
                                        className="w-12 px-1 py-0.5 border border-indigo-200 rounded text-xs font-bold text-indigo-700 focus:ring-1 focus:ring-indigo-500 bg-white text-center" />
                                </div>
                            </div>
                        </div>

                        {(() => {
                            const val = parseFloat(form.price) || 0;
                            const comissao = val * 0.20;
                            let taxaFixa = 0;
                            if (val < 80) taxaFixa = 4;
                            else if (val < 100) taxaFixa = 16;
                            else if (val < 200) taxaFixa = 20;
                            else if (val < 500) taxaFixa = 26;
                            else taxaFixa = 28;
                            
                            const impostoReal = val * ((parseFloat(calcTaxes.replace(',', '.')) || 0) / 100);
                            const extraDespesas = parseFloat(calcExtras.replace(',', '.')) || 0;
                            const custoProduto = (p.price_cost || 0) / 100;
                            
                            const liquidoShopee = val - comissao - taxaFixa; // Cai na conta
                            const lucroReal = liquidoShopee - custoProduto - impostoReal - extraDespesas;

                            // -- Calculate Suggested Price based on desired margin %
                            const margemDec = (parseFloat(calcMargin.replace(',', '.')) || 0) / 100;
                            const impostoDec = (parseFloat(calcTaxes.replace(',', '.')) || 0) / 100;
                            const denominator = 1 - 0.20 - impostoDec - margemDec;
                            
                            let precoSugerido = 0;
                            if (denominator > 0) {
                                const brackets = [
                                    { max: 79.99, taxa: 4 },
                                    { max: 99.99, taxa: 16 },
                                    { max: 199.99, taxa: 20 },
                                    { max: 499.99, taxa: 26 },
                                    { max: Infinity, taxa: 28 },
                                ];
                                for (const b of brackets) {
                                    const pCalc = (custoProduto + extraDespesas + b.taxa) / denominator;
                                    if (pCalc <= b.max) {
                                        precoSugerido = pCalc;
                                        break;
                                    }
                                }
                                // Fallback se pCalc estourou todos os limites (muito improvável, mas garante safety na última taxa)
                                if (!precoSugerido) precoSugerido = (custoProduto + extraDespesas + 28) / denominator;
                            }

                            return (
                                <>
                                    <div className="bg-white/60 p-2 rounded-lg border border-orange-100/50">
                                        <div className="flex flex-wrap items-center justify-between xl:justify-start gap-4 text-xs font-medium text-slate-600">
                                            <div className="flex flex-col items-end">
                                                <span className="text-red-500">- R$ {comissao.toFixed(2)} <span className="text-[9px] text-slate-400 font-normal">(20%)</span></span>
                                                <span className="text-red-500">- R$ {taxaFixa.toFixed(2)} <span className="text-[9px] text-slate-400 font-normal">(Fixo)</span></span>
                                            </div>
                                            <div className="h-6 w-px bg-slate-200 hidden md:block"></div>
                                            
                                            <div className="flex flex-col">
                                                <span className="text-[10px] text-slate-400 uppercase">Recebível Shopee</span>
                                                <span className={`text-sm font-bold ${liquidoShopee > 0 ? 'text-emerald-600' : 'text-slate-600'}`}>R$ {liquidoShopee.toFixed(2)}</span>
                                            </div>
                                            <div className="h-6 w-px bg-slate-200 hidden md:block"></div>
                                            
                                            <div className="flex flex-col gap-0.5 text-[10px] items-end xl:items-start text-slate-500">
                                                <span>Custo: <strong className="text-slate-700">R$ {custoProduto.toFixed(2)}</strong></span>
                                                {impostoReal > 0 && <span>Imposto: <strong className="text-red-500">-R$ {impostoReal.toFixed(2)}</strong></span>}
                                                {extraDespesas > 0 && <span>Extras: <strong className="text-red-500">-R$ {extraDespesas.toFixed(2)}</strong></span>}
                                            </div>
                                            <div className="h-6 w-px bg-slate-200 hidden md:block"></div>

                                            <div className="flex flex-col ml-auto xl:ml-0 bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-100">
                                                <span className="text-[10px] text-blue-600/80 uppercase mb-0.5 font-bold">Lucro Real Simul./Atual</span>
                                                <span className={`text-base font-black ${lucroReal > 0 ? 'text-blue-700' : 'text-red-600'}`}>R$ {lucroReal.toFixed(2)}</span>
                                            </div>
                                        </div>
                                    </div>
                                    
                                    {/* Box de Preço Sugerido */}
                                    <div className="mt-1 flex items-center justify-between bg-indigo-50/80 p-2.5 rounded-lg border border-indigo-200">
                                        <div className="flex items-center gap-2">
                                            <Tag className="w-4 h-4 text-indigo-500" />
                                            <div>
                                                <p className="text-[11px] font-bold text-indigo-800">Preço Sugerido de Venda</p>
                                                <p className="text-[9px] text-indigo-600/80 leading-tight">Calculado automaticamente para garantir {calcMargin}% líquidos na conta (margem inversamente extraída).</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <span className="text-lg font-black text-indigo-700">
                                                {precoSugerido > 0 ? `R$ ${precoSugerido.toFixed(2)}` : 'INVÁLIDO'}
                                            </span>
                                            <button 
                                                onClick={() => setF('price', precoSugerido.toFixed(2))}
                                                disabled={precoSugerido <= 0}
                                                title="Aplicar preço sugerido ao produto"
                                                className="px-2 py-1 text-[10px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-md transition disabled:opacity-50">
                                                Aplicar Sugestão
                                            </button>
                                        </div>
                                    </div>
                                </>
                            );
                        })()}
                    </div>
                )}

                {/* ── Embalagem */}
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-2">Embalagem & Logística</p>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
                    {inp('Peso (kg)', 'item_weight', 'number', '0.35')}
                    {inp('Comprimento (cm)', 'package_length', 'number', '30')}
                    {inp('Largura (cm)', 'package_width', 'number', '20')}
                    {inp('Altura (cm)', 'package_height', 'number', '10')}
                    <div className="flex flex-col gap-1">
                        <label className="text-xs font-medium text-slate-500">Condição</label>
                        <select value={form.condition} onChange={e => setF('condition', e.target.value as any)}
                            className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white">
                            <option value="NEW">Novo</option>
                            <option value="USED">Usado</option>
                        </select>
                    </div>
                </div>

                {/* ── Fiscal */}
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-2">Informações Fiscais</p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-4">
                    {/* NCM com busca inteligente */}
                    <NcmSearchWidget
                        productId={p.product_id}
                        sku={p.sku}
                        productName={form.item_name}
                        currentNcm={form.ncm}
                        autoSave={true}
                        onSaved={ncm => setF('ncm', ncm)}
                        onChange={ncm => setF('ncm', ncm)}
                    />
                    <div className="flex flex-col gap-2">
                        <div className="flex flex-col gap-1">
                            <label className="text-xs font-medium text-slate-500">Tipo de GTIN</label>
                            <select
                                value={form.gtin_mode}
                                onChange={e => setF('gtin_mode', e.target.value as 'code' | 'no_gtin')}
                                className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white"
                            >
                                <option value="code">Informar GTIN/EAN</option>
                                <option value="no_gtin">Produto sem GTIN</option>
                            </select>
                        </div>
                        {inp(
                            'GTIN / EAN',
                            'gtin',
                            'text',
                            form.gtin_mode === 'no_gtin' ? 'Será enviado como SEM GTIN' : 'ex: 7891234560123'
                        )}
                        {form.gtin_mode === 'no_gtin' && (
                            <p className="text-[11px] text-amber-600">A Shopee receberá este item como sem GTIN.</p>
                        )}
                    </div>
                </div>
                <div className="mb-4">
                    <InmetroWidget
                        productId={p.product_id}
                        productName={form.item_name}
                        currentCertificate={p.inmetro_certificate || ''}
                        autoSave={true}
                    />
                </div>

                {/* ── Atributos de categoria (INMETRO, ANATEL etc.) */}
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-2">
                    Atributos da Categoria {loadingAttrs && <span className="text-orange-400 normal-case font-normal">carregando...</span>}
                </p>
                {!effectiveCategoryId ? (
                    <p className="text-xs text-slate-400 mb-4 italic">
                        Vincule o produto a uma categoria Shopee via "Sincronizar" para ver os atributos de INMETRO, ANATEL e outros.
                    </p>
                ) : attrs.length === 0 && !loadingAttrs ? (
                    <p className="text-xs text-slate-400 mb-4 italic">Nenhum atributo disponível para esta categoria.</p>
                ) : (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                        {anatelEditState.parentAttributeId && (
                            <p className="col-span-full text-xs text-amber-700">Se o produto possui Bluetooth, Wi-Fi ou RF, informe o número da licença Anatel.</p>
                        )}
                        {attrs.filter((attr: any) => !(anatelEditState.omitLicense && attr.attribute_id === anatelEditState.licenseAttributeId)).map((attr: any) => {
                            const isEnum = Array.isArray(attr.attribute_value_list) && attr.attribute_value_list.length > 0;
                            const translatedAttrName = attr.multi_lang?.find((m: any) => m.language === 'pt-BR')?.value || attr.name;
                            return (
                                <div key={attr.attribute_id} className="flex flex-col gap-1">
                                    <label className="text-xs font-medium text-slate-500 flex items-center gap-1">
                                        {translatedAttrName}
                                        {(attr.mandatory || attr.attribute_id === anatelEditState.parentAttributeId ||
                                            (anatelEditState.requiresLicense && attr.attribute_id === anatelEditState.licenseAttributeId)) &&
                                            <span className="text-red-400 text-[10px]">*</span>}
                                    </label>
                                    {isEnum ? (
                                        <select
                                            value={attrValues[attr.attribute_id] || ''}
                                            onChange={e => setAttrValues(prev => ({ ...prev, [attr.attribute_id]: e.target.value }))}
                                            className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white">
                                            <option value="">— selecione —</option>
                                            {attr.attribute_value_list.map((v: any) => {
                                                const translatedValueName = v.multi_lang?.find((m: any) => m.language === 'pt-BR')?.value || v.name;
                                                return <option key={v.value_id} value={v.name}>{translatedValueName}</option>;
                                            })}
                                        </select>
                                    ) : (
                                        <input type="text"
                                            value={attrValues[attr.attribute_id] || ''}
                                            placeholder={attr.input_type === 3 ? 'texto longo...' : 'valor...'}
                                            onChange={e => setAttrValues(prev => ({ ...prev, [attr.attribute_id]: e.target.value }))}
                                            className="px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white" />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* ── Fotos e Vídeos */}
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-2">Fotos e Vídeos</p>
                <div className="mb-4 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => imageInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                        >
                            <ImageIcon className="w-3.5 h-3.5" /> Adicionar fotos
                        </button>
                        <button
                            type="button"
                            onClick={() => videoInputRef.current?.click()}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 flex items-center gap-1"
                        >
                            <Video className="w-3.5 h-3.5" /> Adicionar vídeo
                        </button>
                        <span className="text-[11px] text-slate-500">
                            Fotos: {mediaImages.length}/9 • Vídeos: {mediaVideos.length}/1
                        </span>
                    </div>

                    <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={e => {
                            addImageFiles(e.target.files);
                            e.currentTarget.value = '';
                        }}
                    />
                    <input
                        ref={videoInputRef}
                        type="file"
                        accept="video/*"
                        multiple
                        className="hidden"
                        onChange={e => {
                            addVideoFiles(e.target.files);
                            e.currentTarget.value = '';
                        }}
                    />

                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                        {mediaImages.map((img, idx) => {
                            const src = img.image_url || img.data_url || '';
                            return (
                                <div key={`${img.image_id || 'new'}-${idx}`} className="relative border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                                    {src ? (
                                        <img src={src} alt={`Imagem ${idx + 1}`} className="w-full aspect-square object-contain" />
                                    ) : (
                                        <div className="w-full aspect-square flex items-center justify-center text-xs text-slate-400">Imagem #{idx + 1}</div>
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => setMediaImages(prev => prev.filter((_, i) => i !== idx))}
                                        className="absolute top-1 right-1 bg-white/90 text-red-500 rounded-full p-1 border border-red-100 hover:bg-red-50"
                                        title="Remover foto"
                                    >
                                        <Trash2 className="w-3 h-3" />
                                    </button>
                                </div>
                            );
                        })}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                        {mediaVideos.map((vid, idx) => {
                            const src = vid.data_url || undefined;
                            return (
                                <div key={`${vid.video_id || 'new'}-${idx}`} className="relative border border-slate-200 rounded-lg p-2 bg-white">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="text-xs font-medium text-slate-600">
                                            {vid.video_id ? `Vídeo ID: ${vid.video_id}` : (vid.file_name || `Vídeo ${idx + 1}`)}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => setMediaVideos(prev => prev.filter((_, i) => i !== idx))}
                                            className="bg-white/90 text-red-500 rounded-full p-1 border border-red-100 hover:bg-red-50"
                                            title="Remover vídeo"
                                        >
                                            <Trash2 className="w-3 h-3" />
                                        </button>
                                    </div>
                                    {src ? (
                                        <video src={src} controls className="w-full aspect-video rounded" />
                                    ) : vid.thumbnail_url ? (
                                        <img src={vid.thumbnail_url} alt="Thumbnail do vídeo" className="w-full aspect-video object-contain rounded bg-slate-50" />
                                    ) : (
                                        <div className="w-full aspect-video rounded border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-400">
                                            Vídeo já cadastrado na Shopee
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* ── Descrição */}
                <p className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide mb-2">Descrição</p>
                <textarea ref={descRef} value={form.description}
                    placeholder="Deixe em branco para não alterar"
                    onChange={e => {
                        setF('description', e.target.value);
                        e.currentTarget.style.height = 'auto';
                        e.currentTarget.style.height = e.currentTarget.scrollHeight + 'px';
                    }}
                    style={{ resize: 'none', overflow: 'hidden', minHeight: '80px' }}
                    className="w-full px-2 py-1.5 border border-slate-200 rounded-lg text-sm focus:ring-1 focus:ring-orange-500 bg-white mb-4" />

                {/* Actions */}
                <div className="flex gap-2 justify-end">
                    <button onClick={onClose}
                        className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors">
                        Cancelar
                    </button>
                    <button onClick={handleSave} disabled={saving || !p.shopee_item_id}
                        className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#ee4d2d] text-white hover:bg-[#d73f21] transition-colors flex items-center gap-1.5 disabled:opacity-50">
                        {(saving || mediaBusy) ? <><Loader2 className="w-3 h-3 animate-spin" />Salvando...</> : <><Upload className="w-3 h-3" />Salvar na Shopee</>}
                    </button>
                </div>
            </td>
        </tr>
    );
}
