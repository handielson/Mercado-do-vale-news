import { useCart } from '@/contexts/CartContext';
import { QuoteCartProvider } from '@/contexts/QuoteCartContext';
import { Link, useNavigate } from 'react-router-dom';
import {
    Trash2, Plus, Minus, ShoppingBag, ChevronDown, Tag, CreditCard,
    MapPin, Shield, ArrowRight, X, Sparkles, ChevronUp, ArrowLeft,
    ClipboardCopy, Check, MessageCircle, Search, Store, Package, Calculator, QrCode
} from 'lucide-react';
import { formatCurrency, calculateCartVolume } from '@/utils/saleCalculations';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { extractVariants } from '@/services/productVariants';
import { cartVariationText } from './productVariantAttribute.js';
import { QuoteModal } from '@/components/catalog/QuoteModal';
import type { MixedPaymentState } from '@/components/catalog/MixedPaymentSimulator';
import { MixedPaymentSimulator } from '@/components/catalog/MixedPaymentSimulator';
import { DeliveryOptions, type DeliveryOption } from '@/components/catalog/DeliveryOptions';
import { useVpsAuth } from '@/contexts/VpsAuthContext';
import { useCoupon } from '@/hooks/useCoupon';
import { getStoreStatus, type StoreStatus } from '@/utils/storeStatus';
import { getPublicCompanyData, publicCompanySettingsService } from '@/services/publicCompanySettings';
import type { WarrantyOption } from '@/types/companySettings';
import { useDeviceType } from '@/hooks/useDeviceType';
import { categoryService } from '@/services/categories';
import { brandService } from '@/services/brands';
import { warrantyTemplateService } from '@/services/warrantyTemplates';
import { brandWarrantyDaysForProduct } from '@/services/productWarranty';
import { generateBudgetText, generateFullCalculatorText, type BudgetTextMode } from '@/utils/cartShareUtils';
import { NewOrderModal } from '@/components/cart/NewOrderModal';
import { vpsApiService } from '@/services/vpsApiService';

type EmptyCartProduct = {
    id: string;
    name: string;
    slug?: string;
    images?: string[];
    image_url?: string;
    price_retail?: number;
    price_pix?: number;
    price?: number;
};

type EmptyCartCategory = {
    id?: string;
    name: string;
    count?: number;
    parent_id?: string | null;
};

export default function CartPage() {
    return (
        <QuoteCartProvider>
            <CartPageContent />
        </QuoteCartProvider>
    );
}

