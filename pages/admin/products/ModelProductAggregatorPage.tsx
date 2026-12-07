import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CopyPlus, ExternalLink, FileText, ImageOff, Loader2, MapPin, Pencil, Plus, Printer, RefreshCw } from 'lucide-react';
import { LazyLabelPrintModal } from '../../../components/products/LazyLabelPrintModal';
import { useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { modelService } from '../../../services/models';
import { categoryService } from '../../../services/categories';
import { vpsApiService } from '../../../services/vpsApiService';
import { vpsClient } from '../../../services/vpsClient';
import { unitService } from '../../../services/units';
import { isLocalCatalogPreviewRuntime } from '../../../services/localCatalogPreview';
import { stockLocationService } from '../../../services/stockLocationService';
import { aggregateModelProducts, getModelIdentifierSections } from '../../../services/modelProductAggregator.js';
import { getFamilyChildState } from '../../../services/productClonePrefill.js';
import { entryAddUnitsPath, entryNewVariationPath } from '../../../services/entryShortcuts.js';
import { familyWorkspacePath } from '../../../services/productFormDrafts';
import { isArchivedProductRecord } from '../../../utils/localProductVisibility';
import { PAYJOY_SALE_NOTE } from '../../../utils/saleInformation.js';
import { productImageList, resolveProductFamilyImages } from '../../../services/productFamilyImages.js';
import { ModelChannelsSummary, SkuChannelBadges, mergeChannels, useModelPublicationChannels } from '../../../components/products/ModelPublicationChannels';
import TikTokShopSyncModal from '../settings/components/TikTokShopSyncModal';
import { ProductConditionBadge } from '../../../components/catalog/ProductConditionBadge';
import { productCondition, productConditionLabel } from '../../../utils/productCondition.js';
import { ChannelFeesButton, SkuChannelPricing } from '../../../components/products/ChannelPricingPanel';
import { ModelVersionFinancials, useModelVersionGroups } from '../../../components/products/ModelVersionFinancials';
import { SkuVideoUpload } from '../../../components/products/SkuVideoUpload';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function ModelVariationImage({ products, color }: { products: any[]; color: string }) {
    const [failedSource, setFailedSource] = useState('');
    const candidates = products.map(product => product.raw || product);
    const representative = candidates.find(product => productImageList(product.images, product.image_url).length) || candidates[0];
    const source = resolveProductFamilyImages(representative, candidates, true)[0] || '';
    return (
        <div className="flex h-44 w-full shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-white p-2 sm:h-48 sm:w-40">
            {source && failedSource !== source ? (
                <img src={source} alt={`Imagem principal · ${color}`} loading="lazy" className="h-full w-full object-contain" onError={() => setFailedSource(source)} />
            ) : (
                <div className="flex flex-col items-center gap-2 text-sm text-slate-400"><ImageOff size={32} /><span>Sem imagem</span></div>
            )}
        </div>
    );
}

// model-channels-v1: ids de cadastro de um SKU (agrupado ou não).
function skuProductIds(product: any): string[] {
    const list = Array.isArray(product?.products) && product.products.length ? product.products : [product];
    return [...new Set(list.map((item: any) => String(item?.id || item?.raw?.id || '')).filter(Boolean))] as string[];
}

function money(cents: number): string {
    return currency.format(Number(cents || 0) / 100);
}

function statusLabel(status: string): string {
    const labels: Record<string, string> = {
        available: 'Disponível',
        reserved: 'Reservado',
        sold: 'Vendido',
        rma: 'RMA',
        hidden: 'Oculto / não localizado',
        written_off: 'Baixado (baixa administrativa)',
    };
    return labels[status] || status || '-';
}

function locationText(locations: any[]): string {
    const labels = new Map<string, number>();
    locations.forEach((location) => {
        const label = location.label || `${location.depositName || location.deposit_name || 'Deposito'} / ${location.locationName || location.location_name || 'Local'}`;
        labels.set(label, (labels.get(label) || 0) + Number(location.quantity || 0));
    });
    return [...labels.entries()]
        .map(([label, quantity]) => `${label}: ${quantity} un.`)
        .join(' | ') || '-';
}

function unitLocationText(unit: any): string {
    return unit.locationLabel || unit.locationId || unit.depositId || '-';
}

async function loadTableRows(tableName: string): Promise<any[]> {
    const allRows: any[] = [];
    const pageSize = 200;

    for (let offset = 0; ; offset += pageSize) {
        const data = await vpsClient.get<{ rows?: any[] }>(
            `/table-data/${encodeURIComponent(tableName)}?limit=${pageSize}&offset=${offset}`
        );
        const rows = Array.isArray(data.rows) ? data.rows : [];
        allRows.push(...rows);
        if (rows.length < pageSize) break;
    }

    return allRows;
}

export const ModelProductAggregatorPage: React.FC = () => {
    const { modelId } = useParams<{ modelId: string }>();
    const navigate = useNavigate();
    const [data, setData] = useState<any | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [showFinancials, setShowFinancials] = useState(false);
    const [showHidden, setShowHidden] = useState(false);
    const [visibilityUnit, setVisibilityUnit] = useState<any | null>(null);
    const [visibilityReason, setVisibilityReason] = useState('');
    const [savingVisibility, setSavingVisibility] = useState(false);
    const [openingParentForm, setOpeningParentForm] = useState(false);
    // family-page-v1: o painel do modelo e a pagina administrativa da familia (uma familia por modelo).
    const [familyParent, setFamilyParent] = useState<any | null>(null);
    // family-variant-label-v1: etiqueta de preço por SKU da família.
    const [labelProduct, setLabelProduct] = useState<any | null>(null);
    // model-stock-locations-v1: locais brutos por cadastro (mesma fonte do modal "Onde está no estoque" do card).
    const [stockRowsByProductId, setStockRowsByProductId] = useState<Record<string, any[]>>({});
    // model-version-financials-v1: custo e preço por versão vêm do grupo de preço (fonte única).
    const versionGroups = useModelVersionGroups(modelId);
    const addUnitsPath = (product: any) => {
        const id = product?.id || product?.raw?.id || product?.products?.[0]?.id || product?.products?.[0]?.raw?.id;
        // entrada-atalhos-v1: "Incluir peças" abre a Entrada com a variação fixa.
        return entryAddUnitsPath(id) || '';
    };
    const requestVisibility = (unit: any) => {
        setVisibilityUnit(unit);
        setVisibilityReason(unit.status === 'hidden' ? 'Aparelho localizado e conferido.' : 'Aparelho não localizado no estoque.');
    };
    const saveVisibility = async () => {
        if (!visibilityUnit || savingVisibility) return;
        setSavingVisibility(true);
        try {
            await unitService.setVisibility(visibilityUnit.id, visibilityUnit.status !== 'hidden', visibilityReason);
            toast.success(isLocalCatalogPreviewRuntime() ? 'Teste salvo somente nesta prévia local. O estoque real não foi alterado.' : visibilityUnit.status === 'hidden' ? 'Aparelho reativado.' : 'Aparelho ocultado e retirado da disponibilidade.');
            setVisibilityUnit(null);
            await load();
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Não foi possível alterar a visibilidade.');
        } finally { setSavingVisibility(false); }
    };

    const load = useCallback(async () => {
        if (!modelId) return;
        setIsLoading(true);
        try {
            const [model, products, sales, saleItems, customers, categories] = await Promise.all([
                modelService.getById(modelId),
                vpsApiService.getProducts({ model_id: modelId, status: 'all', limit: 500, noCache: true }),
                loadTableRows('sales'),
                loadTableRows('sale_items'),
                loadTableRows('customers'),
                categoryService.list(),
            ]);

            if (!model) throw new Error('Modelo nao encontrado.');
            const visibleProducts = (Array.isArray(products) ? products : [])
                .filter((product: any) => !isArchivedProductRecord(product));
            const parentRecord = visibleProducts.find((product: any) => Number(product.is_parent) === 1) || null;
            // family-page-v2: com familia, cadastro solto inativo (ex.: duplicado corrigido) nao aparece na pagina.
            const safeProducts = parentRecord
                ? visibleProducts.filter((product: any) => Number(product.is_parent) === 1 || product.parent_id || String(product.status || '') !== 'inactive')
                : visibleProducts;
            setFamilyParent(parentRecord);

            const allUnitLists = await Promise.all(
                safeProducts.map((product: any) => unitService.listByProduct(product.id).catch(() => []))
            );
            // variation-color-change-v1: variação inativa sem nenhum aparelho (ex.: a Preto duplicada inativada depois de
            // trocar a cor de outra variação) sai da página; com aparelho (vendido, histórico) continua aparecendo.
            const keepProduct = safeProducts.map((product: any, index: number) => !(
                product.parent_id && Number(product.is_parent) !== 1 && String(product.status || '') === 'inactive' && !(allUnitLists[index] || []).length
            ));
            const shownProducts = safeProducts.filter((_: any, index: number) => keepProduct[index]);
            const unitLists = allUnitLists.filter((_: any, index: number) => keepProduct[index]);
            const locationLists = await Promise.all(
                shownProducts.map((product: any) =>
                    stockLocationService.getProductStockDistribution(product.id).catch(() => [])
                )
            );

            const locationsByProductId = Object.fromEntries(
                shownProducts.map((product: any, index: number) => [product.id, locationLists[index] || []])
            );

            setStockRowsByProductId(locationsByProductId);
            setData(aggregateModelProducts({
                model,
                categoriesById: Object.fromEntries(categories.map((category) => [category.id, category])),
                products: shownProducts,
                units: unitLists.flat(),
                locationsByProductId,
                sales,
                saleItems,
                customers,
            }));
        } catch (error) {
            console.error(error);
            toast.error(error instanceof Error ? error.message : 'Erro ao carregar painel do modelo.');
        } finally {
            setIsLoading(false);
        }
    }, [modelId]);

    useEffect(() => {
        load();
    }, [load]);

    const allSkuGroups = useMemo(() => (data?.memoryGroups || []).flatMap((memoryGroup: any) =>
        memoryGroup.colors.flatMap((colorGroup: any) => colorGroup.skuGroups || colorGroup.products)), [data]);
    const parentId = familyParent?.id ? String(familyParent.id) : null;
    const channelProductIds = useMemo(() => [...allSkuGroups.flatMap(skuProductIds), ...(parentId ? [parentId] : [])], [allSkuGroups, parentId]);
    const channels = useModelPublicationChannels(channelProductIds, parentId);
    const [tiktokProductId, setTiktokProductId] = useState<string | null>(null);
    const mlManageUrl = (product: any) => `/admin/settings/mercado-livre?productId=${encodeURIComponent(skuProductIds(product)[0] || '')}&sku=${encodeURIComponent(product?.sku || '')}`;

    // product-financial-v1: um item por SKU com a origem do custo (cadastro, peças com IMEI ou herdado do pai).
    const financialSkus = useMemo(() => (data?.memoryGroups || []).flatMap((memoryGroup: any) =>
        memoryGroup.colors.flatMap((colorGroup: any) => (colorGroup.skuGroups || colorGroup.products).map((product: any) => {
            const ids = skuProductIds(product);
            const raw = product.raw || product.products?.[0]?.raw || product.products?.[0] || product;
            const units = (colorGroup.units || []).filter((unit: any) => ids.includes(String(unit.productId)));
            const custom = (() => { try { return typeof raw?.custom_fields === 'string' ? JSON.parse(raw.custom_fields) : (raw?.custom_fields || {}); } catch { return {}; } })();
            const unitCosts = units.filter((unit: any) => unit.status === 'available').map((unit: any) => Number(unit.costValue || 0)).filter((value: number) => value > 0);
            const registeredCost = Number(raw?.price_cost || 0);
            const costLock = units.length > 0 ? 'Aparelho com IMEI: o custo vem da compra de cada unidade (média móvel). Ajuste na peça.'
                : custom?.inherit_parent_cost === true ? 'Esta variação herda o custo do produto pai: altere no cadastro da família.' : null;
            // model-version-financials-v1: celular usa o custo da versão (média móvel, a mesma que a venda registra),
            // para o lucro por canal bater com o lucro por versão. Sem grupo, segue a regra anterior.
            const versionGroup = versionGroups.state.status === 'ready' && versionGroups.state.enabled
                ? versionGroups.state.groups.find((group: any) => (group.products || []).some((item: any) => ids.includes(String(item.id)))) : null;
            const versionCost = versionGroup ? (versionGroup.moving_average_cost ?? versionGroup.cost_average_in_stock ?? null) : null;
            const costCents = versionCost !== null ? Number(versionCost)
                : units.length > 0 && unitCosts.length ? Math.round(unitCosts.reduce((a: number, b: number) => a + b, 0) / unitCosts.length) : registeredCost;
            return {
                key: `${memoryGroup.key}-${colorGroup.key}-${product.key || product.id}`,
                productId: ids[0],
                product: raw,
                label: [memoryGroup.label, colorGroup.color, productCondition(raw) !== 'new' ? productConditionLabel(productCondition(raw)) : ''].filter(Boolean).join(' · '),
                costCents,
                registeredCostCents: Number.isFinite(Number(raw?.price_cost)) && raw?.price_cost !== null && raw?.price_cost !== undefined ? Number(raw.price_cost) : null,
                costSource: versionCost !== null ? (versionGroup?.moving_average_cost != null ? 'custo médio móvel da versão' : 'custo médio da versão em estoque') : units.length > 0 ? 'média do custo das peças disponíveis' : 'custo do cadastro',
                costLock,
                inventoryUrl: ids[0] ? `/admin/products/${encodeURIComponent(ids[0])}?tab=inventory` : '',
            };
        }).filter((sku: any) => sku.productId))), [data, versionGroups.state]);

    const modelName = useMemo(() => String(data?.model?.name || 'Modelo'), [data]);
    const memoryGroups = useMemo(() => [...(data?.memoryGroups || [])].sort((a, b) =>
        Number(a.isIncomplete) - Number(b.isIncomplete)
        || `${a.ram} ${a.storage}`.localeCompare(`${b.ram} ${b.storage}`, 'pt-BR', { numeric: true })), [data]);
    const copySku = async (sku: string) => {
        try {
            await navigator.clipboard.writeText(sku);
            toast.success(`SKU ${sku} copiado`);
        } catch {
            toast.error('Não foi possível copiar o SKU.');
        }
    };
    const openParentForm = async () => {
        if (!modelId || !data?.model || openingParentForm) return;
        setOpeningParentForm(true);
        try {
            // Recheck before opening a new registration: another operator may have created the parent.
            navigate(familyWorkspacePath(modelId));
        } catch (error) {
            toast.error(error instanceof Error ? error.message : 'Não foi possível abrir o cadastro do pai.');
        } finally {
            setOpeningParentForm(false);
        }
    };

    return (
        <div className="space-y-6 print:bg-white">
            <div className="flex items-start justify-between gap-4 print:hidden">
                <div className="flex items-start gap-3">
                    <button
                        type="button"
                        onClick={() => navigate('/admin/products')}
                        className="mt-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                        title="Voltar para produtos"
                    >
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                    <div>
                        <h1 className="text-3xl font-bold text-slate-900">Página do Produto</h1>
                        <p className="mt-1 text-sm text-slate-500">{modelName}</p>
                    </div>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                    {familyParent && <button type="button"
                        onClick={() => {
                            // Pai sem model_id (importado do Bling) segue no cadastro antigo até a etapa 6.
                            const entryPath = entryNewVariationPath(familyParent);
                            if (entryPath) navigate(entryPath);
                            else navigate('/admin/products/new', { state: getFamilyChildState(familyParent) });
                        }}
                        className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-700">
                        <Plus className="h-4 w-4" />
                        Nova variação (cor/memória)
                    </button>}
                    {data?.parentProducts?.[0]?.editUrl && <button type="button"
                        onClick={() => navigate(data.parentProducts[0].editUrl)}
                        className="inline-flex items-center gap-2 rounded-lg border border-violet-200 bg-white px-3 py-2 text-sm font-semibold text-violet-800 hover:bg-violet-50">
                        <Pencil className="h-4 w-4" />
                        Editar dados da família
                    </button>}
                    <ChannelFeesButton />
                    <button
                        type="button"
                        onClick={load}
                        disabled={isLoading}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                        <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
                        Atualizar
                    </button>
                    <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                    >
                        <FileText className="h-4 w-4" />
                        Imprimir PDF
                    </button>
                </div>
            </div>

            {isLoading && !data && (
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-6 text-slate-500">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    Carregando painel do modelo...
                </div>
            )}

            {data && (
                <>
                    {!data.parentProducts?.length && (
                        <section className="rounded-xl border border-blue-200 bg-blue-50 p-4 print:hidden">
                            <h2 className="font-semibold text-blue-950">Este modelo ainda não tem produto pai</h2>
                            <p className="mt-1 text-sm text-blue-800">Crie a família do {modelName} para cadastrar a imagem principal e organizar as variações de memória e cor. O cadastro abrirá com este modelo selecionado.</p>
                            <button type="button" onClick={() => void openParentForm()} disabled={openingParentForm} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                                {openingParentForm ? <Loader2 className="h-4 w-4 animate-spin" /> : <CopyPlus className="h-4 w-4" />}
                                Criar produto pai e variações
                            </button>
                        </section>
                    )}
                    {data.parentProducts?.length > 0 && (
                        <details className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-900">
                            <summary className="cursor-pointer font-semibold">Cadastros de família vinculados ao modelo ({data.parentProducts.length})</summary>
                            <p className="mt-2 text-xs text-blue-700">O estoque pertence às variações abaixo. Cada SKU de pai abre seu próprio cadastro.</p>
                            <div className="mt-3 space-y-2">
                            {data.parentProducts.map((parent: any) => (
                                <div key={parent.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-white p-3">
                                    <span className="font-semibold">{parent.name}</span>
                                    <div className="flex items-center gap-3">
                                    <button type="button" onClick={() => copySku(parent.sku)} className="font-mono underline" title="Copiar SKU do pai">{parent.sku}</button>
                                    <button type="button" onClick={() => navigate(parent.editUrl)} className="font-semibold text-blue-700 hover:underline">Editar produto pai</button>
                                    </div>
                                </div>
                            ))}
                            </div>
                        </details>
                    )}
                    <section className="grid gap-3 sm:grid-cols-3">
                        <SummaryCard label="Estoque atual" value={`${data.totals.availableCount} un.`} />
                        <SummaryCard label="Vendidos" value={`${data.totals.soldCount} un.`} />
                        <button type="button" aria-pressed={showHidden} onClick={() => setShowHidden(!showHidden)} className={`rounded-xl border p-4 text-left print:hidden ${showHidden ? 'border-blue-400 bg-blue-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                            <span className="block text-sm font-semibold text-slate-600">Ocultos / não localizados</span>
                            <span className="mt-1 block text-xl font-bold text-slate-900">{memoryGroups.reduce((sum, group) => sum + group.colors.reduce((count: number, color: any) => count + getModelIdentifierSections(color).hidden.length, 0), 0)} un.</span>
                            <span className="mt-2 block text-sm font-semibold text-blue-700">{showHidden ? 'Fechar lista de ocultos' : 'Mostrar aparelhos ocultos'}</span>
                        </button>
                    </section>
                    <ModelChannelsSummary
                        skuCount={allSkuGroups.length}
                        groups={allSkuGroups.map((product: any) => mergeChannels(skuProductIds(product), channels.byProductId))}
                        loading={channels.loading}
                        failed={channels.failed}
                        onReload={channels.reload}
                        parentChannels={parentId ? channels.byProductId[parentId] || null : null}
                        onParentTikTok={() => setTiktokProductId(parentId)}
                        parentMlManageUrl={familyParent ? mlManageUrl(familyParent) : undefined}
                    />
                    <ModelStockLocations memoryGroups={memoryGroups} rowsByProductId={stockRowsByProductId} />
                    {showHidden && <p className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 print:hidden">Os aparelhos ocultos aparecem abaixo, em suas respectivas memórias e cores. Use Reativar quando o aparelho for localizado. Se o total for zero, não há aparelhos ocultos neste modelo.</p>}
                    <details className="rounded-xl border border-slate-200 bg-white p-4 print:hidden">
                        <summary className="cursor-pointer text-sm font-semibold text-slate-700">Resumo financeiro do modelo</summary>
                        <p className="mt-2 text-xs text-slate-500">Valores calculados a partir dos custos e das vendas registrados no sistema.</p>
                        <section className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <SummaryCard label="Valor em estoque" value={money(data.totals.stockCostValue)} />
                        {/* model-version-financials-v1: média geral só faz sentido com uma versão; com várias, cada versão tem a sua abaixo. */}
                        <SummaryCard label="Custo médio em estoque" value={(versionGroups.state.status === 'ready' && versionGroups.state.enabled ? versionGroups.state.groups.length : data.memoryGroups.length) > 1 ? 'Ver por versão ↓' : money(data.totals.averageStockCost)} />
                        <SummaryCard label="Valor investido" value={money(data.totals.investedValue)} />
                        <SummaryCard label="Valor já retornado" value={money(data.totals.returnedValue)} />
                        </section>
                        <ModelVersionFinancials modelId={String(modelId || '')} modelName={modelName} memoryGroups={data.memoryGroups}
                            groupsState={versionGroups.state} onReloadGroups={versionGroups.reload} onSaved={() => void load()} />
                        {/* product-financial-v1: custo (fonte única: custo do cadastro / custo das peças) e preço/lucro por canal, por SKU. */}
                        <section className="mt-5 space-y-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <h3 className="text-sm font-semibold text-slate-800">Custo, preço e lucro por canal</h3>
                                <p className="text-xs text-slate-500">Custo e preços são os mesmos do cadastro e dos anúncios — editar aqui altera a origem.</p>
                            </div>
                            {financialSkus.map((sku: any) => <SkuChannelPricing key={sku.key} {...sku} onCostSaved={() => void load()} />)}
                        </section>
                    </details>

                    <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                        <nav aria-label="Memórias do modelo" className="flex flex-wrap gap-2">
                            {memoryGroups.map((group: any, index: number) => <a key={group.key}
                                href={`#model-memory-${index}`} className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-100">
                                {group.label} <span className="ml-1 text-xs font-normal">· {group.availableCount} un.</span>
                            </a>)}
                        </nav>
                        <label className="flex items-center gap-2 text-sm text-slate-600">
                            <input type="checkbox" checked={showFinancials} onChange={event => setShowFinancials(event.target.checked)} />
                            Mostrar custos nas variações
                        </label>
                    </div>

                    <section className="space-y-4">
                        {memoryGroups.map((memoryGroup: any, index: number) => (
                            <article id={`model-memory-${index}`} key={memoryGroup.key} className="scroll-mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:border-slate-300 print:shadow-none">
                                <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 lg:flex-row lg:items-start lg:justify-between">
                                    <div>
                                        <h2 className="text-lg font-bold text-slate-900">
                                            {memoryGroup.label}
                                        </h2>
                                        {memoryGroup.isIncomplete && (
                                            <p className="mt-1 text-sm font-semibold text-amber-700">
                                                Campos obrigatórios não preenchidos: {memoryGroup.missingFields.map((field: string) => ({ ram: 'RAM', storage: 'armazenamento', color: 'cor' }[field] || field)).join(', ')}
                                            </p>
                                        )}
                                    </div>
                                    {data.memoryGroups.length > 1 && <div className="grid grid-cols-2 gap-2 text-sm">
                                        <Metric label="Estoque" value={`${memoryGroup.availableCount} un.`} />
                                        <Metric label="Vendidos" value={`${memoryGroup.soldCount} un.`} />
                                    </div>}
                                </div>

                                <div className="mt-4 space-y-5">
                                            {memoryGroup.colors.map((colorGroup: any) => (
                                                <section key={colorGroup.key} aria-label={`Variação ${colorGroup.color}`} className="min-w-0 overflow-hidden rounded-xl border border-slate-200">
                                                    <div className="flex flex-col gap-5 p-4 sm:flex-row">
                                                        <ModelVariationImage products={colorGroup.products} color={colorGroup.color} />
                                                        <div className="min-w-0 flex-1 space-y-4">
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <h3 className="text-base font-bold text-slate-900">{colorGroup.color}</h3>
                                                            {(colorGroup.skuGroups || colorGroup.products).slice(0, 1).map((product: any) => addUnitsPath(product) && <button key="add-units" type="button"
                                                                onClick={() => navigate(addUnitsPath(product))}
                                                                aria-label={`Incluir peças em ${memoryGroup.label} ${colorGroup.color}`}
                                                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 print:hidden">
                                                                <Plus className="h-4 w-4" /> Incluir peças
                                                            </button>)}
                                                        </div>
                                                        <div className="grid gap-4 text-sm sm:grid-cols-2 xl:grid-cols-3">
                                                        <div className="min-w-0">
                                                            <p className="mb-1 text-xs font-semibold uppercase text-slate-400">SKU</p>
                                                            <div className="space-y-1">
                                                                {(colorGroup.skuGroups || colorGroup.products).map((product: any) => (
                                                                    <div key={product.key || product.id} className="font-mono text-xs text-slate-700">
                                                                        {product.sku ? <button type="button" onClick={() => copySku(product.sku)} className="text-blue-700 hover:underline" title="Copiar SKU">{product.sku}</button> : '-'}
                                                                        {' '}<ProductConditionBadge product={product.raw || product.products?.[0]?.raw || product} />
                                                                        {product.duplicateCount > 1 && (
                                                                            <span className="font-sans text-amber-600"> ({product.duplicateCount} cadastros)</span>
                                                                        )}
                                                                        {product.hasStockDivergence && (
                                                                            <span className="block font-sans text-[11px] font-semibold text-amber-700">
                                                                                Divergencia: {product.registeredCount} IMEIs cadastrados, {product.locationCount} em locais
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                        <div>
                                                            <p className="mb-1 text-xs font-semibold uppercase text-slate-400">Estoque</p>
                                                            <p className="font-bold text-slate-900">{colorGroup.availableCount} un.</p>
                                                            <details className="mt-2 max-w-56 text-left text-xs text-slate-600">
                                                                <summary className="cursor-pointer text-emerald-700">Locais de estoque</summary>
                                                                <p className="mt-1 leading-5">{locationText(colorGroup.locations)}</p>
                                                            </details>
                                                            {colorGroup.stockDivergences?.length > 0 && <p className="mt-2 max-w-56 text-left text-xs font-semibold text-amber-700">Conferir locais: quantidades e IMEIs divergem.</p>}
                                                        </div>
                                                        <div><p className="mb-1 text-xs font-semibold uppercase text-slate-400">Vendidos</p><p>{colorGroup.soldCount} un.</p></div>
                                                        {showFinancials && <div><p className="mb-1 text-xs font-semibold uppercase text-slate-400">Valor estoque</p><p className="font-semibold text-slate-900">{money(colorGroup.stockCostValue)}</p></div>}
                                                        {showFinancials && <div><p className="mb-1 text-xs font-semibold uppercase text-slate-400">Custo médio</p><p className="font-semibold text-slate-900">{money(colorGroup.averageStockCost)}</p></div>}
                                                        </div>
                                                            <div className="space-y-2 print:hidden">
                                                                {(colorGroup.skuGroups || colorGroup.products).map((product: any) => (
                                                                    <div key={product.key || product.id} className="space-y-1.5">
                                                                    <ProductActions
                                                                        product={product}
                                                                        onNavigate={navigate}
                                                                        onPrintLabel={() => setLabelProduct(product.raw || product.products?.[0]?.raw || null)}
                                                                    />
                                                                    <SkuChannelBadges
                                                                        channels={mergeChannels(skuProductIds(product), channels.byProductId)}
                                                                        loading={channels.loading}
                                                                        mlManageUrl={mlManageUrl(product)}
                                                                        onTikTok={() => setTiktokProductId(skuProductIds(product)[0] || null)}
                                                                    />
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    </div>
                                                        <div className="min-w-0 bg-emerald-50/40 px-3 py-3">
                                                            <IdentifierTable title="Disponíveis em estoque" records={getModelIdentifierSections(colorGroup).available} colorGroup={colorGroup} onNavigate={navigate} onVisibility={requestVisibility} tone="stock" />
                                                            {showHidden && getModelIdentifierSections(colorGroup).hidden.length > 0 && <IdentifierTable title="Ocultos / não localizados" records={getModelIdentifierSections(colorGroup).hidden} colorGroup={colorGroup} onNavigate={navigate} onVisibility={requestVisibility} tone="hidden" />}
                                                            {getModelIdentifierSections(colorGroup).other.length > 0 && <IdentifierTable title="Reservados / assistência / outras situações" records={getModelIdentifierSections(colorGroup).other} colorGroup={colorGroup} onNavigate={navigate} tone="other" />}
                                                            {getModelIdentifierSections(colorGroup).unconfirmed.length > 0 && <IdentifierTable title="IMEIs do cadastro sem situação confirmada" records={getModelIdentifierSections(colorGroup).unconfirmed} colorGroup={colorGroup} onNavigate={navigate} tone="unknown" />}
                                                        </div>
                                                    {colorGroup.units.filter((unit: any) => unit.status === 'sold').length > 0 && (
                                                        <div className="min-w-0 bg-slate-50/70 px-3 py-3">
                                                                <details>
                                                                    <summary className="cursor-pointer text-sm font-semibold text-slate-700">
                                                                        Vendidos — fora do estoque ({colorGroup.units.filter((unit: any) => unit.status === 'sold').length})
                                                                    </summary>
                                                                    <div className="mt-3 overflow-x-auto">
                                                                        <table className="min-w-full text-left text-xs">
                                                                            <thead className="text-slate-500">
                                                                                <tr>
                                                                                    <th className="px-2 py-2">SKU</th>
                                                                                    <th className="px-2 py-2">IMEI 1</th>
                                                                                    <th className="px-2 py-2">IMEI 2</th>
                                                                                    <th className="px-2 py-2">Serial</th>
                                                                                    <th className="px-2 py-2">Pedido</th>
                                                                                    <th className="px-2 py-2">Cliente</th>
                                                                                    <th className="px-2 py-2">Venda</th>
                                                                                    <th className="px-2 py-2">Custo</th>
                                                                                    <th className="px-2 py-2">Lucro</th>
                                                                                </tr>
                                                                            </thead>
                                                                            <tbody className="divide-y divide-slate-100 bg-white">
                                                                                {colorGroup.units.filter((unit: any) => unit.status === 'sold').map((unit: any) => {
                                                                                    const product = colorGroup.products.find((item: any) => item.id === unit.productId);
                                                                                    return (
                                                                                        <tr key={unit.id}>
                                                                                            <td className="px-2 py-2 font-semibold text-slate-700">{product?.sku || '-'}</td>
                                                                                            <td className="px-2 py-2 font-mono">{unit.imei1 || '-'}</td>
                                                                                            <td className="px-2 py-2 font-mono">{unit.imei2 || '-'}</td>
                                                                                            <td className="px-2 py-2 font-mono">{unit.serial || '-'}</td>
                                                                                            <td className="px-2 py-2">
                                                                                                {unit.orderUrl || unit.saleUrl ? (
                                                                                                    <a
                                                                                                        href={unit.saleUrl || unit.orderUrl}
                                                                                                        className="font-semibold text-blue-700 hover:text-blue-900"
                                                                                                    >
                                                                                                        {unit.orderNumber || 'Abrir venda'}
                                                                                                    </a>
                                                                                                ) : (
                                                                                                    unit.orderNumber || '-'
                                                                                                )}
                                                                                                {unit.payJoy && <span className="mt-1 block w-fit rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{PAYJOY_SALE_NOTE}</span>}
                                                                                            </td>
                                                                                            <td className="px-2 py-2">{unit.customerName || '-'}</td>
                                                                                            <td className="px-2 py-2">
                                                                                                {unit.returnedValue ? money(unit.returnedValue) : '-'}
                                                                                                {unit.returnedValueEstimated ? <span className="ml-1 text-amber-600">(estimado)</span> : null}
                                                                                            </td>
                                                                                            <td className="px-2 py-2">{money(unit.costValue)}</td>
                                                                                            <td className={`px-2 py-2 font-semibold ${unit.profitValue >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                                                                                                {unit.returnedValue ? money(unit.profitValue) : '-'}
                                                                                            </td>
                                                                                        </tr>
                                                                                    );
                                                                                })}
                                                                            </tbody>
                                                                        </table>
                                                                    </div>
                                                                </details>
                                                        </div>
                                                    )}
                                                </section>
                                            ))}
                                </div>
                            </article>
                        ))}
                    </section>
                </>
            )}
            {visibilityUnit && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 print:hidden" role="dialog" aria-modal="true" aria-labelledby="unit-visibility-title">
                <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-6 shadow-xl">
                    <h2 id="unit-visibility-title" className="text-lg font-bold">{visibilityUnit.status === 'hidden' ? 'Reativar aparelho' : 'Ocultar aparelho não localizado'}</h2>
                    {isLocalCatalogPreviewRuntime() && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Prévia local: esta ação será salva apenas para teste neste computador. O site publicado, o PDV e o estoque real não serão alterados.</p>}
                    <p className="font-mono text-sm">IMEI: {visibilityUnit.imei1 || visibilityUnit.imei2 || visibilityUnit.serial || visibilityUnit.id}</p>
                    <p className="text-sm text-slate-600">{visibilityUnit.status === 'hidden' ? 'O aparelho voltará à disponibilidade para venda. Confirme que ele foi localizado.' : 'Este aparelho sairá da disponibilidade do site, do PDV e da lista principal. O registro será preservado na lista de ocultos, sem registrar uma venda.'}</p>
                    <label className="block text-sm font-semibold">Motivo<textarea value={visibilityReason} onChange={event => setVisibilityReason(event.target.value)} maxLength={500} className="mt-2 w-full rounded-lg border border-slate-300 p-3" /></label>
                    <div className="flex justify-end gap-3">
                        <button type="button" disabled={savingVisibility} onClick={() => setVisibilityUnit(null)} className="rounded-lg border px-4 py-2">Cancelar</button>
                        <button type="button" disabled={savingVisibility || visibilityReason.trim().length < 3} onClick={saveVisibility} className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-50">{savingVisibility ? 'Salvando...' : visibilityUnit.status === 'hidden' ? 'Reativar aparelho' : 'Ocultar aparelho'}</button>
                    </div>
                </div>
            </div>}
            <LazyLabelPrintModal product={labelProduct} parent={familyParent} onClose={() => setLabelProduct(null)} />
            {tiktokProductId && <TikTokShopSyncModal productId={tiktokProductId} onClose={() => setTiktokProductId(null)} onSuccess={() => channels.reload()} />}
        </div>
    );
};

const SummaryCard: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm print:border-slate-300 print:shadow-none">
        <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
        <p className="mt-1 text-xl font-bold text-slate-900">{value}</p>
    </div>
);

const IdentifierTable: React.FC<{ title: string; records: any[]; colorGroup: any; onNavigate: (path: string) => void; onVisibility?: (unit: any) => void; tone: 'stock' | 'other' | 'unknown' | 'hidden' }> = ({ title, records, colorGroup, onNavigate, onVisibility, tone }) => (
    <details open={tone === 'stock' || tone === 'hidden'} className={`mt-2 rounded-lg border p-3 ${tone === 'stock' ? 'border-emerald-200 bg-white' : 'border-amber-200 bg-amber-50'}`}>
        <summary className={`cursor-pointer text-sm font-semibold ${tone === 'stock' ? 'text-emerald-800' : 'text-amber-800'}`}>{title} · {colorGroup.color} ({records.length})</summary>
        {tone === 'unknown' && <p className="mt-2 text-xs text-amber-800">O IMEI está salvo na ficha, mas não há uma unidade correspondente com status confirmado. Ele não é apresentado como disponível nem vendido.</p>}
        {records.length === 0 ? <p className="mt-2 text-xs text-slate-500">Nenhum aparelho com IMEI/serial identificado como disponível.{colorGroup.availableCount > 0 && ' Há saldo de estoque sem identificação individual nesta lista.'}</p> :
            <div className="mt-3 overflow-x-auto">
                <table className="min-w-full text-left text-xs">
                    <thead className="text-slate-500"><tr>{['SKU', 'IMEI 1', 'IMEI 2', 'Serial', 'Situação', 'Local'].map(label => <th key={label} className="px-2 py-2">{label}</th>)}<th className="px-2 py-2 print:hidden">Cadastro</th></tr></thead>
                    <tbody className="divide-y divide-slate-100">{records.map(record => {
                        const product = colorGroup.products.find((item: any) => item.id === record.productId);
                        return <tr key={record.id || record.productId}>
                            <td className="px-2 py-2 font-semibold">{record.sku || product?.sku || '-'}</td>
                            <td className="px-2 py-2 font-mono">{record.imei1 || '-'}</td>
                            <td className="px-2 py-2 font-mono">{record.imei2 || '-'}</td>
                            <td className="px-2 py-2 font-mono">{record.serial || '-'}</td>
                            <td className="px-2 py-2 font-semibold">{tone === 'unknown' ? 'A conferir' : statusLabel(record.status)}</td>
                            <td className="px-2 py-2">{tone === 'unknown' ? '-' : unitLocationText(record)}</td>
                            <td className="px-2 py-2 print:hidden"><div className="flex flex-wrap gap-3">{(record.editUrl || product?.editUrl) && <button type="button" onClick={() => onNavigate(record.editUrl || product.editUrl)} className="font-semibold text-blue-700 hover:underline">Abrir cadastro</button>}
                                {onVisibility && !record.isProductSpecsUnit && ['available', 'hidden'].includes(record.status) && <button type="button" onClick={() => onVisibility(record)} className="font-semibold text-amber-800 hover:underline">{record.status === 'hidden' ? 'Reativar' : 'Ocultar'}</button>}
                            </div></td>
                        </tr>;
                    })}</tbody>
                </table>
            </div>}
    </details>
);

const Metric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div className="rounded-lg bg-slate-50 px-3 py-2 print:bg-white">
        <p className="text-[10px] font-bold uppercase text-slate-400">{label}</p>
        <p className="font-bold text-slate-800">{value}</p>
    </div>
);

// model-stock-locations-v1: "Onde está no estoque" por SKU, como no card do produto.
const ModelStockLocations: React.FC<{ memoryGroups: any[]; rowsByProductId: Record<string, any[]> }> = ({ memoryGroups, rowsByProductId }) => {
    const skus = memoryGroups.flatMap((memoryGroup: any) => memoryGroup.colors.flatMap((colorGroup: any) =>
        (colorGroup.skuGroups || colorGroup.products).map((product: any) => {
            const rows = skuProductIds(product).flatMap(id => rowsByProductId[id] || []).map((item: any) => ({
                id: String(item.id || `${item.deposit_id}-${item.location_id}`),
                depositName: item.deposit?.name || item.depositName || item.deposit_name || 'Depósito sem nome',
                locationName: item.location?.name || item.locationName || item.location_name || '-',
                locationCode: item.location?.code || item.locationCode || null,
                quantity: Number(item.quantity || 0),
                reserved: Number(item.reserved_quantity ?? item.reserved ?? 0),
            }));
            return { key: `${memoryGroup.key}-${colorGroup.key}-${product.key || product.id}`, label: `${memoryGroup.label} · ${colorGroup.color}`, sku: product.sku, rows };
        })));
    const total = skus.reduce((sum, sku) => sum + sku.rows.reduce((acc, row) => acc + row.quantity, 0), 0);
    const reserved = skus.reduce((sum, sku) => sum + sku.rows.reduce((acc, row) => acc + row.reserved, 0), 0);
    return (
        <details className="rounded-xl border border-emerald-200 bg-white p-4 print:hidden">
            <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm font-semibold text-emerald-800">
                <MapPin className="h-4 w-4" /> Onde está no estoque
                <span className="text-xs font-normal text-slate-500">· {Math.max(0, total - reserved)} disponível · {reserved} reservado · {total} total</span>
            </summary>
            <div className="mt-3 space-y-3">
                {skus.map(sku => (
                    <div key={sku.key} className="rounded-lg border border-slate-100">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
                            <div className="text-sm"><span className="font-semibold text-slate-800">{sku.label}</span> <span className="font-mono text-xs text-slate-500">{sku.sku || 'Sem SKU'}</span></div>
                            {sku.sku && <a href={`/admin/inventory/locations?search=${encodeURIComponent(sku.sku)}`} className="text-xs font-semibold text-emerald-700 hover:underline">Abrir Locais de Estoque</a>}
                        </div>
                        {sku.rows.length === 0 ? <p className="px-3 py-2 text-xs text-slate-500">Nenhum depósito/local cadastrado para este SKU.</p> : sku.rows.map(row => (
                            <div key={row.id} className="flex items-start justify-between gap-3 border-b border-slate-100 px-3 py-2 last:border-b-0">
                                <div className="min-w-0">
                                    <p className="truncate text-sm font-bold text-slate-900">{row.depositName}</p>
                                    <p className="truncate text-xs text-slate-500">Local: {row.locationName}{row.locationCode ? ` (${row.locationCode})` : ''}</p>
                                </div>
                                <div className="shrink-0 text-right">
                                    <p className="text-sm font-black text-emerald-700">{Math.max(0, row.quantity - row.reserved)} disp.</p>
                                    <p className="text-[11px] text-slate-500">{row.quantity} total</p>
                                    {row.reserved > 0 && <p className="text-[11px] text-amber-600">{row.reserved} reservado</p>}
                                </div>
                            </div>
                        ))}
                    </div>
                ))}
            </div>
        </details>
    );
};

// product-page-no-duplicate-v1: "Adicionar igual" saiu da Página do Produto — criava outro cadastro (SKU duplicado);
// mais unidades do mesmo produto entram por "Incluir peças".
const ProductActions: React.FC<{ product: any; onNavigate: (path: string) => void; onPrintLabel?: () => void }> = ({ product, onNavigate, onPrintLabel }) => (
    <div className="flex flex-wrap items-center gap-1.5">
        {product.duplicateCount > 1 && <span className="font-mono text-xs font-bold text-slate-700">{product.sku || 'Sem SKU'}</span>}
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white">
            <a
                href={product.publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                title={`Abre a pagina publica do SKU ${product.sku || 'produto'}`}
            >
                <ExternalLink className="h-3.5 w-3.5" />
                Site
            </a>
            <button
                type="button"
                onClick={() => onNavigate(product.editUrl)}
                className="inline-flex items-center gap-1 border-l border-slate-200 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                title={`Abre a edicao do SKU ${product.sku || 'produto'}`}
            >
                <Pencil className="h-3.5 w-3.5" />
                Editar
            </button>
            <button
                type="button"
                onClick={() => onNavigate(product.stockLocationUrl)}
                className="inline-flex items-center gap-1 border-l border-slate-200 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                title={`Abre os locais de estoque filtrados pelo SKU ${product.sku || 'produto'}`}
            >
                <MapPin className="h-3.5 w-3.5" />
                Estoque
            </button>
            {onPrintLabel && (product.raw || product.products?.[0]?.raw) && <button
                type="button"
                onClick={onPrintLabel}
                className="inline-flex items-center gap-1 border-l border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                title={`Imprimir etiqueta de preço do SKU ${product.sku || 'produto'}`}
            >
                <Printer className="h-3.5 w-3.5" />
                Etiqueta
            </button>}
            <SkuVideoUpload sku={product.sku} />
        </div>
    </div>
);
