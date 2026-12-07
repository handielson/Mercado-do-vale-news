
import { ProductConditionBadge } from '../catalog/ProductConditionBadge';
import React, { useEffect, useState } from 'react';
import { Copy, Package, Pencil, Plus, Printer } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Product } from '../../types/product';
import type { TikTokShopProductLink } from '../../services/tiktokShopService';
import type { ProductFamilyGroup } from './ProductFamilyList';
import { ProductCard } from './ProductCard';
import { LazyLabelPrintModal } from './LazyLabelPrintModal';
import { getProductVariationSpecs } from '../../services/modelProductAggregator.js';
import { entryAddUnitsPath } from '../../services/entryShortcuts.js';
import { isArchivedProduct } from '../../utils/productArchive.mjs';

interface ProductListProps {
    products: Product[];
    groups?: ProductFamilyGroup[];
    isLoading: boolean;
    onEditProduct?: (product: Product) => void;
    onDeleteProduct?: (product: Product) => void;
    selectionMode?: boolean;
    selectedIds?: Set<string>;
    onToggleSelect?: (product: Product) => void;
    tiktokProductLinks?: Record<string, TikTokShopProductLink>;
    onAddVariation?: (parent: Product) => void;
}

function FamilyCard({ group, onEditProduct, onDeleteProduct, selectionMode, selectedIds, onToggleSelect, tiktokProductLinks, onAddVariation }: {
    group: ProductFamilyGroup;
    onEditProduct?: (product: Product) => void;
    onDeleteProduct?: (product: Product) => void;
    selectionMode: boolean;
    selectedIds: Set<string>;
    onToggleSelect?: (product: Product) => void;
    tiktokProductLinks: Record<string, TikTokShopProductLink>;
    onAddVariation?: (parent: Product) => void;
}) {
    const navigate = useNavigate();
    const variants = group.familyProducts.filter(product => String(product.id) !== String(group.parent?.id));
    const familyProduct = group.parent || group.representative;
    const matchedVariantId = variants.find(variant => group.matchedProducts.some(product => product.id === variant.id))?.id;
    const [selectedId, setSelectedId] = useState(matchedVariantId || variants[0]?.id || group.representative.id);
    // family-variant-label-v1: etiqueta de preço de cada variação (o botão do card imprime o pai).
    const [labelProduct, setLabelProduct] = useState<Product | null>(null);
    useEffect(() => {
        if (matchedVariantId) setSelectedId(matchedVariantId);
    }, [matchedVariantId]);
    const selected = variants.find(product => product.id === selectedId) || variants[0] || group.representative;
    const label = (product: Product) => {
        const { color } = getProductVariationSpecs(product);
        return String(color || product.name.match(/Cor:\s*([^,]+)/i)?.[1] || product.sku || product.name);
    };
    const memoryGroups = new Map<string, { title: string; products: Product[] }>();
    const memoryValue = (value: string) => value.replace(/\s+/g, '').toUpperCase();
    for (const product of variants) {
        // variation-color-change-v1: variação inativa sem estoque (ex.: Preto duplicada inativada) não aparece como "Preto (0 un.)".
        if (String(product.status || '').toLowerCase() === 'inactive' && !(Number(product.stock_quantity) > 0)) continue;
        if (isArchivedProduct(product)) continue; // product-archive-v1
        const { ram, storage } = getProductVariationSpecs(product);
        const key = JSON.stringify([memoryValue(ram), memoryValue(storage)]);
        const title = [ram && `${ram} RAM`, storage && `${storage} armazenamento`].filter(Boolean).join(' · ');
        if (!memoryGroups.has(key)) memoryGroups.set(key, { title, products: [] });
        memoryGroups.get(key)!.products.push(product);
    }
    const sortedMemoryGroups = [...memoryGroups.values()].sort((a, b) =>
        a.title.localeCompare(b.title, 'pt-BR', { numeric: true }));
    const hasMemory = sortedMemoryGroups.some(group => group.title);
    const copySku = async (sku: string) => {
        try {
            await navigator.clipboard.writeText(sku);
            toast.success(`SKU ${sku} copiado`);
        } catch {
            toast.error(`Não foi possível copiar o SKU ${sku}`);
        }
    };

    return <div className="self-start overflow-hidden rounded-xl border border-violet-200 bg-white shadow-sm">
        <ProductCard key={familyProduct.id} product={familyProduct}
            onEdit={onEditProduct}
            onDelete={onDeleteProduct}
            forceDetailsExpanded={selectionMode}
            priceVariants={variants}
            tiktokProductLink={tiktokProductLinks[familyProduct.id] || null}
            familyStockSummary={<div className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800" aria-label="Estoque disponível para venda">
                {/* family-card-stock-actions-v1: cada cor tem "+ peças" (abre a Entrada com a variação fixa) e a familia tem "Nova variação". */}
                <p className="font-semibold">Disponível para vender: {variants.reduce((total, product) => total + Math.max(0, Number(product.stock_quantity) || 0), 0)} un.</p>
                {sortedMemoryGroups.map(memoryGroup => {
                    if (!memoryGroup.products.length) return null;
                    const specs = getProductVariationSpecs(memoryGroup.products[0]);
                    return <div key={memoryGroup.title} className="mt-2">
                        {memoryGroup.title && <p className="font-medium">{[specs.ram, specs.storage].filter(Boolean).join('/')}</p>}
                        <ul className="mt-1 space-y-1">
                            {[...memoryGroup.products].sort((a, b) => label(a).localeCompare(label(b), 'pt-BR')).map(product => {
                                const stock = Math.max(0, Number(product.stock_quantity) || 0);
                                return <li key={product.id} className="flex items-center justify-between gap-2">
                                    <span className={stock > 0 ? '' : 'text-slate-400'}>{label(product)} <ProductConditionBadge product={product} /> ({stock} un.)</span>
                                    <span className="flex shrink-0 items-center gap-1">
                                    <button type="button"
                                        onClick={(event) => { event.stopPropagation(); navigate(entryAddUnitsPath(product.id)!); }}
                                        title={`Incluir mais peças de ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''}`}
                                        aria-label={`Incluir mais peças de ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''}`}
                                        className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-emerald-300 bg-white px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100">
                                        <Plus size={11} /> peças
                                    </button>
                                    <button type="button"
                                        onClick={(event) => { event.stopPropagation(); setLabelProduct(product); }}
                                        title={`Imprimir etiqueta de ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''} · ${product.sku || product.id}`}
                                        aria-label={`Etiqueta de ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''} · ${product.sku || product.id}`}
                                        className="inline-flex shrink-0 items-center rounded-md border border-slate-300 bg-white p-1 text-slate-600 hover:bg-blue-50 hover:text-blue-700">
                                        <Printer size={12} />
                                    </button>
                                    </span>
                                </li>;
                            })}
                        </ul>
                    </div>;
                })}
                {onAddVariation && group.parent && Number(group.parent.is_parent) === 1 && <button type="button"
                    onClick={(event) => { event.stopPropagation(); onAddVariation(group.parent!); }}
                    aria-label={`Cadastrar nova variação de ${familyProduct.name}`}
                    className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-md border border-violet-300 bg-white px-2 py-1.5 text-xs font-semibold text-violet-800 hover:bg-violet-50">
                    <Plus size={13} /> Nova variação (cor/memória)
                </button>}
            </div>}
            familyVariants={<div className="mt-2 space-y-2 rounded-lg border border-violet-200 bg-violet-50/40 p-2" aria-label="SKUs da família">
                <p className="text-xs font-semibold text-violet-700">{variants.length} variações · Estoque da família: {group.totalStock} un.</p>
                {!group.parent && <p className="text-xs text-amber-700">Família sem pai vinculado</p>}
                {group.parent?.sku && <button type="button" onClick={(event) => { event.stopPropagation(); void copySku(group.parent!.sku); }}
                    title={`Copiar SKU do pai: ${group.parent.sku}`} aria-label={`Copiar SKU do pai ${group.parent.sku}`}
                    className="inline-flex items-center gap-1 rounded px-1 font-mono text-[11px] text-violet-800 hover:bg-violet-100 hover:underline">
                    Pai: {group.parent.sku} <Copy size={11} />
                </button>}
                {sortedMemoryGroups.map(memoryGroup => <div key={memoryGroup.title} className="space-y-1.5">
                {hasMemory && <p className="text-xs font-semibold text-slate-700">{memoryGroup.title || 'Memória não informada'}</p>}
                <div className="flex flex-wrap gap-1.5">{[...memoryGroup.products].sort((a, b) => label(a).localeCompare(label(b), 'pt-BR')).map(product => <div key={product.id}
                    className={`rounded-md border px-2 py-1 text-xs ${selected.id === product.id ? 'border-blue-500 bg-blue-50 text-blue-800' : 'border-slate-200 bg-white text-slate-700'}`}>
                    {selectionMode && <input type="checkbox" checked={selectedIds.has(product.id)} onChange={() => onToggleSelect?.(product)}
                        aria-label={`Selecionar SKU ${product.sku || product.name}`} className="mr-1 h-3.5 w-3.5 rounded" />}
                    <button type="button" onClick={(event) => { event.stopPropagation(); setSelectedId(product.id); }} aria-pressed={selected.id === product.id}
                        className="font-semibold hover:underline" aria-label={`Selecionar variação ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''}`}>
                        {label(product)}
                    </button>
                    {product.sku ? <button type="button" onClick={(event) => { event.stopPropagation(); void copySku(product.sku); }}
                        title={`Copiar SKU ${product.sku}`} aria-label={`Copiar SKU da variação ${product.sku}`}
                        className="ml-1 inline-flex items-center gap-1 font-mono text-[10px] hover:underline">
                        {product.sku} <Copy size={10} />
                    </button> : <span className="ml-1 font-mono text-[10px]">Sem SKU</span>}
                    <span className="ml-1 text-[10px]">{Number(product.stock_quantity || 0)} un.</span>
                    {onEditProduct && <button type="button" onClick={(event) => { event.stopPropagation(); onEditProduct(product); }}
                        title={`Editar ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''} · ${product.sku || product.id}`}
                        aria-label={`Editar variação ${label(product)} · ${product.sku || product.id}`}
                        className="ml-1 inline-flex items-center rounded p-1 text-blue-600 hover:bg-blue-100">
                        <Pencil size={13} />
                    </button>}
                    <button type="button" onClick={(event) => { event.stopPropagation(); setLabelProduct(product); }}
                        title={`Imprimir etiqueta de ${label(product)}${memoryGroup.title ? ` · ${memoryGroup.title}` : ''} · ${product.sku || product.id}`}
                        aria-label={`Imprimir etiqueta da variação ${label(product)} · ${product.sku || product.id}`}
                        className="ml-0.5 inline-flex items-center rounded p-1 text-slate-500 hover:bg-blue-100 hover:text-blue-700">
                        <Printer size={13} />
                    </button>
                </div>)}</div>
                </div>)}
            </div>} />
        <LazyLabelPrintModal product={labelProduct} parent={group.parent} onClose={() => setLabelProduct(null)} />
    </div>;
}