function CartPageContent() {
    const { items, removeItem, updateQuantity, subtotal, totalItems, clear } = useCart();
    const cartVolume = useMemo(() => calculateCartVolume(items), [items]);
    const orderCost = useMemo(() => items.reduce((acc, item) => acc + (item.product.price_cost || 0) * item.quantity, 0), [items]);
    const { customer } = useVpsAuth();
    const device = useDeviceType();
    const navigate = useNavigate();
    const [couponOpen, setCouponOpen] = useState(false);
    const [warrantyOpen, setWarrantyOpen] = useState(false);
    const [paySheetOpen, setPaySheetOpen] = useState(false);
    const [presencialOpen, setPresencialOpen] = useState(() => sessionStorage.getItem('mv_cart_presencialOpen') === 'true');
    // Share / Order
    const [budgetCopied, setBudgetCopied] = useState(false);
    const [generatingBudget, setGeneratingBudget] = useState(false);
    const [budgetMode, setBudgetMode] = useState<BudgetTextMode>('separate');
    const [budgetIncludeCalculator, setBudgetIncludeCalculator] = useState(true);
    const [budgetCopyError, setBudgetCopyError] = useState('');
    const [calculatorCopy, setCalculatorCopy] = useState<'idle' | 'busy' | 'done'>('idle');
    const [budgetScope, setBudgetScope] = useState<string>('all');
    const [cartMixedPaymentState, setCartMixedPaymentState] = useState<MixedPaymentState | null>(null);
    const [showNewOrderModal, setShowNewOrderModal] = useState(false);
    const [companyPhone, setCompanyPhone] = useState('');
    const [companyName, setCompanyName] = useState('Mercado do Vale');
    const [companyLogo, setCompanyLogo] = useState<string | null>(null);
    const [emptyCartProducts, setEmptyCartProducts] = useState<EmptyCartProduct[]>([]);
    const [emptyCartCategories, setEmptyCartCategories] = useState<EmptyCartCategory[]>([]);
    const [emptyCartLoading, setEmptyCartLoading] = useState(false);
    const coupon = useCoupon(subtotal / 100, customer?.customer_type);
    const [storeStatus, setStoreStatus] = useState<StoreStatus | null>(null);
    const [warrantyOptions, setWarrantyOptions] = useState<WarrantyOption[]>([]);
    const [selectedWarranty, setSelectedWarranty] = useState<WarrantyOption | null>(() => {
        const saved = sessionStorage.getItem('mv_cart_warranty');
        return saved ? JSON.parse(saved) : null;
    });
    const [hasWarrantyEligibleItem, setHasWarrantyEligibleItem] = useState(false);
    const [referralOpen, setReferralOpen] = useState(false);
    const [referralInput, setReferralInput] = useState(() => sessionStorage.getItem('mv_cart_referralInput') || '');
    const [referralName, setReferralName] = useState(() => sessionStorage.getItem('mv_cart_referralName') || '');
    const [referralError, setReferralError] = useState('');
    const [isVerifyingReferral, setIsVerifyingReferral] = useState(false);
    const [delivery, setDelivery] = useState<DeliveryOption>(() => {
        const saved = sessionStorage.getItem('mv_cart_delivery');
        return saved ? JSON.parse(saved) : { type: 'pickup' };
    });


    const [deliveryOpen, setDeliveryOpen] = useState(false);

    // Soma e Nomes dos itens elegíveis a garantia
    const [eligibleTotal, setEligibleTotal] = useState(0);
    const [eligibleItemNames, setEligibleItemNames] = useState<string>('');
    const [eligibleProductId, setEligibleProductId] = useState<string>('');
    const [eligibleImageUrl, setEligibleImageUrl] = useState<string>('');
    const [eligibleBaseWarrantyDays, setEligibleBaseWarrantyDays] = useState<number>(90);

    // Moedas do Vale (desconto aplicado)
    const [cartCoinDiscount, setCartCoinDiscount] = useState(0);

    const handleCoinDiscountChange = useCallback((discountBrl: number) => {
        setCartCoinDiscount(Math.round(discountBrl * 100));
    }, []);

    const handleCopyBudget = async () => {
        setGeneratingBudget(true);
        setBudgetCopyError('');
        try {
            const text = await generateBudgetText(
                selectedBudgetItems.map(i => ({ product: i.product, unit_price: i.unit_price, quantity: i.quantity })),
                {
                    mode: selectedBudgetItems.length > 1 ? budgetMode : 'separate',
                    totalBudgetCents: selectedBudgetTotalCents,
                    mixedPaymentState: cartMixedPaymentState,
                    includeInstallments: true,
                    includeCalculatorLink: budgetIncludeCalculator,
                    expandSiblingVariants: false,
                }
            );
            await navigator.clipboard.writeText(text);
            setBudgetCopied(true);
            setTimeout(() => setBudgetCopied(false), 2500);
        } catch (e) {
            console.error(e);
            setBudgetCopyError('Não foi possível confirmar o preço no cartão. Confira a conexão e tente novamente.');
        } finally {
            setGeneratingBudget(false);
        }
    };

    const handleCopyFullCalculator = async () => {
        setCalculatorCopy('busy');
        setBudgetCopyError('');
        try {
            const text = await generateFullCalculatorText(
                selectedBudgetItems.map(i => ({ product: i.product, unit_price: i.unit_price, quantity: i.quantity })),
                {
                    totalBudgetCents: selectedBudgetTotalCents,
                    mixedPaymentState: cartMixedPaymentState,
                    includeCalculatorLink: budgetIncludeCalculator,
                }
            );
            await navigator.clipboard.writeText(text);
            setCalculatorCopy('done');
            setTimeout(() => setCalculatorCopy('idle'), 2500);
        } catch (e: any) {
            console.error(e);
            setBudgetCopyError(e?.message || 'Não foi possível copiar a calculadora. Tente novamente.');
            setCalculatorCopy('idle');
        }
    };

    const applyReferral = async () => {
        if (!referralInput.trim()) return;
        setIsVerifyingReferral(true);
        setReferralError('');
        setReferralName('');
        try {
            const { validateReferralCode } = await import('@/services/cashbackService');
            const result = await validateReferralCode(referralInput, customer?.id);
            if (result.valid && result.referrerName) {
                setReferralName(result.referrerName);
            } else {
                setReferralError(result.error || 'Código não encontrado');
            }
        } catch {
            setReferralError('Erro ao validar código');
        } finally {
            setIsVerifyingReferral(false);
        }
    };

    useEffect(() => {
        getStoreStatus().then(setStoreStatus).catch(() => { });
        publicCompanySettingsService.get().then(s => {
            if (s?.extended_warranty_options) {
                setWarrantyOptions(s.extended_warranty_options.filter(o => o.active));
            }
        }).catch(() => { });
        getPublicCompanyData().then(c => {
            setCompanyPhone(c.phone || '');
            setCompanyName(c.name || 'Mercado do Vale');
            setCompanyLogo(c.logo || c.logoUrl || null);
        }).catch(() => { });
    }, []);

    useEffect(() => {
        if (items.length > 0 || emptyCartProducts.length > 0 || emptyCartLoading) return;

        let cancelled = false;
        setEmptyCartLoading(true);

        Promise.all([
            vpsApiService.getProducts({ status: 'active', limit: 4, compact: true }),
            vpsApiService.getCategories(),
        ])
            .then(([products, categories]) => {
                if (cancelled) return;

                setEmptyCartProducts((products || [])
                    .filter(product => product?.id && product?.name)
                    .slice(0, 4));

                setEmptyCartCategories((categories || [])
                    .filter(category => category?.name && !category?.parent_id)
                    .slice(0, 6));
            })
            .catch(() => {
                if (!cancelled) {
                    setEmptyCartProducts([]);
                    setEmptyCartCategories([]);
                }
            })
            .finally(() => {
                if (!cancelled) setEmptyCartLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [emptyCartProducts.length, items.length]);

    useEffect(() => {
        const categoryIds = [...new Set(
            items.map(i => (i.product as any).category_id).filter(Boolean)
        )];
        if (categoryIds.length === 0) {
            setHasWarrantyEligibleItem(false);
            setSelectedWarranty(null);
            return;
        }
        Promise.all(categoryIds.map(id => categoryService.getById(id)))
            .then(categories => {
                const eligibleCategoryIds = categories.filter(cat => cat?.extended_warranty_enabled).map(cat => cat?.id);
                const eligible = eligibleCategoryIds.length > 0;
                setHasWarrantyEligibleItem(eligible);
                if (!eligible) {
                    setSelectedWarranty(null);
                    setEligibleTotal(0);
                    setEligibleItemNames('');
                    setEligibleProductId('');
                    setEligibleImageUrl('');
                } else {
                    let sum = 0;

                    // Separa os itens elegíveis para descobrir o mais caro (o principal)
                    const eligibleItems = items.filter(item => {
                        const catId = (item.product as any).category_id;
                        return eligibleCategoryIds.includes(catId);
                    });

                    console.log('🛡️ [Garantia DEBUG] eligibleCategoryIds (from API):', eligibleCategoryIds);
                    console.log('🛡️ [Garantia DEBUG] eligibleItems (filtered):', eligibleItems.map(i => ({ name: i.product.name, catId: (i.product as any).category_id, price: i.unit_price })));

                    eligibleItems.forEach(item => {
                        sum += item.unit_price * item.quantity;
                    });

                    // O plano principal para a garantia é atrelar ela sempre ao item ELEGÍVEL mais caro (ex: Celular, e não Capa)
                    eligibleItems.sort((a, b) => b.unit_price - a.unit_price);
                    const mainEligible = eligibleItems[0];

                    console.log('🛡️ [Garantia DEBUG] mainEligible (most expensive):', mainEligible?.product.name);

                    setEligibleTotal(sum);
                    setEligibleItemNames(mainEligible?.product.name || '');
                    setEligibleProductId(mainEligible?.product.id || '');
                    setEligibleImageUrl(mainEligible?.product.images?.[0] || '');

                    // Fetch exact warranty days for this product
                    const p = mainEligible?.product as any;
                    if (p) {
                        const wType = p.warranty_type;
                        if (wType === 'brand' && p.brand) {
                            // brand-warranty-phone-v1: celular/tablet usa a garantia de celular da marca
                            brandService.listActive()
                                .then(brands => brandWarrantyDaysForProduct(brands.find(brand => brand.name === p.brand), p.category_id))
                                .then(days => setEligibleBaseWarrantyDays(days || 90));
                        } else if (wType === 'category') {
                            const cat = categories.find(c => c?.id === p.category_id);
                            setEligibleBaseWarrantyDays(cat?.warranty_days || 90);
                        } else if (wType === 'custom' && p.warranty_template_id) {
                            warrantyTemplateService.getById(p.warranty_template_id)
                                .then(template => setEligibleBaseWarrantyDays(template?.duration_days || 90));
                        } else {
                            setEligibleBaseWarrantyDays(90);
                        }
                    }
                }
            })
            .catch(() => setHasWarrantyEligibleItem(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [items.map(i => i.id).join(',')]);


    const firstItem = items[0];
    const variants = useMemo(() => {
        if (!firstItem) return null;
        return extractVariants([firstItem.product]);
    }, [firstItem?.product?.id]);

    const firstItemVariant = useMemo(() => {
        if (!firstItem) return {};
        const specs: Record<string, any> = firstItem.product.specs ?? {};
        const color = specs.color || specs.Cor;
        const ramKey = Object.keys(specs).find(k => k.toLowerCase().includes('ram'));
        const storKey = Object.keys(specs).find(k => {
            const l = k.toLowerCase();
            return l.includes('armaz') || l.includes('storage') || (l.includes('mem') && l.includes('int'));
        });
        return {
            ram: ramKey ? specs[ramKey] : undefined,
            storage: storKey ? specs[storKey] : undefined,
            color: color || undefined,
        };
    }, [firstItem?.product?.id]);

    const warrantyPrice = selectedWarranty ? Math.round(eligibleTotal * selectedWarranty.percentage / 100) : 0;
    const couponDiscount = Math.round(coupon.discount * 100);
    const shippingCost = delivery.type === 'delivery' ? Math.round((delivery.shippingOption?.price ?? 0) * 100) : 0;
    const grandTotal = subtotal + warrantyPrice + shippingCost - couponDiscount - cartCoinDiscount;
    const hasModifiers = warrantyPrice > 0 || couponDiscount > 0 || cartCoinDiscount > 0 || shippingCost > 0;
    const selectedBudgetItems = useMemo(
        () => budgetScope === 'all' ? items : items.filter(item => item.id === budgetScope),
        [budgetScope, items]
    );
    const selectedBudgetTotalCents = useMemo(
        () => budgetScope === 'all'
            ? grandTotal
            : selectedBudgetItems.reduce((sum, item) => sum + item.unit_price * item.quantity, 0),
        [budgetScope, grandTotal, selectedBudgetItems]
    );

    useEffect(() => {
        if (budgetScope !== 'all' && !items.some(item => item.id === budgetScope)) {
            setBudgetScope('all');
            setCartMixedPaymentState(null);
        }
    }, [budgetScope, items]);

    // pix-no-carrinho-v1: o cliente escolhe Pix ou cartão já no carrinho; a escolha chega marcada na tela de pagamento (também depois do login).
    const openOnlineCheckout = (payment: 'mercado_pago_pix' | 'mercado_pago_pro') => {
        try {
            const saved = JSON.parse(sessionStorage.getItem('mv_checkout_form') || '{}');
            sessionStorage.setItem('mv_checkout_form', JSON.stringify({ customer_name: '', customer_phone: '', customer_email: '', ...saved, selected_payment: payment }));
        } catch {
            // sem sessionStorage, a tela de pagamento abre no Pix
        }
        navigate('/checkout', {
            state: {
                selectedWarranty,
                warrantyPrice,
                warrantyProductName: eligibleItemNames,
                warrantyProductId: eligibleProductId,
                warrantyImageUrl: eligibleImageUrl,
                referralCode: referralInput,
                referralName,
                delivery,
            },
        });
    };

    useEffect(() => {
        sessionStorage.setItem('mv_cart_presencialOpen', String(presencialOpen));
        sessionStorage.setItem('mv_cart_referralInput', referralInput);
        sessionStorage.setItem('mv_cart_referralName', referralName);
        sessionStorage.setItem('mv_cart_delivery', JSON.stringify(delivery));
        if (selectedWarranty) {
            sessionStorage.setItem('mv_cart_warranty', JSON.stringify(selectedWarranty));
            sessionStorage.setItem('mv_cart_warrantyPrice', String(warrantyPrice || 0));
            sessionStorage.setItem('mv_cart_warrantyProductId', eligibleProductId || '');
            sessionStorage.setItem('mv_cart_warrantyProductName', `${eligibleItemNames} (Ref: ${eligibleBaseWarrantyDays}d)`);
            sessionStorage.setItem('mv_cart_warrantyImageUrl', eligibleImageUrl || '');
        } else {
            sessionStorage.removeItem('mv_cart_warranty');
            sessionStorage.removeItem('mv_cart_warrantyPrice');
            sessionStorage.removeItem('mv_cart_warrantyProductId');
            sessionStorage.removeItem('mv_cart_warrantyProductName');
            sessionStorage.removeItem('mv_cart_warrantyImageUrl');
        }
    }, [paySheetOpen, presencialOpen, referralInput, referralName, delivery, selectedWarranty, warrantyPrice, eligibleProductId, eligibleItemNames, eligibleImageUrl]);

    // ─── Carrinho vazio ───────────────────────────────────────────────────────
    if (items.length === 0) {
        const whatsappHref = companyPhone
            ? `https://wa.me/55${companyPhone.replace(/\D/g, '')}`
            : '/';

        return (
            <main className="min-h-screen bg-slate-50 px-4 py-6 sm:px-6 lg:px-8">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
                    <section className="overflow-hidden rounded-[2rem] border border-slate-200 bg-white shadow-sm">
                        <div className="grid gap-0 lg:grid-cols-[1.1fr_0.9fr]">
                            <div className="p-6 sm:p-8 lg:p-10">
                                <Link to="/" className="mb-8 inline-flex items-center gap-3">
                                    {companyLogo ? (
                                        <img src={companyLogo} alt={companyName} className="h-12 w-auto object-contain" />
                                    ) : (
                                        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-600">
                                            <Store className="h-6 w-6" />
                                        </span>
                                    )}
                                    <span className="text-sm font-bold uppercase tracking-[0.18em] text-slate-400">{companyName}</span>
                                </Link>

                                <div className="max-w-xl">
                                    <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700">
                                        <ShoppingBag className="h-4 w-4" />
                                        Carrinho vazio
                                    </div>
                                    <h1 className="text-3xl font-black leading-tight text-slate-950 sm:text-4xl">
                                        Continue escolhendo seus produtos
                                    </h1>
                                    <p className="mt-3 text-base leading-7 text-slate-600">
                                        Seu carrinho ainda não tem itens. Veja novidades, navegue por categorias ou fale com a loja para encontrar o produto certo.
                                    </p>

                                    <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                                        <Link
                                            to="/"
                                            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-blue-600 px-5 py-4 text-sm font-bold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 active:scale-95"
                                        >
                                            <Search className="h-4 w-4" />
                                            Ver produtos
                                        </Link>
                                        {companyPhone && (
                                            <a
                                                href={whatsappHref}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm font-bold text-slate-700 transition hover:border-emerald-300 hover:text-emerald-700 active:scale-95"
                                            >
                                                <MessageCircle className="h-4 w-4" />
                                                Falar no WhatsApp
                                            </a>
                                        )}
                                    </div>
                                </div>
                            </div>

                            <div className="border-t border-slate-100 bg-slate-950 p-6 text-white lg:border-l lg:border-t-0 lg:p-8">
                                <div className="flex h-full flex-col justify-between gap-8">
                                    <div>
                                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-200">Atalhos rápidos</p>
                                        <div className="mt-4 grid grid-cols-2 gap-2">
                                            {(emptyCartCategories.length > 0 ? emptyCartCategories : [
                                                { name: 'Celulares' },
                                                { name: 'Acessórios' },
                                                { name: 'Eletrônicos' },
                                                { name: 'Promoções' },
                                            ]).map(category => (
                                                <Link
                                                    key={category.id || category.name}
                                                    to={`/?categoria=${encodeURIComponent(category.name)}`}
                                                    className="group rounded-2xl border border-white/10 bg-white/5 p-4 transition hover:bg-white/10"
                                                >
                                                    <Tag className="mb-3 h-5 w-5 text-blue-200 transition group-hover:text-white" />
                                                    <span className="block text-sm font-bold leading-tight">{category.name}</span>
                                                    {category.count ? (
                                                        <span className="mt-1 block text-xs text-slate-400">{category.count} itens</span>
                                                    ) : null}
                                                </Link>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="rounded-2xl bg-white/10 p-4">
                                        <p className="text-sm font-semibold">Compra fácil pelo WhatsApp</p>
                                        <p className="mt-1 text-sm leading-6 text-slate-300">
                                            Adicione produtos e envie tudo em uma mensagem pronta para atendimento.
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </section>

                    <section className="rounded-[2rem] border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
                        <div className="mb-4 flex items-center justify-between gap-4">
                            <div>
                                <h2 className="text-lg font-black text-slate-950">Sugestões para começar</h2>
                                <p className="text-sm text-slate-500">Produtos ativos do catálogo para você adicionar ao carrinho.</p>
                            </div>
                            <Link to="/" className="hidden text-sm font-bold text-blue-600 hover:text-blue-700 sm:inline-flex">
                                Ver catálogo
                            </Link>
                        </div>

                        {emptyCartLoading ? (
                            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                                {[0, 1, 2, 3].map(index => (
                                    <div key={index} className="rounded-2xl border border-slate-100 p-3">
                                        <div className="aspect-square animate-pulse rounded-xl bg-slate-100" />
                                        <div className="mt-3 h-3 w-4/5 animate-pulse rounded bg-slate-100" />
                                        <div className="mt-2 h-3 w-2/5 animate-pulse rounded bg-slate-100" />
                                    </div>
                                ))}
                            </div>
                        ) : emptyCartProducts.length > 0 ? (
                            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                                {emptyCartProducts.map(product => {
                                    const imageUrl = product.images?.[0] || product.image_url;
                                    const productPrice = product.price_pix || product.price_retail || product.price || 0;
                                    const productHref = product.slug ? `/produto/${product.slug}` : `/produto/${product.id}`;

                                    return (
                                        <Link
                                            key={product.id}
                                            to={productHref}
                                            className="group rounded-2xl border border-slate-100 bg-white p-3 transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg"
                                        >
                                            <div className="aspect-square overflow-hidden rounded-xl bg-slate-100">
                                                {imageUrl ? (
                                                    <img src={imageUrl} alt={product.name} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
                                                ) : (
                                                    <div className="flex h-full w-full items-center justify-center text-slate-300">
                                                        <Package className="h-8 w-8" />
                                                    </div>
                                                )}
                                            </div>
                                            <p className="mt-3 line-clamp-2 min-h-[2.5rem] text-sm font-bold leading-5 text-slate-900">
                                                {product.name}
                                            </p>
                                            {productPrice > 0 && (
                                                <p className="mt-2 text-sm font-black text-blue-600">{formatCurrency(productPrice)}</p>
                                            )}
                                        </Link>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center">
                                <ShoppingBag className="mx-auto h-8 w-8 text-slate-300" />
                                <p className="mt-3 text-sm font-semibold text-slate-700">Não foi possível carregar sugestões agora.</p>
                                <Link to="/" className="mt-4 inline-flex text-sm font-bold text-blue-600 hover:text-blue-700">
                                    Abrir catálogo
                                </Link>
                            </div>
                        )}
                    </section>
                </div>
            </main>
        );
    }

    // ─── Bloco de itens (compartilhado) ──────────────────────────────────────
    const itemsList = (
        <div className="space-y-2.5">
            {items.map(item => (
                <div key={item.id} className="bg-white rounded-2xl p-4 flex items-center gap-3 shadow-sm border border-gray-100 hover:shadow-md transition-shadow">
                    <div className="w-16 h-16 rounded-xl overflow-hidden flex-shrink-0 bg-gray-100">
                        {item.product.images?.[0] ? (
                            <img src={item.product.images[0]} alt={item.product.name} className="w-full h-full object-cover" />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center">
                                <ShoppingBag className="w-6 h-6 text-gray-300" />
                            </div>
                        )}
                    </div>
                    <div className="flex-1 min-w-0">
                        <p className="font-semibold text-gray-900 text-sm leading-tight line-clamp-2">{item.product.name}</p>
                        <p className="text-blue-600 font-bold text-sm mt-1">{formatCurrency(item.unit_price)}</p>
                        {(() => {
                            const specs: Record<string, any> = item.product.specs ?? {};
                            const color = specs.color || specs.Cor;
                            const ramKey = Object.keys(specs).find(k => k.toLowerCase().includes('ram'));
                            const storKey = Object.keys(specs).find(k => {
                                const l = k.toLowerCase();
                                return l.includes('armaz') || l.includes('storage') || (l.includes('mem') && l.includes('int'));
                            });
                            const ram = ramKey ? specs[ramKey] : null;
                            const storage = storKey ? specs[storKey] : null;
                            const sku = item.product.sku;
                            return (
                                <div className="flex flex-wrap gap-1 mt-1">
                                    {item.product.catalog_quote_variants && (
                                        <span className="text-[11px] text-gray-500">Produto com suas variações disponíveis</span>
                                    )}
                                    {color && (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                                            🎨 {color}
                                        </span>
                                    )}
                                    {ram && (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                                            🧠 {ram}
                                        </span>
                                    )}
                                    {storage && (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                                            💾 {storage}
                                        </span>
                                    )}
                                    {!item.product.catalog_quote_variants && cartVariationText(item.product) && (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">
                                            {cartVariationText(item.product)}
                                        </span>
                                    )}
                                    {sku && (
                                        <span className="inline-flex items-center gap-1 text-[11px] text-gray-400 bg-gray-50 border border-gray-200 px-2 py-0.5 rounded-full font-mono">
                                            {sku}
                                        </span>
                                    )}
                                    {(item.comboSelections || []).map(selection => (
                                        <span key={selection.group_key} className="inline-flex items-center gap-1 text-[11px] text-orange-700 bg-orange-50 border border-orange-100 px-2 py-0.5 rounded-full">
                                            {selection.label}: {selection.option?.name || selection.option?.sku}
                                        </span>
                                    ))}
                                </div>
                            );
                        })()}
                    </div>
                    <div className="flex flex-col items-end gap-2 flex-shrink-0">
                        <p className="font-bold text-gray-900 text-sm">{formatCurrency(item.unit_price * item.quantity)}</p>
                        <div className="flex items-center gap-0.5 bg-gray-100 rounded-xl p-1">
                            <button onClick={() => updateQuantity(item.id, item.quantity - 1)}
                                className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shadow-sm active:scale-90 transition-transform">
                                <Minus className="w-3.5 h-3.5 text-gray-600" />
                            </button>
                            <span className="w-8 text-center text-sm font-bold">{item.quantity}</span>
                            <button onClick={() => updateQuantity(item.id, item.quantity + 1)}
                                className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shadow-sm active:scale-90 transition-transform">
                                <Plus className="w-3.5 h-3.5 text-gray-600" />
                            </button>
                        </div>
                        <button onClick={() => removeItem(item.id)} className="p-1.5 text-red-300 hover:text-red-500 active:scale-90 transition-all rounded-lg">
                            <Trash2 className="w-4 h-4" />
                        </button>
                    </div>
                </div>
            ))}
        </div>
    );

    const continueShoppingBtn = (
        <Link
            to="/"
            className="flex items-center justify-center gap-2 w-full py-3.5 mt-2 rounded-2xl border-2 border-dashed border-gray-200 text-gray-500 font-medium hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50/50 transition-all group"
        >
            <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
            Continuar comprando
        </Link>
    );

    // ─── Garantia + Cupom (compartilhado) ────────────────────────────────────
    const optionsPanel = (
        <div className="space-y-3">
            {warrantyOptions.length > 0 && hasWarrantyEligibleItem && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <button
                        onClick={() => setWarrantyOpen(o => !o)}
                        className="w-full flex items-center justify-between px-4 py-4 active:bg-gray-50 transition-colors"
                    >
                        <span className="flex items-center gap-2.5">
                            <div className="w-8 h-8 bg-blue-100 rounded-xl flex items-center justify-center">
                                <Shield className="w-4 h-4 text-blue-600" />
                            </div>
                            {selectedWarranty
                                ? <span className="text-sm font-semibold text-blue-700">✅ Garantia +{selectedWarranty.months}m</span>
                                : <span className="text-sm font-medium text-gray-700">Garantia Estendida</span>
                            }
                        </span>
                        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${warrantyOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {warrantyOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-gray-100 bg-gray-50/50">
                            <select
                                value={selectedWarranty?.months || ''}
                                onChange={e => {
                                    const opt = warrantyOptions.find(o => o.months === Number(e.target.value));
                                    setSelectedWarranty(opt || null);
                                }}
                                style={{ fontSize: '16px' }}
                                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm bg-white focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all"
                            >
                                <option value="">Sem garantia estendida</option>
                                {warrantyOptions.sort((a, b) => a.months - b.months).map(opt => {
                                    const cost = Math.round((eligibleTotal * opt.percentage) / 100);
                                    return <option key={opt.months} value={opt.months}>+{opt.months} Meses (+ {formatCurrency(cost)})</option>;
                                })}
                            </select>
                        </div>
                    )}
                </div>
            )}

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <button
                    onClick={() => setCouponOpen(o => !o)}
                    className="w-full flex items-center justify-between px-4 py-4 active:bg-gray-50 transition-colors"
                >
                    <span className="flex items-center gap-2.5">
                        <div className="w-8 h-8 bg-orange-100 rounded-xl flex items-center justify-center">
                            <Tag className="w-4 h-4 text-orange-500" />
                        </div>
                        {coupon.appliedCoupon
                            ? <span className="text-sm font-semibold text-green-700">✅ {coupon.appliedCoupon.code} aplicado</span>
                            : <span className="text-sm font-medium text-gray-700">Tenho um cupom de desconto</span>
                        }
                    </span>
                    <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${couponOpen ? 'rotate-180' : ''}`} />
                </button>
                {couponOpen && (
                    <div className="px-4 pb-4 pt-2 border-t border-gray-100 bg-gray-50/50">
                        {coupon.appliedCoupon ? (
                            <div className="flex items-center justify-between bg-green-50 border border-green-200 rounded-xl px-4 py-3">
                                <span className="text-sm text-green-800 font-medium">✅ <strong>{coupon.appliedCoupon.code}</strong></span>
                                <button onClick={coupon.clear} className="text-sm text-green-600 font-semibold underline">Remover</button>
                            </div>
                        ) : (
                            <div className="flex gap-2">
                                <input
                                    value={coupon.code}
                                    onChange={e => coupon.setCode(e.target.value.toUpperCase())}
                                    onKeyDown={e => e.key === 'Enter' && coupon.apply()}
                                    placeholder="CÓDIGO DO CUPOM"
                                    autoFocus
                                    style={{ fontSize: '16px' }}
                                    className="flex-1 px-4 py-3 border-2 border-gray-200 rounded-xl focus:border-blue-500 focus:outline-none font-mono uppercase bg-white"
                                />
                                <button
                                    onClick={coupon.apply}
                                    disabled={coupon.isLoading || !coupon.code}
                                    className="px-5 py-3 bg-blue-600 text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
                                >
                                    {coupon.isLoading ? '...' : 'OK'}
                                </button>
                            </div>
                        )}
                        {coupon.error && <p className="text-xs text-red-500 mt-2">{coupon.error}</p>}
                    </div>
                )}
            </div>

            {/* ── Indicação ── */}
            {(!customer || customer.customer_type !== 'ADMIN') && (
                <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                    <button
                        onClick={() => setReferralOpen(o => !o)}
                        className="w-full flex items-center justify-between px-4 py-4 active:bg-gray-50 transition-colors"
                    >
                        <span className="flex items-center gap-2.5">
                            <div className="w-8 h-8 bg-emerald-100 rounded-xl flex items-center justify-center">
                                <span className="text-base leading-none">🤝</span>
                            </div>
                            {referralName
                                ? <span className="text-sm font-semibold text-emerald-700">✅ Indicado por: <strong>{referralName}</strong></span>
                                : <span className="text-sm font-medium text-gray-700">Fui indicado por um amigo (Código)</span>
                            }
                        </span>
                        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${referralOpen ? 'rotate-180' : ''}`} />
                    </button>
                    {referralOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-gray-100 bg-gray-50/50 space-y-2">
                            {/* Gate de login: indicação e moedas requerem conta */}
                            {!customer ? (
                                <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
                                    <span className="text-lg leading-none mt-0.5">🔒</span>
                                    <div className="flex-1">
                                        <p className="text-sm font-semibold text-amber-800">Login necessário</p>
                                        <p className="text-xs text-amber-700 mt-0.5">Para garantir sua indicação e ganhar Moedas do Vale, você precisa estar logado.</p>
                                        <a href="/cliente/login?next=/carrinho" className="inline-block mt-2 text-xs font-bold text-amber-800 underline">Fazer login →</a>
                                    </div>
                                </div>
                            ) : referralName ? (
                                <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">
                                    <span className="text-sm text-emerald-800 font-medium">✅ Indicado por: <strong>{referralName}</strong></span>
                                    <button onClick={() => { setReferralInput(''); setReferralName(''); setReferralError(''); }} className="text-sm text-emerald-600 font-semibold underline">Remover</button>
                                </div>
                            ) : (
                                <div className="flex gap-2">
                                    <input
                                        value={referralInput}
                                        onChange={e => { setReferralInput(e.target.value.toUpperCase()); setReferralError(''); }}
                                        onKeyDown={e => e.key === 'Enter' && applyReferral()}
                                        placeholder="CÓDIGO DE INDICAÇÃO"
                                        style={{ fontSize: '16px' }}
                                        className={`flex-1 px-4 py-3 border-2 rounded-xl focus:outline-none font-mono uppercase bg-white ${referralError ? 'border-red-400' : 'border-gray-200 focus:border-emerald-500'}`}
                                    />
                                    <button
                                        onClick={applyReferral}
                                        disabled={isVerifyingReferral || !referralInput}
                                        className="px-5 py-3 bg-emerald-600 text-white text-sm font-bold rounded-xl active:scale-95 transition-transform disabled:opacity-50"
                                    >
                                        {isVerifyingReferral ? '...' : 'OK'}
                                    </button>
                                </div>
                            )}
                            {referralError && <p className="text-xs text-red-500">{referralError}</p>}
                            {customer && !referralName && !referralError && !isVerifyingReferral && (
                                <p className="text-xs text-gray-400">Mande o código de quem te indicou para que ele ganhe Moedas do Vale!</p>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* ── Opção de Entrega ── */}
            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                <button
                    onClick={() => setDeliveryOpen(o => !o)}
                    className="w-full flex items-center justify-between px-4 py-4 active:bg-gray-50 transition-colors"
                >
                    <span className="flex items-center gap-2.5">
                        <div className="w-8 h-8 bg-blue-100 rounded-xl flex items-center justify-center">
                            <MapPin className="w-4 h-4 text-blue-500" />
                        </div>
                        <span className="text-sm font-medium text-gray-700">
                            Opções de Entrega
                        </span>
                    </span>
                    <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${deliveryOpen ? 'rotate-180' : ''}`} />
                </button>
                {deliveryOpen && (
                    <div className="px-4 pb-4 pt-2 border-t border-gray-100 bg-gray-50/50">
                        <DeliveryOptions
                            selected={delivery}
                            onSelect={setDelivery}
                            storeStatus={storeStatus}
                            subtotal={subtotal}
                            cartVolume={cartVolume}
                            orderCost={orderCost}
                        />
                    </div>
                )}
            </div>
        </div>
    );

    // ─── Painel de resumo + pagamento (compartilhado) ─────────────────────────
    const adminBudgetPanel = customer?.customer_type === 'ADMIN' && (
        <div className="space-y-3 rounded-2xl border border-blue-200 bg-white p-3 shadow-sm">
            <div className="flex items-start justify-between gap-3 px-1">
                <div>
                    <p className="text-sm font-black text-slate-900">Parcelamento para compartilhar</p>
                    <p className="mt-0.5 text-xs text-slate-500">Escolha o conteúdo e selecione uma parcela na tabela.</p>
                </div>
                <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-blue-700">
                    Orçamento
                </span>
            </div>

            {items.length > 1 && (
                <label className="block rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                    <span className="mb-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                        Calcular e compartilhar
                    </span>
                    <select
                        aria-label="Itens do orçamento"
                        value={budgetScope}
                        onChange={(event) => {
                            setBudgetScope(event.target.value);
                            setCartMixedPaymentState(null);
                        }}
                        className="w-full bg-transparent text-sm font-bold text-slate-800 outline-none"
                    >
                        <option value="all">Todos os itens do carrinho</option>
                        {items.map(item => (
                            <option key={item.id} value={item.id}>
                                {item.product.name}{item.quantity > 1 ? ` (${item.quantity} un.)` : ''} — {formatCurrency(item.unit_price * item.quantity)}
                            </option>
                        ))}
                    </select>
                </label>
            )}

            {budgetScope === 'all' && items.length > 1 && (
                <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
                    <button
                        type="button"
                        onClick={() => setBudgetMode('separate')}
                        className={`rounded-xl px-3 py-2 text-xs font-bold transition ${budgetMode === 'separate' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'}`}
                    >
                        Itens separados
                    </button>
                    <button
                        type="button"
                        onClick={() => setBudgetMode('total')}
                        className={`rounded-xl px-3 py-2 text-xs font-bold transition ${budgetMode === 'total' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600'}`}
                    >
                        Somar tudo
                    </button>
                </div>
            )}

            <MixedPaymentSimulator
                key={budgetScope}
                totalPrice={selectedBudgetTotalCents}
                onChange={setCartMixedPaymentState}
            />

            <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700">
                    <input
                        type="checkbox"
                        checked={budgetIncludeCalculator}
                        onChange={(event) => setBudgetIncludeCalculator(event.target.checked)}
                        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                    Incluir calculadora
                </label>
                <button
                    type="button"
                    onClick={() => void handleCopyFullCalculator()}
                    disabled={calculatorCopy === 'busy' || selectedBudgetItems.length === 0}
                    title="Copia aparelho, memória, cores, à vista, entrada e parcelas de 1x a 12x"
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-white px-3 py-2 text-xs font-bold text-blue-700 transition hover:bg-blue-50 active:scale-95 disabled:opacity-60"
                >
                    {calculatorCopy === 'done' ? <Check className="h-4 w-4 text-green-600" /> : <Calculator className="h-4 w-4" />}
                    {calculatorCopy === 'busy' ? 'Gerando...' : calculatorCopy === 'done' ? 'Copiado!' : 'Copiar calculadora'}
                </button>
            </div>
            <button
                onClick={handleCopyBudget}
                disabled={generatingBudget || selectedBudgetItems.length === 0}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-blue-300 bg-blue-50/60 py-3 text-sm font-medium text-blue-700 transition-all hover:bg-blue-100 active:scale-95 disabled:opacity-60"
            >
                {budgetCopied ? <Check className="h-4 w-4 text-green-600" /> : <ClipboardCopy className="h-4 w-4" />}
                {generatingBudget ? 'Gerando...' : budgetCopied ? 'Copiado!' : '📋 Copiar opção para o cliente'}
            </button>
            {budgetCopyError && <p role="alert" className="text-xs font-semibold text-red-700">{budgetCopyError}</p>}
        </div>
    );

    const summaryPanel = (
        <div className="space-y-3">
            {/* Resumo */}
            <div className="bg-gradient-to-br from-blue-600 to-indigo-700 rounded-2xl shadow-lg px-5 py-4 text-white">
                {hasModifiers && (
                    <div className="space-y-1.5 mb-3 pb-3 border-b border-white/20">
                        <div className="flex justify-between text-sm text-blue-100">
                            <span>Subtotal ({totalItems} {totalItems === 1 ? 'item' : 'itens'})</span>
                            <span>{formatCurrency(subtotal)}</span>
                        </div>
                        {shippingCost > 0 && (
                            <div className="flex justify-between text-sm text-blue-100">
                                <span>Frete ({delivery.shippingOption?.name})</span>
                                <span className="text-white">+ {formatCurrency(shippingCost)}</span>
                            </div>
                        )}
                        {warrantyPrice > 0 && (
                            <div className="flex justify-between text-sm text-blue-100">
                                <span>Garantia (+{selectedWarranty?.months}m)</span>
                                <span className="text-white">+ {formatCurrency(warrantyPrice)}</span>
                            </div>
                        )}
                        {couponDiscount > 0 && (
                            <div className="flex justify-between text-sm text-blue-100">
                                <span>Cupom ({coupon.appliedCoupon?.code})</span>
                                <span className="text-green-300">- {formatCurrency(couponDiscount)}</span>
                            </div>
                        )}
                        {cartCoinDiscount > 0 && (
                            <div className="flex justify-between text-sm text-blue-100">
                                <span>Moedas do Vale</span>
                                <span className="text-amber-300">- {formatCurrency(cartCoinDiscount)}</span>
                            </div>
                        )}
                    </div>
                )}
                <div className="flex justify-between items-end">
                    <div>
                        <p className="text-blue-200 text-xs font-medium uppercase tracking-wide">Total do pedido</p>
                        <p className="text-3xl font-extrabold mt-0.5">{formatCurrency(grandTotal)}</p>
                    </div>
                    <Sparkles className="w-8 h-8 text-white/20" />
                </div>
            </div>

            {/* Opções de pagamento */}
            <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest px-1">Como deseja pagar?</p>

            <button
                type="button"
                onClick={() => openOnlineCheckout('mercado_pago_pix')}
                className="w-full flex items-center justify-between px-4 py-4 border-2 border-emerald-300 rounded-2xl bg-emerald-50/40 shadow-sm active:bg-emerald-50 hover:bg-emerald-50 transition-colors text-left"
            >
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-600 flex items-center justify-center shadow-sm">
                        <QrCode className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                        <p className="font-bold text-sm text-gray-900">Pagar com Pix</p>
                        <p className="text-xs text-gray-500 mt-0.5">
                            {customer ? 'QR Code ou copia e cola, aprovação na hora' : 'Só nome e WhatsApp, sem precisar de conta'}
                        </p>
                    </div>
                </div>
                <ArrowRight className="w-4 h-4 text-gray-400" />
            </button>


            <div className="border border-gray-200 rounded-2xl overflow-hidden bg-white shadow-sm">
                <button
                    onClick={() => setPresencialOpen(o => !o)}
                    className="w-full flex items-center justify-between px-4 py-4 active:bg-gray-50 hover:bg-gray-50 transition-colors"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center shadow-sm">
                            <MapPin className="w-5 h-5 text-white" />
                        </div>
                        <div className="text-left">
                            <p className="font-bold text-sm text-gray-900">Pague na entrega</p>
                            <p className="text-xs text-gray-400 mt-0.5">Petrolina-PE e Juazeiro-BA</p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-green-600 bg-green-100 px-2 py-0.5 rounded-full">Popular</span>
                        <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform duration-200 ${presencialOpen ? 'rotate-180' : ''}`} />
                    </div>
                </button>
                {presencialOpen && firstItem && variants && (
                    <div className="border-t border-gray-100 px-4 pb-5 pt-4 bg-gray-50/40">
                        <QuoteModal
                            product={firstItem.product}
                            variants={variants}
                            isOpen={true}
                            onClose={() => { }}
                            inline
                            initialVariant={firstItemVariant}
                            totalOverride={grandTotal}
                            selectedWarranty={selectedWarranty}
                            onWarrantyChange={setSelectedWarranty}
                            selectedDelivery={delivery}
                            onDeliveryChange={setDelivery}
                            externalCouponCode={coupon.appliedCoupon?.code}
                            externalCouponDiscount={couponDiscount}
                            externalReferralCode={referralInput}
                            externalReferralName={referralName}
                            externalWarrantyPrice={warrantyPrice}
                            externalWarrantyProductName={`${eligibleItemNames} (Ref: ${eligibleBaseWarrantyDays}d)`}
                            externalWarrantyProductId={eligibleProductId}
                            externalWarrantyImageUrl={eligibleImageUrl}
                            onCoinDiscountChange={handleCoinDiscountChange}
                        />
                    </div>
                )}
            </div>

            <button
                onClick={() => openOnlineCheckout('mercado_pago_pro')}
                className="w-full flex items-center justify-between px-4 py-4 border border-gray-200 rounded-2xl bg-white shadow-sm active:bg-gray-50 hover:bg-gray-50 transition-colors text-left"
            >
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-sm">
                        <CreditCard className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0 flex-1 text-left">
                        <p className="font-bold text-sm text-gray-900">Cartão de crédito online</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                            {customer ? 'Parcele pelo Mercado Pago' : 'Mercado Pago, sem precisar de conta'}
                        </p>
                    </div>
                </div>
                <ArrowRight className="w-4 h-4 text-gray-400" />
            </button>

            <div className="flex gap-3 bg-amber-50 border border-amber-300 rounded-2xl px-4 py-3">
                <span className="text-xl leading-none mt-0.5 flex-shrink-0">⚠️</span>
                <div>
                    <p className="text-xs font-bold text-amber-800 uppercase tracking-wide">Atenção</p>
                    <p className="text-xs text-amber-700 mt-0.5 leading-relaxed">
                        Taxas de parcelamento online são <strong>maiores</strong> que no pagamento presencial na loja.
                    </p>
                </div>
            </div>

            {/* ── Botão ADMIN: Copiar Orçamento ── */}
            {adminBudgetPanel}

            {/* ── Botão Novo Pedido (cliente) ── */}
            {customer?.customer_type !== 'ADMIN' && (
                <button
                    onClick={() => setShowNewOrderModal(true)}
                    className="w-full flex items-center justify-between px-4 py-4 border border-green-200 rounded-2xl text-left hover:border-green-400 hover:bg-green-50/30 active:bg-green-50 transition-colors"
                >
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center">
                            <MessageCircle className="w-5 h-5 text-white" />
                        </div>
                        <div>
                            <p className="font-bold text-sm text-gray-900">Pedir pelo WhatsApp</p>
                            <p className="text-xs text-gray-400">Sem precisar de conta</p>
                        </div>
                    </div>
                    <ArrowRight className="w-4 h-4 text-gray-400" />
                </button>
            )}
        </div>
    );

    // ─── Store status banner ──────────────────────────────────────────────────
    const statusBanner = storeStatus && storeStatus.status !== 'open' && (
        <div className={`flex items-start gap-3 px-4 py-3 rounded-2xl text-sm ${storeStatus.status === 'closing_soon'
            ? 'bg-amber-50 text-amber-800 border border-amber-200'
            : 'bg-gray-100 text-gray-700'
            }`}>
            <span className="text-lg">{storeStatus.status === 'closing_soon' ? '⚠️' : '🕒'}</span>
            <div>
                <p className="font-semibold text-sm">{storeStatus.message}</p>
                <p className="text-xs opacity-75 mt-0.5">{storeStatus.actionMessage}</p>
            </div>
        </div>
    );

    // ─── HEADER ───────────────────────────────────────────────────────────────
    const header = (
        <div className="bg-white border-b sticky top-0 z-20">
            <div className="flex items-center justify-between px-4 py-3.5 max-w-7xl mx-auto">
                <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-xl flex items-center justify-center">
                        <ShoppingBag className="w-4 h-4 text-white" />
                    </div>
                    <div>
                        <h1 className="text-base font-bold text-gray-900 leading-none">Meu Carrinho</h1>
                        <p className="text-[11px] text-gray-400 mt-0.5">{totalItems} {totalItems === 1 ? 'item' : 'itens'}</p>
                    </div>
                </div>
                <button onClick={clear} className="text-xs text-red-400 font-medium px-3 py-2 rounded-xl active:bg-red-50 hover:bg-red-50 transition-colors">
                    Limpar tudo
                </button>
            </div>
        </div>
    );

    // ═══════════════════════════════════════════════════════════
    // 📱 MOBILE — barra fixa + bottom sheet
    // ═══════════════════════════════════════════════════════════
    if (device === 'mobile') {
        return (
            <div className="min-h-screen bg-gray-50">
                {header}
                <main className="px-4 pt-4 pb-44 space-y-3">
                    {statusBanner}
                    {itemsList}

                    {/* ── Botão ADMIN: Copiar Orçamento ── */}
                    {adminBudgetPanel}

                    {continueShoppingBtn}
                    {optionsPanel}
                    {hasModifiers && (
                        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 px-4 py-3 space-y-1.5">
                            <div className="flex justify-between text-sm text-gray-500">
                                <span>Subtotal</span><span>{formatCurrency(subtotal)}</span>
                            </div>
                            {warrantyPrice > 0 && <div className="flex justify-between text-sm text-blue-600"><span>Garantia</span><span>+ {formatCurrency(warrantyPrice)}</span></div>}
                            {couponDiscount > 0 && <div className="flex justify-between text-sm text-green-600"><span>Cupom</span><span>- {formatCurrency(couponDiscount)}</span></div>}
                        </div>
                    )}
                </main>

                {/* Bottom Sheet de pagamento */}
                {paySheetOpen && (
                    <>
                        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-30" onClick={() => setPaySheetOpen(false)} />
                        <div className="fixed bottom-0 left-0 right-0 z-40 bg-white rounded-t-3xl shadow-2xl flex flex-col max-h-[85vh]">
                            {/* Handle bar */}
                            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mt-3 mb-1 flex-shrink-0" />
                            {/* Header fixo */}
                            <div className="flex items-center justify-between px-5 pt-3 pb-3 border-b flex-shrink-0">
                                <h2 className="font-bold text-gray-900 text-base">Como deseja pagar?</h2>
                                <button onClick={() => setPaySheetOpen(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
                                    <X className="w-4 h-4 text-gray-600" />
                                </button>
                            </div>
                            {/* Conteúdo rolável */}
                            <div className="overflow-y-auto flex-1 px-4 py-4 space-y-3 pb-10">
                                <button
                                    type="button"
                                    onClick={() => openOnlineCheckout('mercado_pago_pix')}
                                    className="w-full flex items-center justify-between px-4 py-4 border-2 border-emerald-300 rounded-2xl bg-emerald-50/40 shadow-sm active:bg-emerald-50 hover:bg-emerald-50 transition-colors text-left"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-400 to-emerald-600 flex items-center justify-center shadow-sm">
                                            <QrCode className="w-5 h-5 text-white" />
                                        </div>
                                        <div className="min-w-0 flex-1 text-left">
                                            <p className="font-bold text-sm text-gray-900">Pagar com Pix</p>
                                            <p className="text-xs text-gray-500 mt-0.5">
                                                {customer ? 'QR Code ou copia e cola, aprovação na hora' : 'Só nome e WhatsApp, sem precisar de conta'}
                                            </p>
                                        </div>
                                    </div>
                                    <ArrowRight className="w-4 h-4 text-gray-400" />
                                </button>

                                <div className="border border-gray-200 rounded-2xl overflow-hidden">
                                    <button onClick={() => setPresencialOpen(o => !o)} className="w-full flex items-center justify-between px-4 py-4 active:bg-gray-50">
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400 to-green-600 flex items-center justify-center">
                                                <MapPin className="w-5 h-5 text-white" />
                                            </div>
                                            <div className="text-left">
                                                <p className="font-bold text-sm text-gray-900">Pague na entrega</p>
                                                <p className="text-xs text-gray-400">Petrolina-PE e Juazeiro-BA</p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-[10px] font-bold text-green-600 bg-green-100 px-2 py-0.5 rounded-full">Popular</span>
                                            <ChevronUp className={`w-4 h-4 text-gray-400 transition-transform ${presencialOpen ? '' : 'rotate-180'}`} />
                                        </div>
                                    </button>
                                    {presencialOpen && firstItem && variants && (
                                        <div className="border-t border-gray-100 px-4 pb-5 pt-4 bg-gray-50/50">
                                            <QuoteModal
                                                product={firstItem.product}
                                                variants={variants}
                                                isOpen={true}
                                                onClose={() => { }}
                                                inline
                                                initialVariant={firstItemVariant}
                                                totalOverride={grandTotal}
                                                selectedWarranty={selectedWarranty}
                                                onWarrantyChange={setSelectedWarranty}
                                                selectedDelivery={delivery}
                                                onDeliveryChange={setDelivery}
                                                externalCouponCode={coupon.appliedCoupon?.code}
                                                externalCouponDiscount={couponDiscount}
                                                externalReferralCode={referralInput}
                                                externalReferralName={referralName}
                                                externalWarrantyPrice={warrantyPrice}
                                                externalWarrantyProductName={eligibleItemNames}
                                                externalWarrantyProductId={eligibleProductId}
                                                externalWarrantyImageUrl={eligibleImageUrl}
                                                onCoinDiscountChange={handleCoinDiscountChange}
                                            />
                                        </div>
                                    )}
                                </div>
                                <button
                                    onClick={() => openOnlineCheckout('mercado_pago_pro')}
                                    className="w-full flex items-center justify-between px-4 py-4 border border-gray-200 rounded-2xl active:bg-gray-50 text-left"
                                >
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center">
                                            <CreditCard className="w-5 h-5 text-white" />
                                        </div>
                                        <div className="min-w-0 flex-1 text-left">
                                            <p className="font-bold text-sm text-gray-900">Cartão de crédito online</p>
                                            <p className="text-xs text-gray-400">{customer ? 'Parcele pelo Mercado Pago' : 'Mercado Pago, sem precisar de conta'}</p>
                                        </div>
                                    </div>
                                    <ArrowRight className="w-4 h-4 text-gray-400" />
                                </button>

                                {/* Botão Novo Pedido via WhatsApp (cliente) */}
                                {customer?.customer_type !== 'ADMIN' && (
                                    <button
                                        onClick={() => setShowNewOrderModal(true)}
                                        className="w-full flex items-center justify-between px-4 py-4 border border-green-200 rounded-2xl active:bg-green-50 text-left hover:border-green-400 transition-colors"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center">
                                                <MessageCircle className="w-5 h-5 text-white" />
                                            </div>
                                            <div>
                                                <p className="font-bold text-sm text-gray-900">Pedir pelo WhatsApp</p>
                                                <p className="text-xs text-gray-400">Sem precisar de conta</p>
                                            </div>
                                        </div>
                                        <ArrowRight className="w-4 h-4 text-gray-400" />
                                    </button>
                                )}
                            </div>
                        </div>
                    </>
                )}

                {/* Barra fixa */}
                <div className="fixed bottom-0 left-0 right-0 z-30 bg-white border-t shadow-2xl px-4 py-3">
                    {hasModifiers && (
                        <p className="text-xs text-gray-400 text-center mb-1.5">
                            {formatCurrency(subtotal)}{warrantyPrice > 0 ? ` + garantia` : ''}{couponDiscount > 0 ? ` - cupom` : ''}{cartCoinDiscount > 0 ? ` - moedas` : ''}
                        </p>
                    )}
                    <button
                        onClick={() => setPaySheetOpen(true)}
                        className="w-full bg-gradient-to-r from-blue-600 to-indigo-700 text-white rounded-2xl py-4 flex items-center justify-between px-5 active:scale-[0.98] transition-transform shadow-lg"
                    >
                        <div className="text-left">
                            <p className="text-xs text-blue-200 font-medium">Total do pedido</p>
                            <p className="text-xl font-extrabold">{formatCurrency(grandTotal)}</p>
                        </div>
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-bold">Pagar</span>
                            <div className="w-8 h-8 bg-white/20 rounded-xl flex items-center justify-center">
                                <Sparkles className="w-4 h-4" />
                            </div>
                        </div>
                    </button>
                </div>

                {/* Modal Novo Pedido */}
                {showNewOrderModal && (
                    <NewOrderModal
                        items={items}
                        delivery={delivery}
                        paymentLabel={
                            delivery.type === 'delivery'
                                ? (delivery.shippingOption?.name ?? 'Entrega')
                                : 'Retirada na loja'
                        }
                        grandTotal={grandTotal}
                        whatsappNumber={companyPhone}
                        onClose={() => setShowNewOrderModal(false)}
                    />
                )}
            </div>
        );
    }

    // ═══════════════════════════════════════════════════════════
    // 📟 TABLET — coluna única com resumo em card inline
    // ═══════════════════════════════════════════════════════════
    if (device === 'tablet') {
        return (
            <div className="min-h-screen bg-gray-50">
                {header}
                <main className="max-w-2xl mx-auto px-6 py-6 space-y-4">
                    {statusBanner}
                    {itemsList}
                    {continueShoppingBtn}
                    {optionsPanel}
                    {summaryPanel}
                </main>
                {showNewOrderModal && (
                    <NewOrderModal
                        items={items}
                        delivery={delivery}
                        paymentLabel={delivery.type === 'delivery' ? (delivery.shippingOption?.name ?? 'Entrega') : 'Retirada na loja'}
                        grandTotal={grandTotal}
                        whatsappNumber={companyPhone}
                        onClose={() => setShowNewOrderModal(false)}
                    />
                )}
            </div>
        );
    }

    // ═══════════════════════════════════════════════════════════
    // 🖥️ DESKTOP — duas colunas
    // ═══════════════════════════════════════════════════════════
    return (
        <div className="min-h-screen bg-gray-50">
            {header}
            <main className="max-w-6xl mx-auto px-8 py-8">
                <div className="grid grid-cols-[1fr_380px] gap-8 items-start">

                    {/* Coluna esquerda — itens + opções */}
                    <div className="space-y-4">
                        {statusBanner}
                        <h2 className="text-sm font-bold text-gray-400 uppercase tracking-widest px-1">Seus itens</h2>
                        {itemsList}
                        {continueShoppingBtn}
                        {optionsPanel}
                    </div>

                    {/* Coluna direita — resumo + pagamento sticky */}
                    <div className="sticky top-24 space-y-3">
                        {summaryPanel}
                    </div>
                </div>
            </main>
            {showNewOrderModal && (
                <NewOrderModal
                    items={items}
                    delivery={delivery}
                    paymentLabel={delivery.type === 'delivery' ? (delivery.shippingOption?.name ?? 'Entrega') : 'Retirada na loja'}
                    grandTotal={grandTotal}
                    whatsappNumber={companyPhone}
                    onClose={() => setShowNewOrderModal(false)}
                />
            )}
        </div>
    );
}
