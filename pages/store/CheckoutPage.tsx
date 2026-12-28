/**
 * CheckoutPage — Dados do cliente + entrega + método de pagamento
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useCart } from '@/contexts/CartContext';
import { cartVariationText } from './productVariantAttribute.js';
import { createOrder, createGuestOrder } from '@/services/orderService';
import { paymentIntegrationService } from '@/services/paymentIntegrationService';
import type { PublicCheckoutPaymentIntegration } from '@/services/paymentIntegrationService';
import { formatCurrency, calculateCartVolume } from '@/utils/saleCalculations';
import type { MercadoPagoCardFormData, OrderPaymentMethod, OrderShippingAddress, PaymentGateway } from '@/types/order';
import MercadoPagoCardBrick from '@/components/payment/MercadoPagoCardBrick';
import { CreditCard, ChevronRight, Loader2, User } from 'lucide-react';
import { useVpsAuth } from '@/contexts/VpsAuthContext';
import { DeliveryOptions, type DeliveryOption } from '@/components/catalog/DeliveryOptions';
import { getStoreStatus, type StoreStatus } from '@/utils/storeStatus';

interface CheckoutForm {
    customer_name: string;
    customer_phone: string;
    customer_email: string;
    selected_payment: string; // 'pix', 'on_delivery' or gateway names ('mercado_pago' etc)
}

const INITIAL_FORM: CheckoutForm = {
    customer_name: '',
    customer_phone: '',
    customer_email: '',
    selected_payment: 'pix',
};

export default function CheckoutPage() {
    const { items, subtotal, clear, isHydrated } = useCart();
    const { customer, isLoading: isAuthLoading } = useVpsAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const state = location.state as {
        selectedWarranty?: any,
        warrantyPrice?: number,
        warrantyProductName?: string,
        warrantyProductId?: string,
        warrantyImageUrl?: string,
        referralCode?: string,
        referralName?: string,
        delivery?: DeliveryOption,
    } || {};

    const [form, setForm] = useState<CheckoutForm>(() => {
        let base = INITIAL_FORM;
        const saved = sessionStorage.getItem('mv_checkout_form');
        if (saved) {
            try { base = JSON.parse(saved); } catch (e) { }
        }
        return base;
    });

    useEffect(() => {
        sessionStorage.setItem('mv_checkout_form', JSON.stringify(form));
    }, [form]);
    const [delivery, setDelivery] = useState<DeliveryOption>(() => {
        if (state.delivery?.type) return state.delivery;
        const saved = sessionStorage.getItem('mv_cart_delivery');
        if (saved) {
            try {
                const parsed = JSON.parse(saved) as DeliveryOption;
                if (parsed.type === 'pickup' || parsed.type === 'delivery') return parsed;
            } catch {
                // Ignora estado local inválido e usa retirada como padrão seguro.
            }
        }
        return { type: 'pickup' };
    });
    const [storeStatus, setStoreStatus] = useState<StoreStatus | null>(null);
    const [submitting, setSubmitting] = useState(false);
    const [error, setError] = useState('');
    const [paymentRejected, setPaymentRejected] = useState<string | null>(null); // mensagem de rejeição
    const [activeGateways, setActiveGateways] = useState<PublicCheckoutPaymentIntegration[]>([]);
    const [gatewayLoadState, setGatewayLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
    const isRedirectingToGateway = useRef(false);
    const cartVolume = useMemo(() => calculateCartVolume(items), [items]);
    const orderCost = useMemo(
        () => items.reduce((sum, item) => sum + (item.product.price_cost || 0) * item.quantity, 0),
        [items],
    );

    useEffect(() => {
        sessionStorage.setItem('mv_cart_delivery', JSON.stringify(delivery));
    }, [delivery]);

    useEffect(() => {
        getStoreStatus().then(setStoreStatus).catch(() => { });
    }, []);

    useEffect(() => {
        paymentIntegrationService.getPublicCheckoutIntegrations()
            .then((data) => {
                setActiveGateways(data);
                setGatewayLoadState('ready');
                setForm((prev) => {
                    const isSelectedGatewayAvailable = data.some((gateway) =>
                        prev.selected_payment === `${gateway.gateway_name}_pix`
                        || (gateway.gateway_name === 'mercado_pago' && prev.selected_payment === 'mercado_pago_pro')
                    );
                    return isSelectedGatewayAvailable || data.length === 0
                        ? prev
                        : { ...prev, selected_payment: `${data[0].gateway_name}_pix` };
                });
            })
            .catch((loadError) => {
                console.error('Falha ao carregar pagamentos online:', loadError);
                setGatewayLoadState('error');
            });
    }, []);

    // Pré-preenche form com dados do cliente logado
    useEffect(() => {
        if (customer) {
            setForm(prev => ({
                ...prev,
                customer_name: customer.name || prev.customer_name,
                customer_phone: customer.phone || prev.customer_phone,
                customer_email: customer.email || prev.customer_email,
            }));
        }
    }, [customer?.id]);

    useEffect(() => {
        if (isHydrated && items.length === 0 && !submitting && !isRedirectingToGateway.current) {
            navigate('/carrinho');
        }
    }, [isHydrated, items.length, navigate, submitting]);

    // DeliveryOptions mantém o preço em reais; pedidos e totais usam centavos.
    const shippingCost = delivery.type === 'delivery'
        ? Math.round((delivery.shippingOption?.price ?? 0) * 100)
        : 0;
    const total = subtotal + shippingCost;
    const mpGateway = activeGateways.find(g => g.gateway_name === 'mercado_pago');
    const isMpCardSelected = form.selected_payment === 'mercado_pago_pro';

    // compra-sem-conta-v1: sem login, bastam nome e WhatsApp (o servidor confere de novo).
    const contactError = (): string => {
        if (isAuthLoading) return 'Aguarde um instante e tente de novo.';
        if (customer) return form.customer_name.trim() ? '' : 'Não foi possível obter seus dados. Faça login novamente.';
        if (form.customer_name.trim().length < 3) return 'Informe seu nome.';
        const digits = form.customer_phone.replace(/\D/g, '');
        return digits.length === 10 || digits.length === 11 ? '' : 'Informe seu WhatsApp com DDD.';
    };

    // Submissao normal (PIX, entrega, etc.)
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');

        const contact = contactError();
        if (contact) {
            setError(contact);
            return;
        }
        if (delivery.type === 'delivery' && !delivery.shippingOption) {
            setError('Selecione uma opção de entrega.');
            return;
        }
        if (delivery.type === 'delivery' && !delivery.address?.number?.trim()) {
            setError('Informe o número do endereço de entrega.');
            return;
        }
        if (gatewayLoadState !== 'ready') {
            setError('Os meios de pagamento ainda não foram carregados. Atualize a página e tente novamente.');
            return;
        }

        // Se cartão MP selecionado, o submit é feito pelo Brick (não por aqui)
        if (isMpCardSelected) return;

        await submitOrder();
    };

    // Brick callback: recebe o token do cartão tokenizado
    const handleCardBrickSubmit = async (cardFormData: MercadoPagoCardFormData) => {
        setError('');
        const contact = contactError();
        if (contact) {
            setError(contact);
            return;
        }
        if (delivery.type === 'delivery' && !delivery.shippingOption) {
            setError('Selecione uma opção de entrega.');
            return;
        }
        if (delivery.type === 'delivery' && !delivery.address?.number?.trim()) {
            setError('Informe o número do endereço de entrega.');
            return;
        }
        await submitOrder(cardFormData);
    };

    const submitOrder = async (cardFormData?: MercadoPagoCardFormData) => {
        setSubmitting(true);
        try {
            const shippingAddress: OrderShippingAddress | undefined =
                delivery.type === 'delivery' && delivery.address
                    ? {
                        cep: delivery.address.cep,
                        street: delivery.address.street,
                        number: delivery.address.number || '',
                        complement: delivery.address.complement,
                        neighborhood: delivery.address.neighborhood,
                        city: delivery.address.city,
                        state: delivery.address.state,
                    }
                    : undefined;

            const isGateway = form.selected_payment.includes('_pix') || form.selected_payment.includes('_pro');
            let gatewayToSave: PaymentGateway | undefined;
            let paymentMethodToSave: OrderPaymentMethod = form.selected_payment as OrderPaymentMethod;

            if (isGateway) {
                if (form.selected_payment.startsWith('mercado_pago')) {
                    gatewayToSave = 'mercado_pago';
                    paymentMethodToSave = form.selected_payment === 'mercado_pago_pro' ? 'credit_card' : 'pix';
                }
            }

            const productItems = items.map(i => ({
                product_id: i.product.id,
                product_name: i.product.name,
                product_sku: i.product.sku || undefined,
                product_image_url: i.product.images?.[0] || undefined,
                product_color: (i.comboSelections || [])
                    .map(selection => `${selection.label}: ${selection.option?.name || selection.option?.sku}`)
                    .join(' | ') || i.product.specs?.color || i.product.specs?.Cor || cartVariationText(i.product) || undefined,
                comboSelections: i.comboSelections,
                quantity: i.quantity,
                unit_price: i.unit_price,
                subtotal: i.unit_price * i.quantity,
            }));

            // Utilizamos os dados precisos do produto salvos no sessionStorage ou passados via state.
            const savedWarrantyRaw = sessionStorage.getItem('mv_cart_warranty');
            const savedWarranty = savedWarrantyRaw ? JSON.parse(savedWarrantyRaw) : state.selectedWarranty;

            const wProductId = sessionStorage.getItem('mv_cart_warrantyProductId') || state.warrantyProductId || items[0]?.product.id || '';
            const wProductName = sessionStorage.getItem('mv_cart_warrantyProductName') || state.warrantyProductName || items[0]?.product.name || 'Produto';
            const wProductImageUrl = sessionStorage.getItem('mv_cart_warrantyImageUrl') || state.warrantyImageUrl || items[0]?.product.images?.[0] || undefined;

            const rawPrice = sessionStorage.getItem('mv_cart_warrantyPrice');
            const sessionPrice = rawPrice ? parseInt(rawPrice, 10) : 0;
            const wPrice = sessionPrice > 0 ? sessionPrice : (state.warrantyPrice || 0);

            const warrantyItem = savedWarranty && wPrice > 0 ? [{
                product_id: wProductId,
                product_name: `Garantia Estendida +${savedWarranty.months}m — ${wProductName}`,
                product_image_url: wProductImageUrl,
                quantity: 1,
                unit_price: wPrice,
                subtotal: state.warrantyPrice || 0,
            }] : [];

            const order = await (customer ? createOrder : createGuestOrder)({
                customer_id: customer?.id || undefined,
                customer_name: form.customer_name,
                customer_phone: form.customer_phone,
                customer_email: form.customer_email || undefined,
                customer_document: customer?.cpf_cnpj || undefined,
                items: [...productItems, ...warrantyItem],
                payment_method: paymentMethodToSave,
                payment_gateway: gatewayToSave,
                delivery_type: delivery.type,
                shipping_address: shippingAddress,
                shipping_cost: shippingCost,
                shipping_origin_cep: delivery.shippingOption?.origin_cep || undefined,
                shipping_origin_label: delivery.shippingOption?.origin_label || undefined,
                referral_code: state.referralCode || undefined,
                referral_name: state.referralName || undefined,
                notes: delivery.notes || undefined,
                // Token do Brick para checkout transparente (se cartão MP)
                ...(cardFormData ? { card_form_data: cardFormData } : {}),
            });


            // Se tem URL de checkout PRO (fallback redirect), redireciona
            if (order.gateway_payment_url) {
                isRedirectingToGateway.current = true;
                clear();
                sessionStorage.removeItem('mv_checkout_form');
                window.location.href = order.gateway_payment_url;
                return;
            }
            clear();
            sessionStorage.removeItem('mv_checkout_form');
            // Passa dados relevantes via state para a confirmação
            navigate(`/pedido/${order.id}/confirmacao`, {
                state: {
                    pix_data: (order as any).gateway_pix_data,
                    payment_status: (order as any).gateway_payment_status,
                }
            });
        } catch (err: any) {
            const msg = err.message || '';
            // Rejeições de cartão têm tratamento visual separado
            if (msg.toLowerCase().includes('recusado') || msg.toLowerCase().includes('pagamento')) {
                setPaymentRejected(msg);
            } else {
                setError(msg || 'Erro ao criar pedido. Tente novamente.');
            }
        } finally {
            setSubmitting(false);
        }
    };

    // Tela visual de rejeição de pagamento
    if (paymentRejected) {
        return (
            <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
                <div className="max-w-sm w-full text-center">
                    <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-5">
                        <svg className="w-10 h-10 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                    </div>
                    <h2 className="text-xl font-bold text-gray-900 mb-2">Pagamento não aprovado</h2>
                    <p className="text-gray-500 text-sm mb-6">{paymentRejected}</p>
                    <div className="space-y-3">
                        <button
                            onClick={() => setPaymentRejected(null)}
                            className="w-full bg-blue-600 text-white font-medium py-3 rounded-xl hover:bg-blue-700 transition-colors"
                        >
                            Tentar com outro cartão
                        </button>
                        <button
                            onClick={() => { setPaymentRejected(null); setForm(prev => ({ ...prev, selected_payment: 'mercado_pago_pix' })); }}
                            className="w-full border border-gray-200 text-gray-700 font-medium py-3 rounded-xl hover:bg-gray-50 transition-colors"
                        >
                            Pagar com PIX
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50">
            <div className="max-w-2xl mx-auto px-4 py-6">
                <h1 className="text-2xl font-bold text-gray-900 mb-6">Finalizar compra</h1>

                <form onSubmit={handleSubmit} className="space-y-4">
                    {!customer && !isAuthLoading && (
                        <section className="bg-white rounded-2xl p-5 shadow-sm space-y-3">
                            <h2 className="font-semibold text-gray-800 flex items-center gap-2">
                                <User className="w-4 h-4 text-blue-600" />
                                Seus dados
                            </h2>
                            <label className="block text-sm font-medium text-gray-700">
                                Nome
                                <input
                                    type="text"
                                    autoComplete="name"
                                    maxLength={80}
                                    value={form.customer_name}
                                    onChange={(e) => { setForm(prev => ({ ...prev, customer_name: e.target.value })); setError(''); }}
                                    className="mt-1 w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                            </label>
                            <label className="block text-sm font-medium text-gray-700">
                                WhatsApp com DDD
                                <input
                                    type="tel"
                                    inputMode="tel"
                                    autoComplete="tel-national"
                                    maxLength={16}
                                    placeholder="(87) 99999-9999"
                                    value={form.customer_phone}
                                    onChange={(e) => { setForm(prev => ({ ...prev, customer_phone: e.target.value })); setError(''); }}
                                    className="mt-1 w-full px-4 py-3 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                                />
                            </label>
                            <p className="text-xs text-gray-500">
                                Mandamos a confirmação do pedido nesse número. Já tem conta?{' '}
                                <Link to="/cliente/login?next=/checkout" className="text-blue-600 font-semibold hover:underline">Entrar</Link>
                            </p>
                        </section>
                    )}
                    {/* Cliente logado */}
                    {customer && <section className="bg-white rounded-2xl p-4 shadow-sm flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center flex-shrink-0">
                            <User className="w-5 h-5 text-white" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <p className="font-semibold text-gray-900 text-sm truncate">{customer?.name || form.customer_name || 'Cliente'}</p>
                            <p className="text-xs text-gray-400 truncate">{customer?.email || form.customer_email}</p>
                        </div>
                        <span className="text-[10px] font-bold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full whitespace-nowrap">✓ Logado</span>
                    </section>}

                    <section className="bg-white rounded-2xl p-5 shadow-sm">
                        <DeliveryOptions
                            selected={delivery}
                            onSelect={(nextDelivery) => {
                                setDelivery(nextDelivery);
                                setError('');
                            }}
                            storeStatus={storeStatus}
                            subtotal={subtotal}
                            cartVolume={cartVolume}
                            orderCost={orderCost}
                        />
                    </section>

                    <section className="bg-white rounded-2xl p-5 shadow-sm">
                        <h2 className="font-semibold text-gray-800 mb-4 flex items-center gap-2">
                            <CreditCard className="w-4 h-4 text-blue-600" />
                            Pagamento
                        </h2>
                        <div className="space-y-2">
                            {/* Gateways Online (Se houver) */}
                            {activeGateways.map(gateway => {
                                const isMp = gateway.gateway_name === 'mercado_pago';
                                return (
                                    <div key={gateway.gateway_name} className="space-y-2">
                                        <label
                                            className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all ${form.selected_payment === `${gateway.gateway_name}_pix`
                                                ? 'border-blue-600 bg-blue-50'
                                                : 'border-gray-200 hover:border-blue-300'
                                                }`}
                                        >
                                            <input
                                                type="radio"
                                                name="payment"
                                                value={`${gateway.gateway_name}_pix`}
                                                checked={form.selected_payment === `${gateway.gateway_name}_pix`}
                                                onChange={() => setForm(prev => ({ ...prev, selected_payment: `${gateway.gateway_name}_pix` }))}
                                                className="accent-blue-600"
                                            />
                                            <div>
                                                <p className="font-semibold text-sm text-gray-800">🔵 Pagar com PIX ({isMp ? 'Mercado Pago' : gateway.gateway_name})</p>
                                                <p className="text-xs text-gray-500">Aprovação imediata na tela</p>
                                            </div>
                                        </label>

                                        {isMp && (
                                            <>
                                                <label
                                                    className={`flex items-center gap-3 p-3 rounded-xl border-2 cursor-pointer transition-all ${form.selected_payment === 'mercado_pago_pro'
                                                        ? 'border-blue-600 bg-blue-50'
                                                        : 'border-gray-200 hover:border-blue-300'
                                                        }`}
                                                >
                                                    <input
                                                        type="radio"
                                                        name="payment"
                                                        value="mercado_pago_pro"
                                                        checked={form.selected_payment === 'mercado_pago_pro'}
                                                        onChange={() => setForm(prev => ({ ...prev, selected_payment: 'mercado_pago_pro' }))}
                                                        className="accent-blue-600"
                                                    />
                                                    <div>
                                                        <p className="font-semibold text-sm text-gray-800">💳 Cartão de Crédito / Parcelamento</p>
                                                        <p className="text-xs text-gray-500">Formulário seguro direto nesta página (Mercado Pago)</p>
                                                    </div>
                                                </label>
                                                {/* Formulário do Brick embutido — aparece ao selecionar cartão */}
                                                {isMpCardSelected && mpGateway?.public_key && (
                                                    <div className="border-2 border-blue-200 rounded-xl p-4 bg-blue-50">
                                                        <p className="text-xs text-blue-600 font-medium mb-3 flex items-center gap-1">
                                                            🔒 Formulário protegido pelo Mercado Pago
                                                        </p>
                                                        <MercadoPagoCardBrick
                                                            publicKey={mpGateway.public_key}
                                                            amount={(total + (state.warrantyPrice || 0)) / 100}
                                                            customerEmail={form.customer_email}
                                                            onSubmit={handleCardBrickSubmit}
                                                            onError={(err) => setError('Erro no formulário de pagamento. Tente novamente.')}
                                                            submitting={submitting}
                                                        />
                                                    </div>
                                                )}
                                                {isMpCardSelected && !mpGateway?.public_key && (
                                                    <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-xl text-xs text-yellow-700">
                                                        ⚠️ Public Key do Mercado Pago não configurada no painel admin.
                                                    </div>
                                                )}
                                            </>
                                        )}
                                    </div>
                                );
                            })}

                            {gatewayLoadState === 'loading' && (
                                <div className="flex items-center gap-2 p-3 text-sm text-gray-500">
                                    <Loader2 className="w-4 h-4 animate-spin" /> Carregando meios de pagamento seguros...
                                </div>
                            )}
                            {gatewayLoadState === 'error' && (
                                <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
                                    Não foi possível carregar os meios de pagamento. Atualize a página antes de confirmar o pedido.
                                </div>
                            )}
                            {gatewayLoadState === 'ready' && activeGateways.length === 0 && (
                                <div className="p-3 bg-yellow-50 border border-yellow-200 rounded-xl text-sm text-yellow-800">
                                    Nenhum meio de pagamento online está disponível no momento. Não confirme o pedido sem uma forma de pagamento exibida.
                                </div>
                            )}
                        </div>
                    </section>

                    {/* Resumo */}
                    <div className="bg-white rounded-2xl p-5 shadow-sm space-y-2">
                        <div className="flex justify-between text-gray-600 text-sm">
                            <span>Subtotal ({items.length} {items.length === 1 ? 'item' : 'itens'})</span>
                            <span>{formatCurrency(subtotal)}</span>
                        </div>
                        {state.warrantyPrice && state.warrantyPrice > 0 ? (
                            <div className="flex justify-between text-gray-500 text-sm">
                                <span>Garantia (+{state.selectedWarranty?.months}m)</span>
                                <span>+ {formatCurrency(state.warrantyPrice)}</span>
                            </div>
                        ) : null}
                        <div className="flex justify-between text-gray-600 text-sm">
                            <span>Frete</span>
                            <span className={shippingCost === 0 && delivery.type === 'delivery' ? 'text-gray-400' : 'text-green-600 font-medium'}>
                                {delivery.type === 'pickup'
                                    ? '— (retirada)'
                                    : !delivery.shippingOption
                                        ? 'Calcule pelo CEP'
                                        : shippingCost === 0
                                            ? 'Grátis'
                                        : formatCurrency(shippingCost)
                                }
                            </span>
                        </div>
                        <div className="border-t pt-2 flex justify-between font-bold text-lg text-gray-900">
                            <span>Total</span>
                            <span className="text-blue-600">{formatCurrency(total + (state.warrantyPrice || 0))}</span>
                        </div>
                    </div>

                    {error && (
                        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm">
                            {error}
                        </div>
                    )}

                    <button
                        type="submit"
                        disabled={submitting || gatewayLoadState !== 'ready' || activeGateways.length === 0}
                        className="w-full bg-blue-600 text-white py-4 rounded-2xl font-bold text-lg flex items-center justify-center gap-2 hover:bg-blue-700 transition-colors shadow-lg disabled:opacity-60"
                    >
                        {submitting ? (
                            <><Loader2 className="w-5 h-5 animate-spin" /> Processando...</>
                        ) : (
                            <>Confirmar pedido<ChevronRight className="w-5 h-5" /></>
                        )}
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate('/')}
                        className="w-full text-blue-600 text-sm font-medium py-2 hover:underline transition-colors"
                    >
                        ← Continuar comprando
                    </button>
                </form>
            </div>
        </div >
    );
}
