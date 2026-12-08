// insumos-envio-v1: produtos da categoria com envio próprio. Trocar o padrão não mexe neles sozinho:
// mostra a lista e só aplica o padrão a todos depois da confirmação do dono.
import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { errorText, insumosApi } from './insumosApi';

export function AplicarCategoria({ categoriaId, categoria, resumo, ignorar, onPronto }: { categoriaId: string; categoria: string; resumo: string; ignorar?: string; onPronto?: () => void }) {
  const [lista, setLista] = useState<{ id: string; name: string; sku: string }[] | null>(null);
  const [aplicando, setAplicando] = useState(false);
  const [msg, setMsg] = useState('');
  useEffect(() => {
    insumosApi.divergentes(categoriaId).then((r) => setLista(r.produtos.filter((p) => p.id !== ignorar))).catch((e) => setMsg(errorText(e)));
  }, [categoriaId, ignorar]);
  if (msg) return <div className="text-xs text-slate-600">{msg}</div>;
  if (!lista) return <div className="text-xs text-slate-500"><Loader2 className="inline h-3 w-3 animate-spin" /> Conferindo a categoria...</div>;
  if (!lista.length) return <div className="text-xs text-emerald-700">Todos os produtos de {categoria || 'da categoria'} seguem o padrão.</div>;
  const aplicar = async () => {
    if (!window.confirm(`Aplicar o padrão (${resumo}) a ${lista.length} produto(s) de ${categoria || 'da categoria'}?\nO envio próprio deles deixa de valer.`)) return;
    setAplicando(true);
    try { const r = await insumosApi.aplicarATodos(categoriaId, lista.map((p) => p.id)); setMsg(`Pronto: ${r.aplicados} produto(s) seguem o padrão agora.`); setLista([]); onPronto?.(); }
    catch (e) { setMsg(errorText(e)); } finally { setAplicando(false); }
  };
  return <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    <div className="font-medium">{lista.length} produto(s) de {categoria || 'da categoria'} têm envio próprio e não mudaram:</div>
    <ul className="max-h-40 list-disc overflow-auto pl-5 text-xs">{lista.map((p) => <li key={p.id}>{p.name} ({p.sku})</li>)}</ul>
    <button type="button" onClick={aplicar} disabled={aplicando} className="rounded-lg bg-amber-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">
      {aplicando ? 'Aplicando...' : 'Aplicar o padrão a todos'}</button>
  </div>;
}
