import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ShoppingBag, Search, Filter, ArrowUpRight, ArrowDownRight, MoreVertical, Calendar, DollarSign, RefreshCw, XCircle, RotateCcw, TrendingUp, Truck, Copy } from 'lucide-react';
import { SaleWithItems, SaleFilters } from '../../../types/sale';
import { getSales, cancelSale, refundSale } from '../../../services/saleService';
import SaleDetailsModal from '../../../components/admin/sales/SaleDetailsModal';
import MarketplaceSaleDetailsModal from '../../../components/admin/sales/MarketplaceSaleDetailsModal';
import { getCachedMarketplaceSales, getMarketplaceSaleDetail, getMarketplaceSales, lookupMarketplaceSaleProfits, MarketplaceSale, MarketplaceSaleStatus, SALE_PROFIT_EVENT, saleProfitKey, type StoredSaleProfit } from '../../../services/adminMarketplaceSalesService';
import { getSaleCollectedTotal, getSaleCostTotal, getSaleRealProfit } from '../../../utils/salePresentation';
import toast from 'react-hot-toast';
import { PAYJOY_SALE_NOTE, isPayJoySale } from '../../../utils/saleInformation.js';

// copiar-pedido-v1 (10/12/2026, dono: "coloque esses numeros para ser autocopiavel assim não preciso mandar o print, so o numero do pedido"):
// um clique no número do pedido copia (sem abrir os detalhes da venda) e mostra "Pedido … copiado".
export async function copiarTexto(texto: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(texto); return true; }
    } catch { /* cai no plano B */ }
    try {
        const area = document.createElement('textarea');
        area.value = texto; area.setAttribute('readonly', ''); area.style.position = 'fixed'; area.style.opacity = '0';
        document.body.appendChild(area); area.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(area);
        return ok;
    } catch { return false; }
}

function PedidoCopiavel({ id, className = '' }: { id: string; className?: string }) {
    const copiar = async (e: React.MouseEvent | React.KeyboardEvent) => {
        e.stopPropagation(); e.preventDefault();
        if (await copiarTexto(id)) toast.success(`Pedido ${id} copiado`, { id: `copiar-${id}` });
        else toast.error('Não consegui copiar. Selecione o número e copie.');
    };
    return (
        <span role="button" tabIndex={0} data-copiar-pedido={id} title="Clique para copiar o número do pedido"
            onClick={copiar} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') void copiar(e); }}
            className={`inline-flex max-w-full cursor-copy items-center gap-1 rounded px-1 -mx-1 font-mono hover:bg-blue-50 hover:text-blue-700 ${className}`}>
            <span className="truncate">{id}</span>
            <Copy size={12} className="shrink-0 opacity-50" aria-hidden="true" />
        </span>
    );
}

// marketplace-sales-local-first-v1: o refresh agora so pede o delta salvo na VPS, entao pode ser a cada minuto.
const AUTO_REFRESH_MS = 60_000;

function saleInstant(value: unknown): number {
    const time = Date.parse(String(value || ''));
    return Number.isFinite(time) ? time : 0;
}

