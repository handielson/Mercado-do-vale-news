import React, { useState, useCallback, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Package, Share2, Images, ChevronDown, ChevronLeft, ChevronRight, RefreshCw, Video, CheckSquare, XSquare, Barcode, Store, Camera, LayoutGrid, List, ListTree, FileText } from 'lucide-react';
import { useProducts } from '../../../hooks/useProducts';
import { ProductFilters } from '../../../components/products/ProductFilters';
import { ProductList } from '../../../components/products/ProductList';
import { ProductFamilyList, type ProductFamilyGroup } from '../../../components/products/ProductFamilyList';
import { ProductCompactList } from '../../../components/products/ProductCompactList';
import { Product } from '../../../types/product';
import { ExportCatalogModal } from '../../../components/admin/ExportCatalogModal';
import { BulkActionBar } from '../../../components/products/BulkActionBar';
import { BulkCategoryModal } from '../../../components/products/BulkCategoryModal';
import { vpsApiService } from '../../../services/vpsApiService';
import { toast } from 'sonner';
import { buildProductVideoUrl } from '../../../utils/video-url';
import { buildProductFamilyGroups, paginateProductFamilyGroups } from '../../../utils/productFamilies.mjs';
import { getFamilyChildState } from '../../../services/productClonePrefill.js';
import { entryNewVariationPath } from '../../../services/entryShortcuts.js';
import { mercadoLivreService } from '../../../services/mercadoLivreService';
import { visibleProductsForStatusFilter } from '../../../utils/productArchive.mjs';
import {
    TIKTOK_PRODUCT_LINKS_UPDATED_EVENT,
    TIKTOK_PRODUCT_LINKS_UPDATED_STORAGE_KEY,
    tiktokShopService,
    type TikTokShopProductLink,
} from '../../../services/tiktokShopService';

/**
 * ProductListPage
 * Main page for product management - displays list with filters and actions.
 * Products are loaded instantly from localStorage cache and silently refreshed
 * in the background. A manual "Atualizar" button forces a fresh fetch.
 */
const productActionClass = 'inline-flex min-h-[44px] md:min-h-0 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-60';

type ProductViewMode = 'cards' | 'families' | 'compact';

