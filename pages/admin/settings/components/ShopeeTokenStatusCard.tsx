import React, { useCallback, useEffect, useState } from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { vpsClient } from '../../../../services/vpsClient';

// shopee-token-keeper-v1 (03/12/2026): vencimentos dos tokens da Shopee por loja + vencimento da Partner Key.
// A API nunca devolve token nem chave: só datas e o resultado da última renovação.

type ShopStatus = {
    key: string;
    label: string;
    access_token_expires_at: string | null;
    refresh_token_expires_at: string | null;
    refresh_token_days_left: number | null;
    shop_auth_time: string | null;
    shop_expire_time: string | null;
    shop_expire_days_left: number | null;
    last_refresh_at: string | null;
    last_refresh_ok: boolean | null;
    last_refresh_reason: string | null;
    last_refresh_error: string | null;
};

type TokenStatus = {
    shops: ShopStatus[];
    partner_key: { shopee_partner_key_expires_at: string | null; days_left: number | null };
};

// Vencimento conferido no Console da Shopee em 03/12/2026 (Live API Partner Key Expire Time).
const CONSOLE_PARTNER_KEY_EXPIRES = '2027-03-17T12:59';

function fmt(value: string | null): string {
    if (!value) return '—';
    return new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function toRecifeInput(value: string | null): string {
    if (!value) return CONSOLE_PARTNER_KEY_EXPIRES;
    const local = new Date(new Date(value).getTime() - 3 * 3600_000);
    return local.toISOString().slice(0, 16);
}

function daysBadge(days: number | null, warnAt: number) {
    if (days == null) return null;
    const tone = days <= 1 ? 'bg-red-100 text-red-700 border-red-200' : days <= warnAt ? 'bg-amber-100 text-amber-700 border-amber-200' : 'bg-green-100 text-green-700 border-green-200';
    return <span className={`ml-2 px-2 py-0.5 text-xs font-bold rounded-full border ${tone}`}>{days < 0 ? 'vencido' : `${days} dia(s)`}</span>;
}

export default function ShopeeTokenStatusCard() {
    const [status, setStatus] = useState<TokenStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [partnerExpires, setPartnerExpires] = useState(CONSOLE_PARTNER_KEY_EXPIRES);
    const [saving, setSaving] = useState(false);

    const load = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
            const data = await vpsClient.get<TokenStatus>('/admin/shopee/token-status');
            setStatus(data);
            setPartnerExpires(toRecifeInput(data.partner_key?.shopee_partner_key_expires_at ?? null));
        } catch (e: any) {
            setError(e?.message || 'Não foi possível carregar os vencimentos.');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { void load(); }, [load]);

    const savePartnerKey = async () => {
        setSaving(true);
        try {
            const data = await vpsClient.post<TokenStatus>('/admin/shopee/token-status/partner-key', { shopee_partner_key_expires_at: partnerExpires });
            setStatus(data);
            toast.success('Vencimento da Partner Key salvo.');
        } catch (e: any) {
            toast.error(e?.message || 'Não foi possível salvar.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="p-6 border-b border-slate-100 bg-slate-50 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Clock className="w-5 h-5 text-slate-500" />
                    <div>
                        <h2 className="text-base font-bold text-slate-800">Vencimentos da Shopee</h2>
                        <p className="text-xs text-slate-500">O token renova sozinho a cada ~3 h.</p>
                        <p className="text-xs text-slate-500">A Marta avisa no grupo dos marketplaces antes de vencer.</p>
                    </div>
                </div>
                <button onClick={() => void load()} className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50" title="Atualizar">
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
            </div>
            <div className="p-6 space-y-4">
                {error && <p className="text-sm text-red-600">{error}</p>}
                {!loading && status && status.shops.length === 0 && (
                    <p className="text-sm text-slate-500">Ainda sem dados: a primeira conferência roda poucos minutos depois da API reiniciar.</p>
                )}
                {status?.shops.map((shop) => (
                    <div key={shop.key} className="border rounded-xl p-4 space-y-1 text-sm">
                        <p className="font-semibold text-slate-800">{shop.label}</p>
                        <p className="text-slate-600">Autorização da loja vence: {fmt(shop.shop_expire_time)}{daysBadge(shop.shop_expire_days_left, 30)}</p>
                        <p className="text-slate-600">Autorizada em: {fmt(shop.shop_auth_time)}</p>
                        <p className="text-slate-600">Refresh token vence: {fmt(shop.refresh_token_expires_at)}{daysBadge(shop.refresh_token_days_left, 7)}</p>
                        <p className="text-slate-600">Access token vence: {fmt(shop.access_token_expires_at)}</p>
                        <p className={shop.last_refresh_ok === false ? 'text-red-600' : 'text-slate-600'}>
                            Última renovação: {fmt(shop.last_refresh_at)}
                            {shop.last_refresh_ok === true && ' ✅'}
                            {shop.last_refresh_ok === false && ' ❌'}
                        </p>
                        {shop.last_refresh_ok === false && shop.last_refresh_error && (
                            <p className="text-xs text-red-600">Motivo: {shop.last_refresh_error}</p>
                        )}
                    </div>
                ))}
                <div className="border rounded-xl p-4 space-y-2 text-sm">
                    <p className="font-semibold text-slate-800">
                        Partner Key: vence {fmt(status?.partner_key?.shopee_partner_key_expires_at ?? null)}
                        {daysBadge(status?.partner_key?.days_left ?? null, 30)}
                    </p>
                    <p className="text-xs text-slate-500">A Shopee não informa pela API.</p>
                    <p className="text-xs text-slate-500">Copie do Console: "Live API Partner Key Expire Time" (hora de Recife).</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <input
                            type="datetime-local"
                            value={partnerExpires}
                            onChange={(e) => setPartnerExpires(e.target.value)}
                            className="px-4 py-2 border rounded-xl focus:ring-2 focus:ring-orange-500 bg-white"
                        />
                        <button
                            onClick={() => void savePartnerKey()}
                            disabled={saving || !partnerExpires}
                            className="px-4 py-2 rounded-xl bg-slate-800 text-white text-sm font-semibold disabled:opacity-50"
                        >
                            {saving ? 'Salvando...' : 'Salvar vencimento'}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}