export default function SalesPage() {
    const [searchParams] = useSearchParams();
    const [sales, setSales] = useState<SaleWithItems[]>([]);
    const initialMarketplaceCache = getCachedMarketplaceSales();
    const [marketplaceSales, setMarketplaceSales] = useState<MarketplaceSale[]>(initialMarketplaceCache?.sales || []);
    const [marketplaceWarnings, setMarketplaceWarnings] = useState<string[]>(initialMarketplaceCache?.warnings || []);
    const [isLoading, setIsLoading] = useState(true);
    const [isMarketplaceLoading, setIsMarketplaceLoading] = useState(!initialMarketplaceCache);
    const [filters, setFilters] = useState<SaleFilters>({});

    // Filtros UI
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'pending' | 'cancelled' | 'refunded'>('all');

    // Modal Controle
    const [selectedSale, setSelectedSale] = useState<SaleWithItems | null>(null);
    const [selectedMarketplaceSale, setSelectedMarketplaceSale] = useState<MarketplaceSale | null>(null);
    const [isModalOpen, setIsModalOpen] = useState(false);

    // Filtros de data
    // sale-profit-flag-v1: venda com lucro negativo fica com fundo vermelho para análise.
    const [storedProfits, setStoredProfits] = useState<Record<string, StoredSaleProfit>>({});
    const [onlyLoss, setOnlyLoss] = useState(false);
    const [profitCheck, setProfitCheck] = useState<{ done: number; total: number } | null>(null);
    const [dateFrom, setDateFrom] = useState('');
    const [dateTo, setDateTo] = useState('');
    const [activePeriod, setActivePeriod] = useState<'day' | 'week' | 'month' | 'year' | 'custom' | null>(null);
    const loadRequestSequence = useRef(0);
    const activeLoads = useRef(0);
    const backgroundRefreshInFlight = useRef(false);

    const toISO = (d: Date) => d.toISOString().split('T')[0];
    const startOf = (unit: 'day' | 'week' | 'month' | 'year') => {
        const d = new Date();
        if (unit === 'day') { d.setHours(0, 0, 0, 0); }
        else if (unit === 'week') { d.setDate(d.getDate() - d.getDay()); d.setHours(0, 0, 0, 0); }
        else if (unit === 'month') { d.setDate(1); d.setHours(0, 0, 0, 0); }
        else if (unit === 'year') { d.setMonth(0, 1); d.setHours(0, 0, 0, 0); }
        return d;
    };

    const applyPeriod = (p: 'day' | 'week' | 'month' | 'year') => {
        setActivePeriod(p);
        setDateFrom(toISO(startOf(p)));
        setDateTo(toISO(new Date()));
    };

    const clearPeriod = () => {
        setActivePeriod(null);
        setDateFrom('');
        setDateTo('');
    };

    const loadData = useCallback(async ({
        silent = false,
        forceMarketplace = false,
    }: { silent?: boolean; forceMarketplace?: boolean } = {}) => {
        const requestId = ++loadRequestSequence.current;
        activeLoads.current += 1;
        setIsMarketplaceLoading(true);
        if (!silent) setIsLoading(true);
        try {
            const activeFilters: SaleFilters = { ...filters };
            if (statusFilter !== 'all' && statusFilter !== 'pending') {
                activeFilters.status = statusFilter;
            }
            if (dateFrom) {
                activeFilters.start_date = `${dateFrom}T00:00:00`;
            }
            if (dateTo) {
                activeFilters.end_date = `${dateTo}T23:59:59`;
            }

            const marketplaceFilters = {
                start_date: activeFilters.start_date,
                end_date: activeFilters.end_date,
            };
            if (!silent) {
                // Mostra na hora o que este navegador ja tem para o periodo; a VPS so completa o que mudou.
                const cachedMarketplace = getCachedMarketplaceSales(marketplaceFilters);
                setMarketplaceSales(cachedMarketplace?.sales || []);
                setMarketplaceWarnings(cachedMarketplace?.warnings || []);
            }
            // Start both sources together, but release the table as soon as the faster PDV query finishes.
            const marketplaceRequest = getMarketplaceSales(marketplaceFilters, { force: forceMarketplace }).then(
                (data) => ({ ok: true as const, data }),
                (error: unknown) => ({ ok: false as const, error }),
            );
            const salesData = await getSales(activeFilters);
            if (requestId === loadRequestSequence.current) {
                setSales(salesData);
                if (!silent) setIsLoading(false);
            }

            const marketplaceResult = await marketplaceRequest;
            if (!marketplaceResult.ok) throw marketplaceResult.error;
            const marketplaceData = marketplaceResult.data;
            if (requestId === loadRequestSequence.current) {
                setMarketplaceSales(marketplaceData.sales);
                setMarketplaceWarnings(marketplaceData.warnings);
            }
        } catch (error) {
            console.error('Error loading sales data:', error);
            if (!silent && requestId === loadRequestSequence.current) {
                toast.error('Erro ao carregar dados de vendas');
            }
        } finally {
            activeLoads.current = Math.max(0, activeLoads.current - 1);
            if (requestId === loadRequestSequence.current) {
                setIsLoading(false);
                setIsMarketplaceLoading(false);
            }
        }
    }, [filters, statusFilter, dateFrom, dateTo]);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    useEffect(() => {
        const refreshWhenVisible = () => {
            if (
                document.visibilityState !== 'visible'
                || activeLoads.current > 0
                || backgroundRefreshInFlight.current
            ) return;
            backgroundRefreshInFlight.current = true;
            void loadData({ silent: true }).finally(() => {
                backgroundRefreshInFlight.current = false;
            });
        };
        const intervalId = window.setInterval(refreshWhenVisible, AUTO_REFRESH_MS);
        window.addEventListener('focus', refreshWhenVisible);
        document.addEventListener('visibilitychange', refreshWhenVisible);
        return () => {
            window.clearInterval(intervalId);
            window.removeEventListener('focus', refreshWhenVisible);
            document.removeEventListener('visibilitychange', refreshWhenVisible);
        };
    }, [loadData]);

    useEffect(() => {
        const saleId = searchParams.get('sale');
        if (!saleId || sales.length === 0) return;
        const sale = sales.find(item => item.id === saleId);
        if (!sale) return;
        setSelectedSale(sale);
        setIsModalOpen(true);
    }, [searchParams, sales]);

    // venda-link-v1: ?pedido=<nº do pedido> (aviso de venda da Shopee/TikTok/ML) abre o detalhe da venda do marketplace
    const pedidoAberto = useRef<string | null>(null);
    useEffect(() => {
        const pedido = searchParams.get('pedido');
        if (!pedido || pedidoAberto.current === pedido) return;
        setSearchTerm((t) => t || pedido);
        const venda = marketplaceSales.find((s) => String(s.external_id) === pedido || String(s.display_id || '') === pedido);
        if (!venda) return;
        pedidoAberto.current = pedido;
        setSelectedMarketplaceSale(venda);
    }, [searchParams, marketplaceSales]);

    const formatCurrency = (value: number) => {
        return new Intl.NumberFormat('pt-BR', {
            style: 'currency',
            currency: 'BRL'
        }).format(value / 100);
    };

    const formatDate = (dateString: string) => {
        return new Date(dateString).toLocaleString('pt-BR', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        });
    };

    const getStatusStyle = (status: string) => {
        switch (status) {
            case 'completed': return 'bg-green-100 text-green-800 border-green-200';
            case 'cancelled': return 'bg-red-100 text-red-800 border-red-200';
            case 'refunded': return 'bg-orange-100 text-orange-800 border-orange-200';
            default: return 'bg-slate-100 text-slate-800 border-slate-200';
        }
    };

    const getStatusLabel = (status: string) => {
        switch (status) {
            case 'completed': return 'Concluída';
            case 'cancelled': return 'Cancelada';
            case 'refunded': return 'Estornada';
            default: return status;
        }
    };

    const getDeliveryStatusLabel = (sale: SaleWithItems) => {
        if (!sale.delivery_type || sale.delivery_type === 'store_pickup' || sale.delivery_type === 'pickup') return 'Sem entrega';
        const job = sale.delivery_job;
        if (!job) return 'Aguardando link';
        if (job.completed_by_admin_at) return 'Baixa admin';
        if (job.delivery_status === 'delivered') return 'Entregue';
        if (job.delivery_status === 'cancelled') return 'Cancelada';
        if (job.delivery_status === 'in_route') return 'Em rota';
        if (job.payment_status === 'approved' || job.payment_status === 'not_required') return 'Pix aprovado';
        if (job.payment_status === 'failed' || job.payment_status === 'cancelled') return 'Pix falhou';
        if (job.payment_status === 'pending') return 'Pix pendente';
        return 'Pendente';
    };

    const getDeliveryStatusStyle = (sale: SaleWithItems) => {
        const label = getDeliveryStatusLabel(sale);
        if (label === 'Sem entrega') return 'bg-slate-100 text-slate-500 border-slate-200';
        if (label === 'Entregue') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
        if (label === 'Baixa admin') return 'bg-amber-100 text-amber-800 border-amber-200';
        if (label === 'Pix aprovado' || label === 'Em rota') return 'bg-blue-100 text-blue-800 border-blue-200';
        if (label === 'Pix falhou' || label === 'Cancelada') return 'bg-red-100 text-red-800 border-red-200';
        return 'bg-yellow-100 text-yellow-800 border-yellow-200';
    };

    const isSaleDeliveryComplete = (sale: SaleWithItems) => {
        if (!sale.delivery_type || sale.delivery_type === 'store_pickup' || sale.delivery_type === 'pickup') return true;
        const job = sale.delivery_job;
        return Boolean(job && (job.delivery_status === 'delivered' || job.completed_by_admin_at));
    };

    const getSaleOperationalStatusLabel = (sale: SaleWithItems) => {
        if (sale.status === 'cancelled') return 'Cancelada';
        if (sale.status === 'refunded') return 'Estornada';
        if (sale.status === 'completed' && !isSaleDeliveryComplete(sale)) return 'Entrega pendente';
        if (sale.status === 'completed') return 'Concluida';
        return sale.status;
    };

    const getSaleOperationalStatusStyle = (sale: SaleWithItems) => {
        const label = getSaleOperationalStatusLabel(sale);
        if (label === 'Concluida') return 'bg-green-100 text-green-800 border-green-200';
        if (label === 'Cancelada') return 'bg-red-100 text-red-800 border-red-200';
        if (label === 'Estornada') return 'bg-orange-100 text-orange-800 border-orange-200';
        if (label === 'Entrega pendente') return 'bg-yellow-100 text-yellow-800 border-yellow-200';
        return 'bg-slate-100 text-slate-800 border-slate-200';
    };

    const filteredRows = useMemo(() => {
        const localRows = sales.map((sale) => ({
            key: `pdv:${sale.id}`,
            channel: 'pdv',
            channelLabel: 'PDV',
            id: sale.id,
            displayId: sale.id.split('-')[0],
            customerName: sale.customer?.name || 'Cliente Avulso',
            itemCount: sale.items.length,
            occurredAt: sale.created_at,
            totalCents: sale.total,
            normalizedStatus: sale.status as MarketplaceSaleStatus,
            profitCents: ['cancelled', 'refunded'].includes(String(sale.status)) ? null : getSaleRealProfit(sale),
            profitEstimated: false,
            localSale: sale,
            marketplaceSale: null,
        }));
        const externalRows = marketplaceSales.map((sale) => ({
            key: `${sale.channel}:${sale.external_id}`,
            channel: sale.channel,
            channelLabel: sale.channel_label,
            id: sale.external_id,
            displayId: sale.display_id || sale.external_id,
            customerName: sale.customer_name,
            itemCount: Array.isArray(sale.details?.items) ? sale.details.items.length : 0,
            occurredAt: sale.occurred_at,
            totalCents: sale.total_cents,
            normalizedStatus: sale.normalized_status,
            profitCents: ['cancelled', 'refunded'].includes(String(sale.normalized_status)) ? null : storedProfits[saleProfitKey(sale)]?.profit_cents ?? null,
            profitEstimated: storedProfits[saleProfitKey(sale)]?.origin === 'configured_fees',
            localSale: null,
            marketplaceSale: sale,
        }));
        return [...localRows, ...externalRows].filter(row => {
            if (searchTerm) {
                const s = searchTerm.toLowerCase();
                const saleInformation = isPayJoySale(row.localSale) ? PAYJOY_SALE_NOTE : '';
                if (!`${row.customerName} ${row.id} ${row.channelLabel} ${saleInformation}`.toLowerCase().includes(s)) return false;
            }
            if (statusFilter !== 'all' && row.normalizedStatus !== statusFilter) return false;
            if (onlyLoss && !(row.profitCents !== null && row.profitCents < 0)) return false;
            if (dateFrom) {
                if (new Date(row.occurredAt) < new Date(dateFrom + 'T00:00:00')) return false;
            }
            if (dateTo) {
                if (new Date(row.occurredAt) > new Date(dateTo + 'T23:59:59')) return false;
            }
            return true;
        // sales-sort-by-instant-v1: cada canal grava a data num formato/fuso diferente; ordenar pelo instante real.
        }).sort((a, b) => saleInstant(b.occurredAt) - saleInstant(a.occurredAt));
    }, [sales, marketplaceSales, storedProfits, onlyLoss, searchTerm, statusFilter, dateFrom, dateTo]);

    // Lucro já calculado dos pedidos de marketplace (o "Financeiro da venda" grava ao abrir o pedido).
    const marketplaceProfitKeys = marketplaceSales.map(saleProfitKey).join(',');
    useEffect(() => {
        if (!marketplaceSales.length) return;
        let active = true;
        lookupMarketplaceSaleProfits(marketplaceSales)
            .then(result => { if (active) setStoredProfits(current => ({ ...current, ...result })); })
            .catch(error => console.warn('[sales] lucro dos marketplaces indisponível', error));
        return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [marketplaceProfitKeys]);
    useEffect(() => {
        const listener = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (detail?.external_id) setStoredProfits(current => ({ ...current, [saleProfitKey(detail)]: detail }));
        };
        window.addEventListener(SALE_PROFIT_EVENT, listener);
        return () => window.removeEventListener(SALE_PROFIT_EVENT, listener);
    }, []);
    const lossCount = filteredRows.filter(row => row.profitCents !== null && row.profitCents < 0).length;
    const uncheckedMarketplaceRows = filteredRows.filter(row => row.marketplaceSale && row.profitCents === null
        && !['cancelled', 'refunded'].includes(String(row.normalizedStatus)));
    // Abre o financeiro de cada pedido de marketplace da lista ainda sem lucro (no máximo 60 por vez, um de cada vez).
    const checkMarketplaceProfits = async () => {
        const queue = uncheckedMarketplaceRows.slice(0, 60);
        if (!queue.length || profitCheck) return;
        setProfitCheck({ done: 0, total: queue.length });
        let failed = 0;
        for (const [index, row] of queue.entries()) {
            try { await getMarketplaceSaleDetail(row.marketplaceSale as MarketplaceSale); }
            catch { failed += 1; }
            setProfitCheck({ done: index + 1, total: queue.length });
        }
        setProfitCheck(null);
        if (failed) toast.error(`${failed} pedido(s) não puderam ser consultados agora.`);
        else toast.success('Lucro dos pedidos verificado.');
    };

    const getMarketplaceStatusLabel = (status: MarketplaceSaleStatus) => ({
        completed: 'Confirmada',
        pending: 'Pendente',
        cancelled: 'Cancelada',
        refunded: 'Estornada',
    }[status]);

    const getMarketplaceStatusStyle = (status: MarketplaceSaleStatus) => ({
        completed: 'bg-green-100 text-green-800 border-green-200',
        pending: 'bg-yellow-100 text-yellow-800 border-yellow-200',
        cancelled: 'bg-red-100 text-red-800 border-red-200',
        refunded: 'bg-orange-100 text-orange-800 border-orange-200',
    }[status]);

    const summaryStats = useMemo(() => {
        const scopedSales = sales.filter(sale => {
            if (statusFilter === 'pending') return false;
            if (statusFilter !== 'all' && sale.status !== statusFilter) return false;
            if (sale.status !== 'completed') return false;
            if (dateFrom && new Date(sale.created_at) < new Date(dateFrom + 'T00:00:00')) return false;
            if (dateTo && new Date(sale.created_at) > new Date(dateTo + 'T23:59:59')) return false;
            return true;
        });

        const total_sales = scopedSales.length;
        const total_revenue = scopedSales.reduce((sum, sale) => sum + getSaleCollectedTotal(sale), 0);
        const total_profit = scopedSales.reduce((sum, sale) => sum + getSaleRealProfit(sale), 0);
        const total_cost = scopedSales.reduce((sum, sale) => sum + getSaleCostTotal(sale), 0);
        const average_ticket = total_sales > 0 ? total_revenue / total_sales : 0;
        const profit_margin = total_revenue > 0 ? (total_profit / total_revenue) * 100 : 0;

        return {
            total_sales,
            total_revenue,
            total_profit,
            total_cost,
            average_ticket,
            profit_margin,
        };
    }, [sales, dateFrom, dateTo, statusFilter]);

    // Totais por período (calculados das vendas já carregadas)
    const periodStats = useMemo(() => {
        const calc = (from: Date) => {
            const s = sales.filter(v => v.status === 'completed' && new Date(v.created_at) >= from);
            return { count: s.length, total: s.reduce((acc, v) => acc + getSaleCollectedTotal(v), 0) };
        };
        return {
            day: calc(startOf('day')),
            week: calc(startOf('week')),
            month: calc(startOf('month')),
            year: calc(startOf('year')),
        };
    }, [sales]);

    const openRow = (row: (typeof filteredRows)[number]) => {
        if (row.localSale) {
            setSelectedSale(row.localSale);
            setIsModalOpen(true);
        } else {
            setSelectedMarketplaceSale(row.marketplaceSale);
        }
    };

    return (
        <div className="animate-in fade-in duration-500">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4 mb-5 sm:mb-8">
                <div>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-800 flex items-center gap-2">
                        <ShoppingBag className="text-blue-600" size={32} />
                        Gestão de Vendas
                    </h2>
                    <p className="text-slate-500 mt-1">Vendas do PDV, Shopee MV, Shopee G, Mercado Livre e TikTok Shop</p>
                </div>
                <div className="flex flex-col items-start gap-1 sm:items-end">
                    <button
                        onClick={() => void loadData({ forceMarketplace: true })}
                        disabled={isMarketplaceLoading}
                        className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 transition-colors"
                    >
                        <RefreshCw size={18} className={isMarketplaceLoading ? 'animate-spin' : ''} />
                        Atualizar
                    </button>
                    <span className="text-xs text-slate-400">
                        {isMarketplaceLoading ? 'Atualizando marketplaces...' : 'Atualização automática a cada minuto'}
                    </span>
                </div>
            </div>

            {/* Metrics Dashboard */}
            <p className="mb-2 text-xs text-slate-500">Indicadores financeiros calculados pelas vendas do PDV, onde custo e lucro real estão disponíveis.</p>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
                <div className="bg-white p-3 sm:p-6 rounded-xl shadow-sm border border-slate-200">
                    <div className="flex items-center justify-between mb-2 sm:mb-4">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-blue-100 flex items-center justify-center text-blue-600">
                            <DollarSign size={20} />
                        </div>
                        <span className="text-xs font-semibold px-2 py-1 bg-blue-50 text-blue-600 rounded-full">
                            Total
                        </span>
                    </div>
                    <div>
                        <p className="text-xs sm:text-sm font-medium text-slate-500 mb-1">Faturamento Bruto</p>
                        <h3 className="text-lg sm:text-2xl font-bold text-slate-800">
                            {formatCurrency(summaryStats.total_revenue)}
                        </h3>
                    </div>
                </div>

                <div className="bg-white p-3 sm:p-6 rounded-xl shadow-sm border border-slate-200">
                    <div className="flex items-center justify-between mb-2 sm:mb-4">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-emerald-100 flex items-center justify-center text-emerald-600">
                            <ArrowUpRight size={20} />
                        </div>
                        <span className="text-xs font-semibold px-2 py-1 bg-emerald-50 text-emerald-600 rounded-full">
                            Líquido
                        </span>
                    </div>
                    <div>
                        <p className="text-xs sm:text-sm font-medium text-slate-500 mb-1">Lucro Real</p>
                        <h3 className="text-lg sm:text-2xl font-bold text-slate-800">
                            {formatCurrency(summaryStats.total_profit)}
                        </h3>
                    </div>
                </div>

                <div className="bg-white p-3 sm:p-6 rounded-xl shadow-sm border border-slate-200">
                    <div className="flex items-center justify-between mb-2 sm:mb-4">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-purple-100 flex items-center justify-center text-purple-600">
                            <ShoppingBag size={20} />
                        </div>
                        <span className="text-xs font-semibold px-2 py-1 bg-purple-50 text-purple-600 rounded-full">
                            Volume
                        </span>
                    </div>
                    <div>
                        <p className="text-xs sm:text-sm font-medium text-slate-500 mb-1">Ticket Médio</p>
                        <h3 className="text-lg sm:text-2xl font-bold text-slate-800">
                            {formatCurrency(summaryStats.average_ticket)}
                        </h3>
                    </div>
                </div>

                <div className="bg-white p-3 sm:p-6 rounded-xl shadow-sm border border-slate-200">
                    <div className="flex items-center justify-between mb-2 sm:mb-4">
                        <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-orange-100 flex items-center justify-center text-orange-600">
                            <ArrowDownRight size={20} />
                        </div>
                        <span className="text-xs font-semibold px-2 py-1 bg-orange-50 text-orange-600 rounded-full">
                            Métrica
                        </span>
                    </div>
                    <div>
                        <p className="text-xs sm:text-sm font-medium text-slate-500 mb-1">Margem de Lucro</p>
                        <h3 className="text-lg sm:text-2xl font-bold text-slate-800">
                            {summaryStats.profit_margin.toFixed(1)}%
                        </h3>
                    </div>
                </div>
            </div>

            {/* Cards de Período */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
                {([
                    { key: 'day', label: 'Hoje', color: 'blue', icon: '📅' },
                    { key: 'week', label: 'Esta Semana', color: 'violet', icon: '📆' },
                    { key: 'month', label: 'Este Mês', color: 'emerald', icon: '🗓️' },
                    { key: 'year', label: 'Este Ano', color: 'amber', icon: '📊' },
                ] as const).map(({ key, label, icon }) => {
                    const s = periodStats[key];
                    const isActive = activePeriod === key;
                    return (
                        <button
                            key={key}
                            onClick={() => isActive ? clearPeriod() : applyPeriod(key)}
                            className={`text-left p-3 sm:p-4 rounded-xl border-2 transition-all ${isActive
                                    ? 'border-blue-500 bg-blue-50 shadow-md'
                                    : 'border-slate-200 bg-white hover:border-blue-300 hover:shadow-sm'
                                }`}
                        >
                            <div className="flex items-center justify-between mb-2">
                                <span className="text-base">{icon}</span>
                                {isActive && <span className="text-[10px] font-bold text-blue-600 bg-blue-100 px-2 py-0.5 rounded-full">ATIVO</span>}
                            </div>
                            <p className="text-xs font-medium text-slate-500 mb-0.5">{label}</p>
                            <p className="text-lg font-bold text-slate-800">{formatCurrency(s.total)}</p>
                            <p className="text-xs text-slate-400 mt-0.5">{s.count} {s.count === 1 ? 'venda' : 'vendas'}</p>
                        </button>
                    );
                })}
            </div>

            {/* Filtros de Data + Busca + Status */}
            <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
                <div className="p-3 sm:p-4 border-b border-slate-200 bg-slate-50/50 flex flex-col gap-3">
                    {/* Linha 1: busca + status */}
                    <div className="flex flex-col sm:flex-row gap-3 items-center">
                        <div className="relative w-full sm:max-w-md">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                            <input
                                type="text"
                                placeholder="Buscar por cliente ou ID da venda..."
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                className="w-full pl-10 pr-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                            />
                        </div>
                        <div className="flex items-center gap-2 w-full sm:w-auto">
                            <Filter className="text-slate-400" size={18} />
                            <select
                                value={statusFilter}
                                onChange={(e) => setStatusFilter(e.target.value as any)}
                                className="w-full sm:w-auto px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none"
                            >
                                <option value="all">Todos os Status</option>
                                <option value="completed">Apenas Concluídas</option>
                                <option value="pending">Pendentes</option>
                                <option value="cancelled">Canceladas</option>
                                <option value="refunded">Estornadas</option>
                            </select>
                        </div>
                    </div>
                    {/* Linha 2: filtros de data */}
                    <div className="flex flex-wrap gap-3 items-center">
                        <Calendar className="text-slate-400" size={18} />
                        <div className="flex items-center gap-2">
                            <label className="text-sm text-slate-500 whitespace-nowrap">De:</label>
                            <input
                                type="date"
                                value={dateFrom}
                                onChange={(e) => { setDateFrom(e.target.value); setActivePeriod('custom'); }}
                                className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                            />
                        </div>
                        <div className="flex items-center gap-2">
                            <label className="text-sm text-slate-500 whitespace-nowrap">Até:</label>
                            <input
                                type="date"
                                value={dateTo}
                                onChange={(e) => { setDateTo(e.target.value); setActivePeriod('custom'); }}
                                className="px-3 py-1.5 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                            />
                        </div>
                        {(dateFrom || dateTo) && (
                            <button
                                onClick={clearPeriod}
                                className="flex items-center gap-1 px-3 py-1.5 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 transition-colors"
                            >
                                <XCircle size={14} />
                                Limpar filtro
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setOnlyLoss(value => !value)}
                            className={`flex items-center gap-1 px-3 py-1.5 text-sm rounded-lg border transition-colors ${onlyLoss ? 'bg-red-600 text-white border-red-600' : 'text-red-700 bg-red-50 border-red-200 hover:bg-red-100'}`}
                            title="Mostrar só as vendas com lucro negativo"
                        >
                            Só prejuízo{lossCount > 0 ? ` (${lossCount})` : ''}
                        </button>
                        {uncheckedMarketplaceRows.length > 0 && (
                            <button
                                type="button"
                                disabled={!!profitCheck}
                                onClick={() => void checkMarketplaceProfits()}
                                className="flex items-center gap-1 px-3 py-1.5 text-sm text-slate-600 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60"
                                title="Consulta o financeiro dos pedidos de marketplace da lista que ainda não têm lucro calculado"
                            >
                                <RefreshCw size={14} className={profitCheck ? 'animate-spin' : ''} />
                                {profitCheck ? `Verificando lucro ${profitCheck.done}/${profitCheck.total}…` : `Verificar lucro dos marketplaces (${Math.min(uncheckedMarketplaceRows.length, 60)})`}
                            </button>
                        )}
                        {filteredRows.length !== sales.length + marketplaceSales.length && (
                            <span className="text-xs text-slate-500 ml-auto">
                                Exibindo <strong>{filteredRows.length}</strong> de <strong>{sales.length + marketplaceSales.length}</strong> vendas
                            </span>
                        )}
                    </div>
                    {marketplaceWarnings.length > 0 && (
                        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                            Alguns canais não puderam ser atualizados: {marketplaceWarnings.join(' · ')}. As demais vendas continuam disponíveis.
                        </div>
                    )}
                </div>

                {/* sales-mobile-cards-v1: no celular cada venda vira um cartão (a tabela de 8 colunas ficava espremida). */}
                <div className="md:hidden divide-y divide-slate-100">
                    {isLoading ? (
                        <div className="flex flex-col items-center justify-center p-8 text-slate-500">
                            <RefreshCw className="animate-spin mb-2 text-blue-500" size={24} />
                            <span>Carregando vendas...</span>
                        </div>
                    ) : filteredRows.length === 0 ? (
                        <div className="p-8 text-center text-slate-500">
                            <ShoppingBag size={40} className="mx-auto text-slate-300 mb-3" />
                            <p className="font-medium text-slate-700">Nenhuma venda encontrada</p>
                            <p className="text-sm">Tente ajustar seus filtros de busca ou status.</p>
                        </div>
                    ) : (
                        filteredRows.map((row) => {
                            const loss = row.profitCents !== null && row.profitCents < 0;
                            return (
                                <button
                                    key={row.key}
                                    type="button"
                                    onClick={() => openRow(row)}
                                    className={`block w-full px-3 py-3 text-left transition-colors active:bg-slate-100 ${loss ? 'bg-red-50 shadow-[inset_4px_0_0_#dc2626]' : 'bg-white'}`}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="shrink-0 rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                                                    {row.channelLabel}
                                                </span>
                                                <span className="truncate text-xs text-slate-500">{formatDate(row.occurredAt)}</span>
                                            </div>
                                            <div className="mt-1 truncate text-sm font-semibold text-slate-800">{row.customerName}</div>
                                            <div className="truncate text-xs text-slate-500">
                                                {row.itemCount} {row.itemCount === 1 ? 'item' : 'itens'} · <PedidoCopiavel id={row.displayId} />
                                                {row.localSale?.seller?.name ? ` · Vend: ${row.localSale.seller.name.split(' ')[0]}` : ''}
                                            </div>
                                        </div>
                                        <div className="shrink-0 text-right">
                                            <div className="whitespace-nowrap text-base font-bold text-slate-800">{formatCurrency(row.totalCents)}</div>
                                            {loss && (
                                                <div className="whitespace-nowrap text-xs font-semibold text-red-700">
                                                    Prejuízo {formatCurrency(row.profitCents as number)}{row.profitEstimated ? ' (est.)' : ''}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                        <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${row.localSale ? getSaleOperationalStatusStyle(row.localSale) : getMarketplaceStatusStyle(row.normalizedStatus)}`}>
                                            {row.localSale ? getSaleOperationalStatusLabel(row.localSale) : getMarketplaceStatusLabel(row.normalizedStatus)}
                                        </span>
                                        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${row.localSale ? getDeliveryStatusStyle(row.localSale) : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                                            <Truck size={12} className="shrink-0" />
                                            {row.localSale ? getDeliveryStatusLabel(row.localSale) : 'Marketplace'}
                                        </span>
                                        {row.localSale?.finalization_status === 'needs_review' && (
                                            <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">Corrigir log</span>
                                        )}
                                        {isPayJoySale(row.localSale) && <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">{PAYJOY_SALE_NOTE}</span>}
                                        <span className="ml-auto text-xs font-medium text-blue-600">Ver detalhes ›</span>
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>

                <div className="hidden w-full overflow-hidden md:block">
                    <table className="w-full table-fixed text-left border-collapse">
                        <colgroup>
                            <col className="w-[11%]" />
                            <col className="w-[15%]" />
                            <col className="w-[11%]" />
                            <col className="w-[20%]" />
                            <col className="w-[11%]" />
                            <col className="w-[12%]" />
                            <col className="w-[10%]" />
                            <col className="w-[10%]" />
                        </colgroup>
                        <thead>
                            <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-200">
                                <th className="px-2 py-4 font-medium lg:px-3">Data / Hora</th>
                                <th className="px-2 py-4 font-medium lg:px-3">Pedido</th>
                                <th className="px-2 py-4 font-medium lg:px-3">Canal</th>
                                <th className="px-2 py-4 font-medium lg:px-3">Cliente</th>
                                <th className="px-2 py-4 font-medium lg:px-3">Status</th>
                                <th className="px-2 py-4 font-medium lg:px-3">Entrega</th>
                                <th className="px-2 py-4 font-medium text-right lg:px-3">Total</th>
                                <th className="px-2 py-4 font-medium text-center lg:px-3">Ações</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={8} className="p-8 text-center text-slate-500">
                                        <div className="flex flex-col items-center justify-center">
                                            <RefreshCw className="animate-spin mb-2 text-blue-500" size={24} />
                                            <span>Carregando vendas...</span>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredRows.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="p-8 text-center text-slate-500">
                                        <div className="bg-slate-50 rounded-lg p-8 inline-block mt-4">
                                            <ShoppingBag size={48} className="mx-auto text-slate-300 mb-4" />
                                            <p className="font-medium text-slate-700">Nenhuma venda encontrada</p>
                                            <p className="text-sm">Tente ajustar seus filtros de busca ou status.</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : (
                                filteredRows.map((row) => (
                                    <tr key={row.key} className={row.profitCents !== null && row.profitCents < 0
                                        ? 'bg-red-50 hover:bg-red-100 transition-colors group shadow-[inset_4px_0_0_#dc2626]'
                                        : 'hover:bg-slate-50 transition-colors group'}>
                                        <td className="px-2 py-4 lg:px-3">
                                            <div className="text-sm font-medium text-slate-800">
                                                {formatDate(row.occurredAt).split(' ')[0]}
                                            </div>
                                            <div className="text-xs text-slate-500 flex items-center gap-1">
                                                <Calendar size={12} />
                                                {formatDate(row.occurredAt).split(' ')[1]}
                                            </div>
                                        </td>
                                        <td className="min-w-0 px-2 py-4 lg:px-3">
                                            <div className="min-w-0 text-sm text-slate-600">
                                                <PedidoCopiavel id={row.displayId} />
                                            </div>
                                            {row.localSale?.seller?.name && (
                                                <div className="text-xs text-slate-400 mt-0.5">
                                                    Vend: {row.localSale.seller.name.split(' ')[0]}
                                                </div>
                                            )}
                                            {isPayJoySale(row.localSale) && <span className="mt-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">{PAYJOY_SALE_NOTE}</span>}
                                        </td>
                                        <td className="min-w-0 px-2 py-4 lg:px-3">
                                            <span className="inline-flex max-w-full truncate whitespace-nowrap rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700" title={row.channelLabel}>
                                                {row.channelLabel}
                                            </span>
                                        </td>
                                        <td className="min-w-0 px-2 py-4 lg:px-3">
                                            <div className="truncate text-sm font-medium text-slate-800" title={row.customerName}>
                                                {row.customerName}
                                            </div>
                                            <div className="text-xs text-slate-500">
                                                {row.itemCount} {row.itemCount === 1 ? 'item' : 'itens'}
                                            </div>
                                        </td>
                                        <td className="min-w-0 px-2 py-4 lg:px-3">
                                            <div className="flex flex-col items-start gap-1">
                                                <span className={`inline-flex max-w-full items-center truncate px-2 py-0.5 rounded-full text-xs font-medium border ${row.localSale ? getSaleOperationalStatusStyle(row.localSale) : getMarketplaceStatusStyle(row.normalizedStatus)}`}>
                                                    {row.localSale ? getSaleOperationalStatusLabel(row.localSale) : getMarketplaceStatusLabel(row.normalizedStatus)}
                                                </span>
                                                {row.localSale?.finalization_status === 'needs_review' && (
                                                    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                                                        Corrigir log
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="min-w-0 px-2 py-4 lg:px-3">
                                            <span className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${row.localSale ? getDeliveryStatusStyle(row.localSale) : 'bg-slate-100 text-slate-600 border-slate-200'}`} title={row.localSale ? getDeliveryStatusLabel(row.localSale) : 'Marketplace'}>
                                                <Truck size={12} className="shrink-0" />
                                                <span className="truncate">{row.localSale ? getDeliveryStatusLabel(row.localSale) : 'Marketplace'}</span>
                                            </span>
                                        </td>
                                        <td className="px-2 py-4 text-right lg:px-3">
                                            <div className="whitespace-nowrap text-sm font-bold text-slate-800">
                                                {formatCurrency(row.totalCents)}
                                            </div>
                                            {row.profitCents !== null && row.profitCents < 0 && (
                                                <div className="whitespace-nowrap text-xs font-semibold text-red-700" title={row.profitEstimated ? 'Lucro estimado pelas taxas configuradas' : 'Lucro da venda'}>
                                                    Prejuízo {formatCurrency(row.profitCents)}{row.profitEstimated ? ' (est.)' : ''}
                                                </div>
                                            )}
                                        </td>
                                        <td className="px-1 py-4 text-center lg:px-2">
                                            <button
                                                onClick={() => openRow(row)}
                                                className="max-w-full whitespace-normal rounded-lg p-1.5 text-xs font-medium leading-tight text-slate-400 transition-colors hover:bg-blue-50 hover:text-blue-600"
                                            >
                                                Ver Detalhes
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Modal de Detalhes da Venda */}
            <SaleDetailsModal
                isOpen={isModalOpen}
                onClose={() => {
                    setIsModalOpen(false);
                    setTimeout(() => setSelectedSale(null), 300); // delay pro transition não bugar a interface
                }}
                sale={selectedSale}
                onStatusChange={() => void loadData()}
            />
            <MarketplaceSaleDetailsModal
                sale={selectedMarketplaceSale}
                onClose={() => setSelectedMarketplaceSale(null)}
            />
        </div>
    );
}