export const ProductListPage: React.FC = () => {
    const navigate = useNavigate();
    const [isExportModalOpen, setIsExportModalOpen] = useState(false);
    const [isGeneratingVideos, setIsGeneratingVideos] = useState(false);

    // Bulk selection state
    const [selectionMode, setSelectionMode] = useState(false);
    const [showMoreActions, setShowMoreActions] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
    const [isBulkModalOpen, setIsBulkModalOpen] = useState(false);
    const [pageInput, setPageInput] = useState('1');
    const [tiktokProductLinks, setTikTokProductLinks] = useState<Record<string, TikTokShopProductLink>>({});
    const [mercadoLivreLinkedIds, setMercadoLivreLinkedIds] = useState<Set<string>>(new Set());
    const [updatingPrint3dFamilyIds, setUpdatingPrint3dFamilyIds] = useState<Set<string>>(new Set());
    const [viewMode, setViewMode] = useState<ProductViewMode>(() => {
        try {
            const stored = localStorage.getItem('admin_products_view_mode');
            if (stored === 'families' || stored === 'compact' || stored === 'cards') return stored;
            // Sem preferência salva: no celular começa na lista compacta.
            return typeof window !== 'undefined' && window.innerWidth < 768 ? 'compact' : 'cards';
        } catch {
            return 'cards';
        }
    });

    const {
        products,
        isLoading,
        isRefreshing,
        isRemoteSearching,
        error,
        handleFilterChange,
        deleteProduct,
        refresh,
        currentPage,
        setCurrentPage,
        itemsPerPage,
        setItemsPerPage,
        allFilteredProducts,
        familyFilteredProducts,
        allProducts,
        filters,
        cacheAge,
        channelLoading,
        channelError,
    } = useProducts();
    // product-archive-v1: o card da família só mostra variação arquivada no filtro "Arquivado".
    const familySourceProducts = useMemo(
        () => visibleProductsForStatusFilter(allProducts, filters.status === 'archived' ? 'archived' : 'all') as typeof allProducts,
        [allProducts, filters.status],
    );
    const familyGroups = useMemo(
        () => buildProductFamilyGroups(familyFilteredProducts, familySourceProducts) as ProductFamilyGroup[],
        [familyFilteredProducts, familySourceProducts],
    );
    const familyPagination = useMemo(
        () => paginateProductFamilyGroups(familyGroups, currentPage, itemsPerPage) as { currentPage: number; totalPages: number; groups: ProductFamilyGroup[] },
        [familyGroups, currentPage, itemsPerPage],
    );
    const totalPages = familyPagination.totalPages;
    const visibleFamilyGroups = familyPagination.groups;
    const searchPending = Boolean(filters.search.trim().length >= 2 && (isRemoteSearching || isRefreshing));
    const visibleProducts = visibleFamilyGroups.flatMap(group => group.selectionProducts);
    const visibleProductIdsKey = Array.from(new Set(
        visibleProducts.flatMap((product) => [product.id, product.parent_id].filter(Boolean) as string[]),
    )).sort().join(',');

    useEffect(() => {
        setPageInput(String(currentPage));
    }, [currentPage]);

    useEffect(() => {
        if (currentPage > totalPages) setCurrentPage(Math.max(1, totalPages));
    }, [currentPage, totalPages, setCurrentPage]);

    useEffect(() => {
        let cancelled = false;
        mercadoLivreService.getProductLinks()
            .then(({ items }) => {
                if (!cancelled) setMercadoLivreLinkedIds(new Set(items.map(item => item.product_id).filter(Boolean)));
            })
            .catch((cause) => {
                console.warn('[ProductListPage] Falha ao carregar vínculos do Mercado Livre:', cause);
                if (!cancelled) setMercadoLivreLinkedIds(new Set());
            });
        return () => { cancelled = true; };
    }, [isRefreshing]);

    useEffect(() => {
        let cancelled = false;
        const productIds = visibleProductIdsKey.split(',').filter(Boolean);
        if (productIds.length === 0) {
            setTikTokProductLinks({});
            return;
        }

        tiktokShopService.getProductLinks(productIds)
            .then(({ links }) => {
                if (cancelled) return;
                setTikTokProductLinks(Object.fromEntries(
                    links
                        .filter((link) => link.product_id && link.tiktok_product_id)
                        .map((link) => [link.product_id, link]),
                ));
            })
            .catch((error) => {
                console.warn('[ProductListPage] Falha ao carregar vinculos TikTok Shop:', error);
                if (!cancelled) setTikTokProductLinks({});
            });

        return () => {
            cancelled = true;
        };
    }, [visibleProductIdsKey]);

    const pendingTikTokProductIdsKey = Object.values(tiktokProductLinks)
        .filter((link) => String(link.status || '').toUpperCase() === 'PENDING')
        .map((link) => link.product_id)
        .filter(Boolean)
        .sort()
        .join(',');

    useEffect(() => {
        const productIds = pendingTikTokProductIdsKey.split(',').filter(Boolean);
        if (productIds.length === 0) return;
        let cancelled = false;

        const refreshPendingStatuses = async () => {
            const results = await Promise.allSettled(
                productIds.map((productId) => tiktokShopService.getProductStatus(productId)),
            );
            if (cancelled) return;
            const refreshed = results
                .filter((result): result is PromiseFulfilledResult<TikTokShopProductLink> => result.status === 'fulfilled')
                .map((result) => result.value);
            if (refreshed.length === 0) return;
            setTikTokProductLinks((current) => ({
                ...current,
                ...Object.fromEntries(refreshed.map((link) => [link.product_id, link])),
            }));
        };

        void refreshPendingStatuses();
        const intervalId = window.setInterval(() => void refreshPendingStatuses(), 10000);
        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
        };
    }, [pendingTikTokProductIdsKey]);

    useEffect(() => {
        const refreshTikTokLinks = () => {
            refresh();
        };
        const handleStorage = (event: StorageEvent) => {
            if (event.key === TIKTOK_PRODUCT_LINKS_UPDATED_STORAGE_KEY) refreshTikTokLinks();
        };

        window.addEventListener(TIKTOK_PRODUCT_LINKS_UPDATED_EVENT, refreshTikTokLinks);
        window.addEventListener('storage', handleStorage);
        return () => {
            window.removeEventListener(TIKTOK_PRODUCT_LINKS_UPDATED_EVENT, refreshTikTokLinks);
            window.removeEventListener('storage', handleStorage);
        };
    }, [refresh]);

    const handleRefresh = () => {
        refresh();
        const productIds = visibleProductIdsKey.split(',').filter(Boolean);
        if (productIds.length === 0) return;
        void tiktokShopService.getProductLinks(productIds).then(({ links }) => {
            setTikTokProductLinks(Object.fromEntries(
                links
                    .filter((link) => link.product_id && link.tiktok_product_id)
                    .map((link) => [link.product_id, link]),
            ));
        }).catch((error) => {
            console.warn('[ProductListPage] Falha ao atualizar vinculos TikTok Shop:', error);
        });
    };

    const goToPage = (nextPage: number) => {
        const safePage = Math.min(Math.max(1, nextPage), Math.max(1, totalPages));
        if (safePage === currentPage) return;

        setCurrentPage(safePage);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const goToTypedPage = () => {
        const requestedPage = Number.parseInt(pageInput, 10);
        if (!Number.isFinite(requestedPage)) {
            setPageInput(String(currentPage));
            return;
        }

        const safePage = Math.min(Math.max(1, requestedPage), Math.max(1, totalPages));
        goToPage(safePage);
        setPageInput(String(safePage));
    };

    const handleNewProduct = () => {
        navigate('/admin/products/new');
    };

    const handleEditProduct = (product: Product) => {
        if (selectionMode) return; // bloqueia navegação em modo seleção
        const slug = product.name 
            ? product.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)+/g, '')
            : 'produto';
        navigate(`/admin/products/${product.id}/${slug}`);
    };

    const handleToggleSelect = useCallback((product: Product) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(product.id)) next.delete(product.id);
            else next.add(product.id);
            return next;
        });
    }, []);

    const handleToggleFamily = useCallback((familyProducts: Product[], selected: boolean) => {
        setSelectedIds(previous => {
            const next = new Set(previous);
            familyProducts.forEach(product => selected ? next.add(product.id) : next.delete(product.id));
            return next;
        });
    }, []);

    const handleViewModeChange = (nextMode: ProductViewMode) => {
        setViewMode(nextMode);
        setCurrentPage(1);
        setPageInput('1');
        try { localStorage.setItem('admin_products_view_mode', nextMode); } catch { /* preferência opcional */ }
    };

    const handleAddVariation = (parent: Product) => {
        // entrada-atalhos-v1: com model_id abre a Entrada (Manual) no modelo; pai sem modelo (Bling) segue no cadastro antigo até a etapa 6.
        const entryPath = entryNewVariationPath(parent);
        if (entryPath) navigate(entryPath);
        else navigate('/admin/products/new', { state: getFamilyChildState(parent) });
    };

    const handleTogglePrint3dFamily = async (parent: Product, familyProducts: Product[], enabled: boolean) => {
        const uniqueProducts = Array.from(new Map(familyProducts.map(product => [product.id, product])).values());
        setUpdatingPrint3dFamilyIds(current => new Set(current).add(parent.id));
        try {
            const fullProducts = await Promise.all(uniqueProducts.map(product => vpsApiService.getProductById(product.id, true)));
            if (fullProducts.some(product => !product)) throw new Error('Não foi possível carregar todos os produtos da família.');

            const updates = await Promise.all(fullProducts.map(async (product, index) => ({
                index,
                ok: await vpsApiService.updateProduct(uniqueProducts[index].id, { ...product, is_print3d: enabled }),
            })));
            const failed = updates.filter(result => !result.ok);
            if (failed.length > 0) {
                const succeeded = updates.filter(result => result.ok);
                await Promise.allSettled(succeeded.map(({ index }) => vpsApiService.updateProduct(
                    uniqueProducts[index].id,
                    { ...fullProducts[index], is_print3d: Boolean(fullProducts[index]?.is_print3d) },
                )));
                throw new Error('A atualização não foi concluída e as alterações aplicadas foram revertidas.');
            }

            toast.success(enabled
                ? `Pai e ${Math.max(0, uniqueProducts.length - 1)} variação(ões) marcados como produtos 3D.`
                : `Marca de produto 3D removida do pai e das ${Math.max(0, uniqueProducts.length - 1)} variação(ões).`);
            await refresh();
        } catch (cause) {
            console.error('[ProductListPage] Falha ao atualizar família 3D:', cause);
            toast.error(cause instanceof Error ? cause.message : 'Não foi possível atualizar a família 3D.');
            await refresh();
        } finally {
            setUpdatingPrint3dFamilyIds(current => {
                const next = new Set(current);
                next.delete(parent.id);
                return next;
            });
        }
    };

    const handleExitSelection = () => {
        setSelectionMode(false);
        setSelectedIds(new Set());
    };

    const handleBulkSuccess = () => {
        handleExitSelection();
        refresh();
    };

    const handleDeleteProduct = async (product: Product) => {
        const confirmed = window.confirm(
            `Tem certeza que deseja excluir o produto "${product.name}"?\n\nEsta ação não pode ser desfeita.`
        );

        if (confirmed) {
            await deleteProduct(product.id);
        }
    };

    const handleAutoGenerateVideos = async () => {
        const confirmed = window.confirm(
            `Deseja tentar gerar automaticamente o link de vídeo para TODOS os produtos que ainda não possuem um?\n\nEle buscará pelas Definições da Empresa para montar a URL baseada no SKU de cada produto.`
        );
        if (!confirmed) return;

        setIsGeneratingVideos(true);
        toast.loading('Buscando produtos...', { id: 'auto-video' });

        try {
            const { companySettingsService } = await import('../../../services/companySettingsService');
            const settings = await companySettingsService.get() as any;
            const videoBaseUrl = settings?.synology_video_base_url || settings?.synologyVideoBaseUrl;
            if (!videoBaseUrl) {
                toast.error('URL base do Synology não configurada nas Definições da Empresa.', { id: 'auto-video' });
                return;
            }

            const ext = settings?.synologyVideoExtension || settings?.synology_video_extension || '.mp4';

            const eligibleProducts = (await vpsApiService.getProducts({
                status: 'all',
                limit: 5000,
                noCache: true,
            }) || []).filter((product: any) => !product.video_url && String(product.sku || '').trim());

            if (!eligibleProducts || eligibleProducts.length === 0) {
                toast.success('Nenhum produto precisava de link de vídeo ou com SKU vazio.', { id: 'auto-video' });
                return;
            }

            toast.loading(`Atualizando ${eligibleProducts.length} produto(s)...`, { id: 'auto-video' });

            let updatedCount = 0;
            for (const prod of eligibleProducts) {
                if (!prod.sku) continue;
                
                const candidateUrl = buildProductVideoUrl(videoBaseUrl, prod.sku, ext);
                const updated = await vpsApiService.updateProduct(prod.id, {
                    ...prod,
                    video_url: candidateUrl,
                });
                
                if (updated) {
                    updatedCount++;
                }
            }

            toast.success(`Pronto! ${updatedCount} links de vídeo foram gerados.`, { id: 'auto-video' });
            refresh();
        } catch (error) {
            console.error('Error generating videos:', error);
            toast.error('Ocorreu um erro ao gerar links de vídeo em massa.', { id: 'auto-video' });
        } finally {
            setIsGeneratingVideos(false);
        }
    };

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Produtos</h1>
                        <p className="mt-1 hidden text-sm text-slate-500 sm:block">Gerencie o catálogo de produtos do sistema</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button onClick={() => selectionMode ? handleExitSelection() : setSelectionMode(true)}
                            className={selectionMode ? 'inline-flex items-center gap-2 rounded-lg border border-blue-600 bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700' : productActionClass}
                            title={selectionMode ? 'Sair do modo seleção' : 'Ativar modo seleção para edição em lote'} aria-label={selectionMode ? 'Cancelar seleção' : 'Selecionar'}>
                            {selectionMode ? <XSquare className="h-4 w-4" /> : <CheckSquare className="h-4 w-4" />}
                            <span className="hidden sm:inline">{selectionMode ? 'Cancelar seleção' : 'Selecionar'}</span>
                        </button>
                        <button onClick={handleRefresh} disabled={isRefreshing} className={productActionClass} title="Atualizar dados sem recarregar a página" aria-label="Atualizar">
                            <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} />
                            <span className="hidden sm:inline">{isRefreshing ? 'Atualizando...' : 'Atualizar'}</span>
                            {cacheAge && !isRefreshing && <span className="hidden text-xs text-slate-400 sm:inline">({cacheAge})</span>}
                        </button>
                        <button onClick={handleNewProduct} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-blue-700">
                            <Plus className="h-4 w-4" /> Novo Produto
                        </button>
                    </div>
                </div>
                {/* Celular: os atalhos ficam atrás de "Mais ações" para a lista aparecer logo. */}
                <button type="button" data-more-actions-toggle aria-expanded={showMoreActions} aria-controls="product-actions-nav"
                    onClick={() => setShowMoreActions(open => !open)}
                    className="inline-flex min-h-[44px] w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 md:hidden">
                    <span className="inline-flex items-center gap-2"><LayoutGrid className="h-4 w-4 text-blue-600" /> Mais ações</span>
                    <ChevronDown className={`h-4 w-4 transition-transform ${showMoreActions ? 'rotate-180' : ''}`} />
                </button>
                <nav id="product-actions-nav" aria-label="Ações dos produtos" className={`${showMoreActions ? 'grid' : 'hidden'} gap-3 md:grid xl:grid-cols-3`}>
                    <section aria-labelledby="product-actions-registration" className="rounded-xl border border-slate-200 bg-white p-3">
                        <h2 id="product-actions-registration" className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Cadastro</h2>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => navigate('/admin/products/drafts')} className={productActionClass}><FileText className="h-4 w-4" /> Rascunhos de anúncios</button>
                            <button onClick={() => navigate('/admin/entrada?aba=planilha')} className={productActionClass} title="Entrada por planilha"><Package className="h-4 w-4" /> Cadastro em Massa</button>
                            <button onClick={() => navigate('/admin/entrada?aba=foto')} className={productActionClass} title="Cadastrar smartphones lendo a etiqueta da caixa por foto"><Camera className="h-4 w-4" /> Smartphones por Foto</button>
                        </div>
                    </section>
                    <section aria-labelledby="product-actions-sales" className="rounded-xl border border-slate-200 bg-white p-3">
                        <h2 id="product-actions-sales" className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Sites e vendas</h2>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => navigate('/admin/products/storefronts')} className={productActionClass}><Store className="h-4 w-4" /> Sites e preços</button>
                            <button onClick={() => navigate('/admin/products/offers')} className={productActionClass}><Store className="h-4 w-4" /> Ofertas</button>
                            <button onClick={() => navigate('/admin/products/combos')} className={productActionClass}><Package className="h-4 w-4" /> Combos</button>
                        </div>
                    </section>
                    <section aria-labelledby="product-actions-media" className="rounded-xl border border-slate-200 bg-white p-3">
                        <h2 id="product-actions-media" className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Mídia e impressão</h2>
                        <div className="flex flex-wrap gap-2">
                            <button onClick={() => navigate('/admin/products/labels')} className={productActionClass}><Barcode className="h-4 w-4" /> Etiquetas</button>
                            <button onClick={() => setIsExportModalOpen(true)} className={productActionClass}><Share2 className="h-4 w-4" /> Exportar Catálogo</button>
                            <button onClick={() => navigate('/admin/products/image-bank')} className={productActionClass}><Images className="h-4 w-4" /> Banco de Imagens</button>
                            <button onClick={handleAutoGenerateVideos} disabled={isGeneratingVideos} className={productActionClass} title="Gerar links de vídeo para todos os produtos com SKU sem vídeo">
                                <Video className={`h-4 w-4 ${isGeneratingVideos ? 'animate-pulse' : ''}`} /> {isGeneratingVideos ? 'Gerando links...' : 'Gerar Links de Vídeo'}
                            </button>
                        </div>
                    </section>
                </nav>
            </div>

            {/* Refreshing banner (shows when refreshing in background while list is visible) */}
            {isRefreshing && allFilteredProducts.length > 0 && (
                <div className="flex items-center gap-2 px-4 py-2 bg-blue-50 border border-blue-200 rounded-lg text-sm text-blue-700">
                    <RefreshCw className="w-4 h-4 animate-spin flex-shrink-0" />
                    Atualizando lista de produtos em segundo plano...
                </div>
            )}

            {/* Error Message */}
            {error && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                    <p className="text-sm text-red-800">
                        <strong>Erro:</strong> {error}
                    </p>
                </div>
            )}

            {/* Filters */}
            <ProductFilters onFilterChange={handleFilterChange} showParentVisibility={false} />
            {searchPending && familyGroups.length === 0 &&
                <p role="status" className="mt-3 text-sm text-slate-600">Buscando produtos e IMEIs cadastrados…</p>}
            {channelLoading && <p role="status" className="mt-3 text-sm text-slate-600">Consultando situação dos produtos no canal…</p>}
            {channelError && <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{channelError}</p>}

            <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-2 sm:flex-row sm:items-center sm:justify-between sm:p-3">
                <div className="hidden sm:block">
                    <p className="text-sm font-semibold text-slate-800">Visualização dos produtos</p>
                    <p className="text-xs text-slate-500">Lista é a mais rápida no celular. Cartões e Famílias mostram cada produto pai uma vez, com as variações dentro.</p>
                </div>
                <div className="inline-flex self-start rounded-lg border border-slate-200 bg-slate-50 p-1" role="group" aria-label="Visualização dos produtos">
                    <button type="button" onClick={() => handleViewModeChange('compact')} data-view-compact
                        aria-pressed={viewMode === 'compact'}
                        className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold ${viewMode === 'compact' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                        <List size={16} /> Lista
                    </button>
                    <button type="button" onClick={() => handleViewModeChange('cards')}
                        aria-pressed={viewMode === 'cards'}
                        className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold ${viewMode === 'cards' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                        <LayoutGrid size={16} /> Cartões
                    </button>
                    <button type="button" onClick={() => handleViewModeChange('families')}
                        aria-pressed={viewMode === 'families'}
                        className={`inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold ${viewMode === 'families' ? 'bg-violet-700 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>
                        <ListTree size={16} /> Famílias
                    </button>
                </div>
            </div>

            {/* Products List */}
            {viewMode === 'compact' ? (
                <ProductCompactList
                    groups={visibleFamilyGroups}
                    isLoading={isLoading || (searchPending && familyGroups.length === 0)}
                    selectionMode={selectionMode}
                    selectedIds={selectedIds}
                    onEdit={handleEditProduct}
                    onToggleProduct={handleToggleSelect}
                    onToggleFamily={handleToggleFamily}
                />
            ) : viewMode === 'cards' ? (
                <ProductList
                    products={products}
                    groups={visibleFamilyGroups}
                    isLoading={isLoading || (searchPending && familyGroups.length === 0)}
                    onEditProduct={handleEditProduct}
                    onDeleteProduct={handleDeleteProduct}
                    selectionMode={selectionMode}
                    selectedIds={selectedIds}
                    onToggleSelect={handleToggleSelect}
                    tiktokProductLinks={tiktokProductLinks}
                    onAddVariation={handleAddVariation}
                />
            ) : (
                <ProductFamilyList
                    groups={visibleFamilyGroups}
                    isLoading={isLoading || (searchPending && familyGroups.length === 0)}
                    searchActive={Boolean(filters.search.trim())}
                    selectionMode={selectionMode}
                    selectedIds={selectedIds}
                    tiktokProductLinks={tiktokProductLinks}
                    mercadoLivreLinkedIds={mercadoLivreLinkedIds}
                    updatingPrint3dFamilyIds={updatingPrint3dFamilyIds}
                    onEdit={handleEditProduct}
                    onDelete={handleDeleteProduct}
                    onAddVariation={handleAddVariation}
                    onExportFamily={(parent) => navigate(`/admin/products/storefronts?sku=${encodeURIComponent(parent.sku || '')}`)}
                    onTogglePrint3dFamily={(parent, products, enabled) => void handleTogglePrint3dFamily(parent, products, enabled)}
                    onManagePublication={(product) => navigate(`/admin/products/storefronts?sku=${encodeURIComponent(product.sku || '')}`)}
                    onToggleProduct={handleToggleSelect}
                    onToggleFamily={handleToggleFamily}
                />
            )}

            {/* Bulk Action Bar */}
            <BulkActionBar
                selectedCount={selectedIds.size}
                onChangeCategoryClick={() => setIsBulkModalOpen(true)}
                onClearSelection={handleExitSelection}
            />

            {/* Bulk Category Modal */}
            <BulkCategoryModal
                isOpen={isBulkModalOpen}
                selectedCount={selectedIds.size}
                selectedIds={Array.from(selectedIds)}
                onClose={() => setIsBulkModalOpen(false)}
                onSuccess={handleBulkSuccess}
            />

            {/* Results Count and Pagination Controls */}
            {!isLoading && !searchPending && (
                <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white p-4 rounded-xl border border-slate-200">
                    <div className="text-sm text-slate-500">
                        {familyGroups.length === 0 ? (
                            'Nenhum produto encontrado'
                        ) : (
                            `Exibindo ${visibleFamilyGroups.length} de ${familyGroups.length} ${familyGroups.length === 1 ? 'família/produto' : 'famílias/produtos'} · ${familyFilteredProducts.length} ${familyFilteredProducts.length === 1 ? 'SKU encontrado' : 'SKUs encontrados'}`
                        )}
                    </div>

                    {familyGroups.length > 0 && (
                        <div className="flex w-full flex-wrap items-center justify-center gap-3 sm:w-auto sm:flex-nowrap sm:gap-4" data-product-pagination>
                            <div className="hidden items-center gap-2 sm:flex">
                                <span className="text-sm text-slate-500">Itens por pág:</span>
                                <select
                                    value={itemsPerPage}
                                    onChange={(e) => {
                                        setItemsPerPage(Number(e.target.value));
                                        setCurrentPage(1);
                                    }}
                                    className="p-1.5 border border-slate-300 rounded text-sm bg-slate-50"
                                >
                                    <option value={12}>12</option>
                                    <option value={24}>24</option>
                                    <option value={36}>36</option>
                                    <option value={100}>100</option>
                                </select>
                            </div>

                            <div className="flex items-center gap-2">
                                <button
                                    onClick={() => goToPage(currentPage - 1)}
                                    disabled={currentPage === 1}
                                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 sm:h-auto sm:w-auto sm:border-0 sm:p-1 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed" aria-label="Página anterior"
                                >
                                    <ChevronLeft size={20} />
                                </button>
                                <span className="whitespace-nowrap text-sm font-medium text-slate-700">
                                    Página {currentPage} de {totalPages || 1}
                                </span>
                                <button
                                    onClick={() => goToPage(currentPage + 1)}
                                    disabled={currentPage >= totalPages}
                                    className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 sm:h-auto sm:w-auto sm:border-0 sm:p-1 hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed" aria-label="Próxima página"
                                >
                                    <ChevronRight size={20} />
                                </button>
                            </div>

                            <form
                                className="hidden items-center gap-2 sm:flex"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    goToTypedPage();
                                }}
                            >
                                <label htmlFor="product-page-input" className="text-sm text-slate-500 whitespace-nowrap">
                                    Ir para:
                                </label>
                                <input
                                    id="product-page-input"
                                    type="number"
                                    min={1}
                                    max={Math.max(1, totalPages)}
                                    value={pageInput}
                                    onChange={(event) => setPageInput(event.target.value)}
                                    onBlur={goToTypedPage}
                                    aria-label="Número da página"
                                    className="w-16 p-1.5 border border-slate-300 rounded text-sm bg-slate-50 text-center"
                                />
                                <button
                                    type="submit"
                                    className="px-3 py-1.5 rounded bg-blue-600 text-white text-sm font-medium hover:bg-blue-700"
                                >
                                    Ir
                                </button>
                            </form>
                        </div>
                    )}
                </div>
            )}

            {/* Export Catalog Modal */}
            <ExportCatalogModal
                isOpen={isExportModalOpen}
                onClose={() => setIsExportModalOpen(false)}
            />
        </div>
    );
};
