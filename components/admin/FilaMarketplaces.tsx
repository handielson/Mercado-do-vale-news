import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Rocket, X } from 'lucide-react';
import { vpsClient } from '../../services/vpsClient';
import { PropostaAgente } from './PropostaAgente';

// fila-marketplaces-v1 (16/12/2026, dono: "coloque um popup aqui para eu ver como anda essa fila de postagem em tempo real nos
// marketplaces"). Botão embaixo do sino; aberto, atualiza a cada 10 s (fechado, a cada 60 s só para o número).
type Item = { num: number; sku: string; nome: string; det?: string; erro?: string; em?: number | null; link?: string | null; estado?: string | null };
type Fora = { productId: string; sku?: string; nome?: string; motivo: string; volta: number | null };
type Lista = 'naVez' | 'esperando' | 'erros' | 'fora';
type Plataforma = { foraLista?: Fora[]; id: string; nome: string; hoje: number; fora: number; naVez: Item[]; esperando: Item[]; erros: Item[]; ultimos: Item[]; totais: { naVez: number; esperando: number; erros: number } };
type Fila = { em: number; plataformas: Plataforma[]; trabalhando: { nome: string; passo: string }[] };

// fila-marketplaces-v2 (dono: "coloque o sku e o nome do produto"): cada linha com SKU e nome
const rotulo = (x: Item) => [x.sku, x.nome].filter(Boolean).join(' · ');
const hora = (ms?: number | null) => (ms ? new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
const COR: Record<string, string> = { ml: 'border-yellow-300 bg-yellow-50', shopee: 'border-orange-300 bg-orange-50', tiktok: 'border-slate-300 bg-slate-50' };

export function FilaMarketplaces() {
  const [aberto, setAberto] = useState(false);
  const [fila, setFila] = useState<Fila | null>(null);
  const [erro, setErro] = useState('');
  // fila-botoes-v1 (dono 25/12: "coloque esses para virar botões que levam a eles"): o número abre a lista daqueles produtos
  const [lista, setLista] = useState<{ plat: string; qual: Lista } | null>(null);
  const [proposta, setProposta] = useState<number | null>(null);
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    const ler = () => vpsClient.get<Fila>('/admin/marketplaces/fila', { timeoutMs: 20000 })
      .then((d) => { if (vivo) { setFila(d); setErro(''); } })
      .catch((e) => { if (vivo) setErro(e instanceof Error ? e.message : 'não consegui ler a fila'); });
    void ler();
    const t = window.setInterval(ler, aberto ? 10_000 : 60_000);
    return () => { vivo = false; window.clearInterval(t); };
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [aberto]);

  const contador = (p: Plataforma, qual: Lista, nome: string, total: number, cor: string) => {
    const ativo = lista?.plat === p.id && lista.qual === qual;
    return (
      <button type="button" key={qual} aria-pressed={ativo} disabled={!total} onClick={() => { setProposta(null); setLista(ativo ? null : { plat: p.id, qual }); }}
        className={`rounded border px-1 py-0.5 ${cor} ${ativo ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 bg-white enabled:hover:border-blue-400'} disabled:cursor-default`}>
        {nome}<br /><b>{total}</b>
      </button>
    );
  };
  const linha = (x: Item, icone: string, cor: string, det?: string) => (
    <div key={`${icone}${x.num}`} className="mt-1">
      <button type="button" aria-expanded={proposta === x.num} onClick={() => setProposta((n) => (n === x.num ? null : x.num))} className={`block w-full rounded text-left text-xs hover:underline ${cor}`}>
        {icone} #{x.num} <b>{rotulo(x)}</b>{det ? <><br />{det}</> : null}
      </button>
      {proposta === x.num && <div className="mt-1"><PropostaAgente num={x.num} /></div>}
    </div>
  );
  const mostra = (p: Plataforma, qual: Lista) => !lista || lista.plat !== p.id || lista.qual === qual;
  const parte = (p: Plataforma, itens: Item[], n: number) => (lista?.plat === p.id ? itens : itens.slice(0, n));

  const precisa = (fila?.plataformas || []).reduce((t, p) => t + p.totais.esperando + p.totais.erros, 0);
  const hoje = (fila?.plataformas || []).reduce((t, p) => t + p.hoje, 0);

  return (
    <div ref={caixa} data-fila-marketplaces className="fixed right-3 top-14 z-50 md:right-5">
      <button type="button" onClick={() => setAberto((v) => !v)} aria-label="Fila de postagem nos marketplaces" aria-expanded={aberto} title="Fila de postagem nos marketplaces"
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50">
        <Rocket size={19} />
        {precisa > 0 && <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-amber-500 px-1 text-center text-[11px] font-bold leading-5 text-white">{precisa > 99 ? '99+' : precisa}</span>}
      </button>
      {aberto && (
        <div role="dialog" aria-label="Fila de postagem" className="absolute right-0 mt-2 flex max-h-[80vh] w-[min(94vw,460px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <p className="font-semibold text-slate-800">🚀 Fila de postagem</p>
              <p className="text-xs text-slate-500">{fila ? `${hoje} publicado(s) hoje · atualiza a cada 10 s · ${hora(fila.em)}` : 'carregando…'}</p>
            </div>
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" className="rounded p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
          </div>
          <div className="space-y-3 overflow-y-auto p-3 text-sm">
            {erro && <p className="text-red-600">{erro}</p>}
            {fila && fila.trabalhando.length > 0 && (
              <div className="rounded-lg bg-emerald-50 p-2 text-emerald-800">
                <p className="text-xs font-semibold">Trabalhando agora</p>
                {fila.trabalhando.map((a, i) => <p key={i} className="text-xs">{a.nome}{a.passo ? ` · ${a.passo}` : ''}</p>)}
              </div>
            )}
            {fila?.plataformas.map((p) => (
              <div key={p.id} className={`rounded-lg border p-3 ${COR[p.id] || 'border-slate-200'}`}>
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-slate-800">{p.nome}</p>
                  <p className="text-xs text-slate-600">hoje: <b>{p.hoje}</b></p>
                </div>
                <div className="mt-1 grid grid-cols-4 gap-1 text-center text-[11px]">
                  {contador(p, 'naVez', 'na vez', p.totais.naVez, 'text-slate-700')}
                  {contador(p, 'esperando', 'precisa de você', p.totais.esperando, 'text-amber-700')}
                  {contador(p, 'erros', 'erro', p.totais.erros, 'text-red-700')}
                  {contador(p, 'fora', 'fora (trava)', p.fora, 'text-slate-500')}
                </div>
                {mostra(p, 'naVez') && parte(p, p.naVez, 10).map((x) => linha(x, '⏳', 'text-slate-700'))}
                {mostra(p, 'esperando') && parte(p, p.esperando, 10).map((x) => linha(x, '✋', 'text-amber-800', x.det || 'esperando você'))}
                {mostra(p, 'erros') && parte(p, p.erros, 5).map((x) => linha(x, '❌', 'text-red-700', x.erro))}
                {lista?.plat === p.id && lista.qual === 'fora' && (p.foraLista || []).map((x) => (
                  <a key={x.productId} href={`/admin/products/${encodeURIComponent(x.productId)}`} target="_blank" rel="noreferrer" className="mt-1 block text-xs text-slate-700 hover:underline">
                    ⛔ <b>{[x.sku, x.nome].filter(Boolean).join(' · ')}</b><br />{x.motivo}{x.volta ? ` · tenta de novo em ${new Date(x.volta).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}` : ''}
                  </a>
                ))}
                {lista?.plat !== p.id && p.ultimos.length > 0 && (
                  <div className="mt-2 space-y-0.5">
                    {p.ultimos.map((x) => (
                      <p key={`u${x.num}`} className="flex items-center gap-1 text-xs text-slate-700">
                        ✅ {hora(x.em)} {rotulo(x)} {x.estado ? <span className="text-slate-500">· {x.estado}</span> : null}
                        {x.link && <a href={x.link} target="_blank" rel="noopener noreferrer" className="text-blue-600" aria-label={`abrir ${x.sku}`}><ExternalLink size={12} /></a>}
                      </p>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
