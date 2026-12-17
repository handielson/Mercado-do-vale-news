import React, { useEffect, useState } from 'react';
import { smartphonePriceGroups, type SmartphonePriceGroup } from '../../services/smartphonePriceGroups';

// entrada-custo-medio-v1 (14/12/2026, dono: "porque não está aparecendo o preço médio em estoque?"): na Entrada (Bipar), embaixo
// do Custo, os custos da configuração (modelo + RAM + armazenamento) — os mesmos de Gestão de Modelos: custo médio em estoque,
// custo médio móvel e último custo de compra — com "Usar" para preencher o campo. Só leitura (GET /models/:id/smartphone-price-groups).
const fmt = (c: number | null | undefined) => (c == null || !Number.isFinite(c) || c <= 0 ? null : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const mem = (v: string | null | undefined) => String(v || '').toUpperCase().replace(/\s+/g, '').replace(/GB$/, '');

/** Grupo da configuração: pelo produto (variação fixa) ou por RAM + armazenamento. Pura. */
export function grupoDaConfig(groups: SmartphonePriceGroup[], { productId, ram, storage }: { productId?: string | null; ram?: string; storage?: string }) {
  if (productId) { const g = groups.find((x) => x.products.some((p) => String(p.id) === String(productId))); if (g) return g; }
  if (!ram || !storage) return null;
  const doMesmo = groups.filter((x) => mem(x.ram) === mem(ram) && mem(x.storage) === mem(storage));
  return doMesmo.find((x) => !x.version && x.condition !== 'used') || doMesmo[0] || null;
}

export function CustoReferencia({ modelId, productId, ram, storage, onUsar }: { modelId?: string | null; productId?: string | null; ram?: string; storage?: string; onUsar: (cents: number) => void }) {
  const [g, setG] = useState<SmartphonePriceGroup | null>(null);
  const [estado, setEstado] = useState<'carregando' | 'ok' | 'sem'>('carregando');
  useEffect(() => {
    if (!modelId) { setG(null); setEstado('sem'); return undefined; }
    let vivo = true; setEstado('carregando');
    smartphonePriceGroups.list(modelId).then((r) => { if (!vivo) return; const x = grupoDaConfig(r.groups || [], { productId, ram, storage }); setG(x); setEstado(x ? 'ok' : 'sem'); })
      .catch(() => { if (vivo) { setG(null); setEstado('sem'); } });
    return () => { vivo = false; };
  }, [modelId, productId, ram, storage]);
  if (estado === 'carregando') return <p className="mt-1 text-xs text-slate-500">Buscando o custo médio…</p>;
  const linhas: Array<[string, number | null | undefined]> = g ? [['Custo médio em estoque', g.cost_average_in_stock], ['Custo médio móvel', g.moving_average_cost], ['Último custo de compra', g.last_purchase_cost]] : [];
  const comValor = linhas.filter(([, v]) => fmt(v));
  if (!comValor.length) return <p className="mt-1 text-xs text-slate-500" data-custo-medio="vazio">Sem custo médio desta configuração ainda (nenhuma unidade com custo em estoque).</p>;
  return (
    <div className="mt-1 space-y-1 rounded-lg bg-slate-50 p-2 text-xs text-slate-700" data-custo-medio>
      {comValor.map(([rotulo, v]) => (
        <div key={rotulo} className="flex items-center justify-between gap-2">
          <span>{rotulo}: <b>{fmt(v)}</b>{rotulo.startsWith('Último') && g?.last_purchase_at ? ` (${new Date(g.last_purchase_at).toLocaleDateString('pt-BR')})` : ''}{rotulo.startsWith('Último') && g?.last_purchase_color ? <span className="text-slate-500"> · da variação {g.last_purchase_color}</span> : null}</span>
          <button type="button" onClick={() => onUsar(Math.round(Number(v)))} className="rounded border border-blue-200 bg-white px-2 py-0.5 font-semibold text-blue-700 hover:bg-blue-50">Usar</button>
        </div>
      ))}
    </div>
  );
}
