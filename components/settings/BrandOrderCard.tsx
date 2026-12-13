import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ListOrdered, Plus, X } from 'lucide-react';
import { vpsApiService } from '../../services/vpsApiService';

/**
 * brand-order-v1 (13/12/2026): ordem única das marcas nas listas para clientes.
 * A lista do WhatsApp (bot n8n) e a lista de preços (imagem/PDF) leem esta ordem.
 * Marca que não está aqui vai depois das da lista.
 */
export function BrandOrderCard() {
  const [marcas, setMarcas] = useState<string[]>([]);
  const [salva, setSalva] = useState<string[]>([]);
  const [nova, setNova] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    vpsApiService.getBrandOrder().then((r) => { if (r?.marcas) { setMarcas(r.marcas); setSalva(r.marcas); } });
  }, []);

  const mover = (i: number, d: number) => setMarcas((l) => { const n = [...l]; const j = i + d; if (j < 0 || j >= n.length) return l; [n[i], n[j]] = [n[j], n[i]]; return n; });
  const tirar = (i: number) => setMarcas((l) => l.filter((_, k) => k !== i));
  const incluir = () => { const t = nova.trim(); if (!t) return; if (!marcas.some((m) => m.toLowerCase() === t.toLowerCase())) setMarcas([...marcas, t]); setNova(''); };
  const mudou = JSON.stringify(marcas) !== JSON.stringify(salva);
  const salvar = async () => {
    setSalvando(true); setMsg(null);
    const r = await vpsApiService.saveBrandOrder(marcas);
    setSalvando(false);
    if (r.ok && r.marcas) { setMarcas(r.marcas); setSalva(r.marcas); setMsg({ tipo: 'ok', texto: 'Ordem salva. O bot e a lista de preços já usam esta ordem.' }); }
    else setMsg({ tipo: 'erro', texto: r.error || 'Não foi possível salvar.' });
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg"><ListOrdered size={22} /></div>
        <div>
          <h2 className="text-lg font-bold text-slate-800">Ordem das marcas nas listas para clientes</h2>
          <p className="text-sm text-slate-500">Vale para a lista do WhatsApp e para a lista de preços (imagem/PDF). Marca fora da lista vai no fim.</p>
        </div>
      </div>
      <ol className="space-y-2">
        {marcas.map((m, i) => (
          <li key={m} className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2">
            <span className="w-6 text-slate-400 font-semibold">{i + 1}º</span>
            <span className="flex-1 font-medium text-slate-700">{m}</span>
            <button type="button" aria-label={`Subir ${m}`} onClick={() => mover(i, -1)} disabled={i === 0} className="p-1.5 rounded hover:bg-slate-100 disabled:opacity-30"><ArrowUp size={16} /></button>
            <button type="button" aria-label={`Descer ${m}`} onClick={() => mover(i, 1)} disabled={i === marcas.length - 1} className="p-1.5 rounded hover:bg-slate-100 disabled:opacity-30"><ArrowDown size={16} /></button>
            <button type="button" aria-label={`Tirar ${m}`} onClick={() => tirar(i)} className="p-1.5 rounded hover:bg-red-50 text-red-500"><X size={16} /></button>
          </li>
        ))}
      </ol>
      <div className="flex gap-2">
        <input value={nova} onChange={(e) => setNova(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); incluir(); } }}
          placeholder="Incluir marca (ex.: Oukitel)" className="flex-1 px-3 py-2 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500" />
        <button type="button" onClick={incluir} className="flex items-center gap-1 px-3 py-2 border border-slate-200 rounded-lg hover:bg-slate-50"><Plus size={16} /> Incluir</button>
        <button type="button" onClick={salvar} disabled={!mudou || salvando || !marcas.length} className="px-4 py-2 bg-emerald-600 text-white rounded-lg hover:bg-emerald-700 disabled:opacity-40">{salvando ? 'Salvando…' : 'Salvar ordem'}</button>
      </div>
      {msg && <p className={`text-sm ${msg.tipo === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>{msg.texto}</p>}
    </div>
  );
}