/**
 * ProductList Component
 * Displays a responsive grid of products with loading and empty states
 */
export const ProductList: React.FC<ProductListProps> = ({
    products,
    groups,
    isLoading,
    onEditProduct,
    onDeleteProduct,
    selectionMode = false,
    selectedIds = new Set(),
    onToggleSelect,
    tiktokProductLinks = {},
    onAddVariation,
}) => {
    // Loading State: Show skeleton cards
    if (isLoading) {
        return (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                    <div key={i} className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                        {/* Skeleton Image */}
                        <div className="aspect-square bg-slate-200 animate-pulse" />

                        {/* Skeleton Content */}
                        <div className="p-4 space-y-3">
                            <div className="space-y-2">
                                <div className="h-5 bg-slate-200 rounded animate-pulse w-3/4" />
                                <div className="h-4 bg-slate-200 rounded animate-pulse w-1/2" />
                            </div>
                            <div className="h-6 bg-slate-200 rounded animate-pulse w-20" />
                            <div className="grid grid-cols-3 gap-2 pt-2">
                                <div className="h-10 bg-slate-200 rounded animate-pulse" />
                                <div className="h-10 bg-slate-200 rounded animate-pulse" />
                                <div className="h-10 bg-slate-200 rounded animate-pulse" />
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    // Empty State: No products found
    if ((groups ? groups.length : products.length) === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-16 px-4">
                <div className="w-20 h-20 rounded-full bg-slate-100 flex items-center justify-center mb-4">
                    <Package className="w-10 h-10 text-slate-400" />
                </div>
                <h3 className="text-lg font-semibold text-slate-900 mb-1">
                    Nenhum produto encontrado
                </h3>
                <p className="text-sm text-slate-500 text-center max-w-md">
                    Tente ajustar os filtros ou adicione novos produtos ao catálogo.
                </p>
            </div>
        );
    }

    // Products Grid
    return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {groups ? groups.map(group => group.isFamily
                ? <FamilyCard key={group.key} group={group} onEditProduct={onEditProduct} onDeleteProduct={onDeleteProduct}
                    selectionMode={selectionMode} selectedIds={selectedIds} onToggleSelect={onToggleSelect} tiktokProductLinks={tiktokProductLinks} onAddVariation={onAddVariation} />
                : <ProductCard key={group.key} product={group.representative} onEdit={onEditProduct} onDelete={onDeleteProduct}
                    selectionMode={selectionMode} isSelected={selectedIds.has(group.representative.id)} onToggleSelect={onToggleSelect}
                    tiktokProductLink={tiktokProductLinks[group.representative.id] || null} />) : products.map((product) => (
                <ProductCard
                    key={product.id}
                    product={product}
                    onEdit={onEditProduct}
                    onDelete={onDeleteProduct}
                    selectionMode={selectionMode}
                    isSelected={selectedIds.has(product.id)}
                    onToggleSelect={onToggleSelect}
                    tiktokProductLink={
                        tiktokProductLinks[product.id]
                        || (product.parent_id ? tiktokProductLinks[product.parent_id] : null)
                        || null
                    }
                />
            ))}
        </div>
    );
};
