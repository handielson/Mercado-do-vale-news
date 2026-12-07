import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Archive, ArchiveRestore } from 'lucide-react';
import { archiveProduct, getProductArchiveState, unarchiveProduct, type ProductArchiveState } from '../../services/productArchiveService';

// product-archive-v1: arquivar some com o cadastro da lista padrão, do site e do robô, sem apagar nada.
// A confirmação fica na própria página (sem o confirm do navegador).
const STATUS_LABEL: Record<string, string> = { active: 'Ativo', inactive: 'Inativo', archived: 'Arquivado', draft: 'Rascunho' };

export function ProductArchivePanel({ productId, onChanged }: { productId: string; onChanged?: () => void }) {
    const [state, setState] = useState<ProductArchiveState | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);

    const load = useCallback(async () => {
        try { setState(await getProductArchiveState(productId)); } catch { setState(null); }
    }, [productId]);
    useEffect(() => { void load(); }, [load]);

    if (!state) return null;
    const archived = state.archived;
    const blockers = state.blockers || [];

    const run = async () => {
        setBusy(true);
        try {
            if (archived) await unarchiveProduct(productId, reason);
            else await archiveProduct(productId, reason);
            toast.success(archived ? 'Produto desarquivado: voltou como inativo.' : 'Produto arquivado.');
            setConfirming(false); setReason('');
            await load(); onChanged?.();
        } catch (error: any) {
            toast.error(error?.message || 'Não foi possível concluir.');
            await load();
        } finally { setBusy(false); }
    };

    return (
        <section aria-label="Arquivar produto" className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-700">Situação: <strong>{STATUS_LABEL[state.status] || state.status}</strong>
                    {archived && <span className="ml-2 text-slate-500">Fora da lista padrão, do site e do robô.</span>}</p>
                {!confirming && (
                    <button type="button" disabled={busy || (!archived && !state.can_archive)} onClick={() => setConfirming(true)}
                        className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50">
                        {archived ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
                        {archived ? 'Desarquivar' : 'Arquivar'}
                    </button>
                )}
            </div>
            {!archived && blockers.length > 0 && (
                <ul className="list-disc pl-5 text-sm text-amber-800">{blockers.map(item => <li key={item}>{item}</li>)}</ul>
            )}
            {confirming && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 space-y-2">
                    <p className="text-sm text-amber-900">{archived
                        ? 'Desarquivar volta o cadastro como inativo. Para vender, ative depois.'
                        : 'Arquivar tira o cadastro da lista padrão, do site e do robô. Nada é apagado e o Bling não muda.'}</p>
                    <label className="block text-sm">Motivo (opcional)
                        <input value={reason} onChange={event => setReason(event.target.value)} maxLength={500}
                            className="mt-1 w-full rounded-lg border px-3 py-2" placeholder="Ex.: cadastro repetido" />
                    </label>
                    <div className="flex gap-2">
                        <button type="button" disabled={busy} onClick={() => void run()} className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50">
                            {busy ? 'Salvando...' : archived ? 'Confirmar desarquivar' : 'Confirmar arquivar'}
                        </button>
                        <button type="button" disabled={busy} onClick={() => { setConfirming(false); setReason(''); }} className="rounded-lg border px-3 py-2 text-sm">Cancelar</button>
                    </div>
                </div>
            )}
            {state.history?.length > 0 && (
                <details className="text-sm text-slate-600">
                    <summary className="cursor-pointer">Histórico de arquivamento</summary>
                    <ul className="mt-2 space-y-1">{state.history.map(row => (
                        <li key={`${row.created_at}-${row.to_status}`}>{new Date(row.created_at).toLocaleString('pt-BR')}: {STATUS_LABEL[row.from_status || ''] || row.from_status} → {STATUS_LABEL[row.to_status] || row.to_status}
                            {row.actor_name ? ` · ${row.actor_name}` : ''}{row.reason ? ` · ${row.reason}` : ''}</li>
                    ))}</ul>
                </details>
            )}
        </section>
    );
}
