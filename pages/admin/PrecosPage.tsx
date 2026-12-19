import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Globe, History, ImageOff, Link2, Loader2, Search, X, Pause, Play, Plus, RefreshCw, Trash2, TrendingDown, TrendingUp } from 'lucide-react';
import { Link } from 'react-router-dom';
import { vpsClient } from '@/services/vpsClient';

// preco-monitor-v1 (19/12/2026). Dono: "consigo fazer um agente para monitorar um preço de um produto em tempo real igual a muse ai faz?"
// → "vamos criar uma página de acompanhamento de preços" → "quero uma página separada".
// Você cola o link (Mercado Livre, Shopee, Amazon, AliExpress, fornecedor ou outra loja); a 💲 Pietra (servidor de casa) confere o preço
// (ML a cada 5 min, os outros a cada 30 min) e avisa no WhatsApp quando muda ou fica abaixo do alvo.
type Ponto = { preco: number; em: string };
type Item = {
  id: number; url: string; site: string; apelido: string | null; titulo: string | null; ativo: number; alvo_cents: number | null;
  preco_cents: number | null; preco_anterior_cents: number | null; conferido_em: string | null; mudou_em: string | null; erro: string | null;
  product_sku: string | null; product_name: string | null; product_price_cents: number | null; intervalo_min: number; historico: Ponto[];
  // preco-monitor-v2: foto do anúncio, frete e impostos
  foto_url?: string | null; frete_cents?: number | null; impostos_cents?: number | null; frete_info?: string | null; criado_em?: string;
};
const SITES: Record<string, { nome: string; cor: string }> = {
  mercadolivre: { nome: 'Mercado Livre', cor: 'bg-yellow-100 text-yellow-900' }, shopee: { nome: 'Shopee', cor: 'bg-orange-100 text-orange-800' },
  amazon: { nome: 'Amazon', cor: 'bg-slate-800 text-white' }, aliexpress: { nome: 'AliExpress', cor: 'bg-red-100 text-red-700' }, outro: { nome: 'Outra loja', cor: 'bg-slate-100 text-slate-700' },
};
const brl = (c: number | null | undefined) => (c == null ? '—' : (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const quando = (d: string | null) => {
  if (!d) return 'ainda não conferiu';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(d)) / 1000));
  return s < 60 ? 'agora' : s < 3600 ? `há ${Math.round(s / 60)} min` : s < 86400 ? `há ${Math.round(s / 3600)} h` : new Date(d).toLocaleString('pt-BR');
};
const erroTexto = (e: unknown) => {
  const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — ');
  try { return JSON.parse(d).error || d || t; } catch { return d || t; }
};

// preco-monitor-v3 (dono 19/12: "vamos criar o histórico ao clicar"): janela com o gráfico grande e a tabela de cada mudança.
type PontoH = { preco_cents: number; frete_cents: number | null; impostos_cents: number | null; em: string };
type RespHist = { item: Item; pontos: PontoH[] };
const totalDe = (p: { preco_cents: number | null; frete_cents?: number | null; impostos_cents?: number | null }) =>
  p.preco_cents == null ? null : p.preco_cents + (p.frete_cents ?? 0) + (p.impostos_cents ?? 0);

function GraficoGrande({ pontos }: { pontos: PontoH[] }) {
  const asc = [...pontos].reverse();
  if (asc.length < 2) return <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Ainda só tem uma leitura. O gráfico aparece quando o preço, o frete ou os impostos mudarem.</p>;
  const w = 640; const h = 200; const pad = 36;
  const ts = asc.map((p) => Date.parse(p.em)); const t0 = Math.min(...ts); const t1 = Math.max(...ts);
  const series = [
    { nome: 'Total', cor: '#1d4ed8', vals: asc.map((p) => totalDe(p) as number) },
    { nome: 'Preço', cor: '#16a34a', vals: asc.map((p) => p.preco_cents) },
  ];
  const todos = series.flatMap((x) => x.vals); const min = Math.min(...todos); const max = Math.max(...todos);
  const X = (t: number) => pad + (t1 === t0 ? (w - pad * 2) / 2 : ((t - t0) / (t1 - t0)) * (w - pad * 2));
  const Y = (v: number) => (max === min ? h / 2 : h - pad / 2 - ((v - min) / (max - min)) * (h - pad));
  // degrau: o preço vale até a próxima mudança
  const linha = (vals: number[]) => vals.map((v, i) => (i ? `H${X(ts[i]).toFixed(1)}V${Y(v).toFixed(1)}` : `M${X(ts[0]).toFixed(1)},${Y(v).toFixed(1)}`)).join('') + `H${(w - pad).toFixed(1)}`;
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label="Histórico de preço e total">
        {[min, max].map((v) => <g key={v}><line x1={pad} x2={w - pad} y1={Y(v)} y2={Y(v)} stroke="#e2e8f0" /><text x={2} y={Y(v) + 4} fontSize="10" fill="#64748b">{brl(v).replace('R$', '').trim()}</text></g>)}
        {series.map((x) => <path key={x.nome} d={linha(x.vals)} fill="none" stroke={x.cor} strokeWidth="2.5" />)}
        <text x={pad} y={h - 2} fontSize="10" fill="#64748b">{new Date(t0).toLocaleDateString('pt-BR')}</text>
        <text x={w - pad} y={h - 2} fontSize="10" fill="#64748b" textAnchor="end">{new Date(t1).toLocaleDateString('pt-BR')}</text>
      </svg>
      <div className="flex gap-4 text-xs">{series.map((x) => <span key={x.nome} className="flex items-center gap-1"><span className="inline-block h-2 w-4 rounded" style={{ background: x.cor }} />{x.nome}</span>)}</div>
    </div>
  );
}

function JanelaHistorico({ id, fechar }: { id: number; fechar: () => void }) {
  const [dados, setDados] = useState<RespHist | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => { vpsClient.get<RespHist>(`/admin/precos/${id}/historico`).then(setDados).catch((e) => setErro(erroTexto(e))); }, [id]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [fechar]);
  const it = dados?.item; const pts = dados?.pontos || [];
  const totais = pts.map((p) => totalDe(p) as number);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4" onClick={fechar} role="dialog" aria-modal="true" aria-label="Histórico de preço">
      <div className="mt-8 w-full max-w-3xl space-y-4 rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          {it?.foto_url && <img src={it.foto_url} alt="" className="h-16 w-16 rounded-lg border object-contain" referrerPolicy="no-referrer" />}
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-slate-900">Histórico</h2>
            <p className="truncate text-sm text-slate-600">{it?.apelido || it?.titulo || it?.url}</p>
            {it?.criado_em && <p className="text-xs text-slate-500">Acompanhando desde {new Date(it.criado_em).toLocaleString('pt-BR')}</p>}
          </div>
          <button type="button" onClick={fechar} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100" aria-label="Fechar"><X className="h-5 w-5" /></button>
        </div>
        {erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
        {!dados && !erro && <p className="text-sm text-slate-500">Carregando…</p>}
        {dados && (
          <>
            {totais.length > 0 && (
              <div className="grid grid-cols-3 gap-2 text-center">
                {[['Menor total', Math.min(...totais)], ['Maior total', Math.max(...totais)], ['Total agora', totalDe(it as Item)]].map(([r, v]) => (
                  <div key={r as string} className="rounded-xl bg-slate-50 p-2"><p className="text-xs text-slate-500">{r}</p><p className="font-bold text-slate-900">{brl(v as number)}</p></div>
                ))}
              </div>
            )}
            <GraficoGrande pontos={pts} />
            <div className="max-h-80 overflow-y-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                  <tr><th className="p-2">Quando</th><th className="p-2 text-right">Preço</th><th className="p-2 text-right">Frete</th><th className="p-2 text-right">Impostos</th><th className="p-2 text-right">Total</th><th className="p-2 text-right">Mudou</th></tr>
                </thead>
                <tbody>
                  {pts.map((p, i) => {
                    const ant = pts[i + 1]; const t = totalDe(p) as number; const ta = ant ? (totalDe(ant) as number) : null; const d = ta == null ? 0 : t - ta;
                    return (
                      <tr key={`${p.em}-${i}`} className="border-t border-slate-100">
                        <td className="p-2 text-slate-600">{new Date(p.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                        <td className="p-2 text-right">{brl(p.preco_cents)}</td>
                        <td className="p-2 text-right">{p.frete_cents == null ? '—' : p.frete_cents === 0 ? 'grátis' : brl(p.frete_cents)}</td>
                        <td className="p-2 text-right">{p.impostos_cents ? brl(p.impostos_cents) : '—'}</td>
                        <td className="p-2 text-right font-semibold">{brl(t)}</td>
                        <td className={`p-2 text-right ${d < 0 ? 'text-green-700' : d > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                          {ta == null ? 'início' : d === 0 ? '—' : `${d > 0 ? '+' : ''}${brl(d)} (${d > 0 ? '+' : ''}${String(Math.round((d / ta) * 1000) / 10).replace('.', ',')}%)`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-slate-500">Cada linha é uma mudança de preço, frete ou impostos. Leituras iguais à anterior não entram.</p>
          </>
        )}
      </div>
    </div>
  );
}

// preco-monitor-v4 (dono 19/12: "crie o campo para o aliexpress, e deixe a opção de excluir, pois pode não ser o mesmo,
// coloque a opção de colocar link de anúncio semelhante"). A Pietra faz a pesquisa no servidor de casa (até 1 min).
type Resultado = { site_id?: number | null; site_nome?: string | null; id: number; url: string; titulo: string | null; foto_url: string | null; preco_cents: number | null; frete_info: string | null; vendidos: string | null;
  nota: string | null; situacao: 'novo' | 'excluido' | 'acompanhando'; origem: 'busca' | 'manual'; item_id: number | null;
  mon_preco_cents: number | null; mon_frete_cents: number | null; mon_impostos_cents: number | null;
  // v1.2.1265: frete e impostos lidos no próprio anúncio pela Pietra
  det_preco_cents?: number | null; det_frete_cents?: number | null; det_impostos_cents?: number | null; det_frete_info?: string | null; det_em?: string | null; det_erro?: string | null };
/** Valor final do anúncio da pesquisa: preço do anúncio + frete + impostos (só quando a Pietra já abriu o anúncio). */
const finalDe = (r: Resultado) => (r.det_em && r.det_preco_cents ? r.det_preco_cents + (r.det_frete_cents ?? 0) + (r.det_impostos_cents ?? 0) : null);
type Busca = { id: number; termo: string; status: 'pendente' | 'procurando' | 'pronta' | 'erro'; erro: string | null; product_sku: string | null; concluida_em: string | null; resultados: Resultado[];
  sites_status?: string | null };
// v1.2.1269: sites cadastrados ("coloque a opção de cadastrar mais")
type Site = { id: number; nome: string; chave: string; url_busca: string; ativo: number };
const statusDosSites = (b: Busca): Record<string, { nome: string; n: number; erro: string | null }> => { try { return JSON.parse(b.sites_status || '{}'); } catch { return {}; } };

function CartaoBusca({ b, recarregar, mudouMonitor }: { b: Busca; recarregar: () => Promise<void>; mudouMonitor: () => void }) {
  const [verExcluidos, setVerExcluidos] = useState(false);
  const [link, setLink] = useState('');
  const [ocupado, setOcupado] = useState<number | string | null>(null);
  const [erro, setErro] = useState('');
  const fazer = async (chave: number | string, fn: () => Promise<unknown>, monitor = false) => {
    setOcupado(chave); setErro('');
    try { await fn(); await recarregar(); if (monitor) mudouMonitor(); } catch (e) { setErro(erroTexto(e)); } finally { setOcupado(null); }
  };
  const acao = (r: Resultado, a: string) => fazer(r.id, () => vpsClient.post(`/admin/precos/resultados/${r.id}`, { acao: a }), a === 'acompanhar');
  const visiveis = b.resultados.filter((r) => (verExcluidos ? r.situacao === 'excluido' : r.situacao !== 'excluido'))
    .sort((x, y) => (x.origem === 'manual' ? -1 : 0) - (y.origem === 'manual' ? -1 : 0) || (finalDe(x) ?? x.preco_cents ?? 9e9) - (finalDe(y) ?? y.preco_cents ?? 9e9));
  const calculando = b.resultados.filter((r) => r.situacao !== 'excluido' && r.origem === 'busca' && !r.det_em).length;
  const st = statusDosSites(b);
  const nomeDe = (r: Resultado) => (r.origem === 'manual' ? 'Semelhantes que você colou' : r.site_nome || 'AliExpress');
  const gruposPorSite: [string, Resultado[], { nome: string; n: number; erro: string | null } | undefined][] = (() => {
    const m = new Map<string, Resultado[]>();
    for (const r of visiveis) { const k = nomeDe(r); if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); }
    if (!verExcluidos) for (const v of Object.values(st)) if (v?.nome && !m.has(v.nome)) m.set(v.nome, []); // site sem anúncio aparece com o motivo
    const porNome = new Map(Object.values(st).map((v) => [v.nome, v]));
    return [...m.entries()].sort(([a], [c]) => (a.startsWith('Semelhantes') ? -1 : c.startsWith('Semelhantes') ? 1 : 0))
      .map(([k, rs]) => [k, rs, porNome.get(k)] as [string, Resultado[], { nome: string; n: number; erro: string | null } | undefined]);
  })();
  const nExcl = b.resultados.filter((r) => r.situacao === 'excluido').length;
  const rodando = b.status === 'pendente' || b.status === 'procurando';
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-slate-900">"{b.termo}"</h3>
        {b.product_sku && <span className="text-xs text-slate-500">nosso SKU {b.product_sku}</span>}
        {rodando && <span className="flex items-center gap-1 text-xs text-blue-700"><Loader2 className="h-3.5 w-3.5 animate-spin" /> pesquisando (até 1 min)…</span>}
        {b.status === 'erro' && <span className="text-xs text-red-600">Não deu: {b.erro}</span>}
        {b.status === 'pronta' && <span className="text-xs text-slate-500">{b.resultados.length - nExcl} anúncio(s){b.erro ? ` · ${b.erro}` : ''}</span>}
        {b.status === 'pronta' && calculando > 0 && <span className="flex items-center gap-1 text-xs text-blue-700"><Loader2 className="h-3.5 w-3.5 animate-spin" /> calculando frete e impostos de {calculando} (1 por minuto; se o AliExpress pedir captcha, a Pietra espera 3 h)</span>}
        <div className="ml-auto flex gap-2 text-xs">
          <button type="button" disabled={rodando} onClick={() => fazer('refazer', () => vpsClient.post(`/admin/precos/buscas/${b.id}/refazer`, {}))} className="flex items-center gap-1 rounded-lg border border-slate-300 px-2 py-1 disabled:opacity-50"><RefreshCw className="h-3.5 w-3.5" /> Pesquisar de novo</button>
          <button type="button" onClick={() => { if (window.confirm(`Apagar a pesquisa "${b.termo}"? Os anúncios que você já acompanha continuam no acompanhamento.`)) void fazer('apagar', () => vpsClient.post(`/admin/precos/buscas/${b.id}/apagar`, {})); }} className="flex items-center gap-1 rounded-lg border border-red-200 px-2 py-1 text-red-600"><Trash2 className="h-3.5 w-3.5" /> Apagar</button>
        </div>
      </div>

      <form onSubmit={(e) => { e.preventDefault(); if (!link.trim()) return; void fazer('link', async () => { await vpsClient.post(`/admin/precos/buscas/${b.id}/semelhante`, { url: link.trim() }); setLink(''); }, true); }}
        className="flex flex-wrap gap-2">
        <input className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm" placeholder="Colar link de anúncio semelhante (qualquer site)" value={link} onChange={(e) => setLink(e.target.value)} />
        <button type="submit" disabled={!link.trim() || ocupado === 'link'} className="flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-sm text-white disabled:opacity-50">
          {ocupado === 'link' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Adicionar semelhante
        </button>
      </form>
      {erro && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{erro}</p>}

      {/* v1.2.1269 (dono 19/12: "ao pesquisar, mostra a pesquisa separado por site"): um bloco por site, com o status de cada um */}
      {gruposPorSite.map(([nomeSite, doSite, st]) => (
        <div key={nomeSite} className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-2 border-b border-slate-200 pb-1">
            <h4 className="font-semibold text-slate-900">{nomeSite}</h4>
            <span className="text-xs text-slate-500">{doSite.length} anúncio(s)</span>
            {st?.erro && !doSite.length && <span className="text-xs text-amber-700">{st.erro}</span>}
            {doSite.some((r) => r.origem === 'busca' && !r.det_em) && <span className="text-xs text-blue-700">calculando frete e impostos de {doSite.filter((r) => r.origem === 'busca' && !r.det_em).length}</span>}
          </div>
      {doSite.length > 0 && (
        // v1.2.1264 (dono 19/12: "coloque cards maiores para aumentar a foto"): cartão em pé, foto quadrada ocupando a largura
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {doSite.map((r) => {
            const total = r.mon_preco_cents != null ? r.mon_preco_cents + (r.mon_frete_cents ?? 0) + (r.mon_impostos_cents ?? 0) : null;
            return (
              <div key={r.id} className={`flex flex-col overflow-hidden rounded-xl border ${r.situacao === 'acompanhando' ? 'border-green-300 bg-green-50/40' : 'border-slate-200 bg-white'}`}>
                <a href={r.url} target="_blank" rel="noreferrer" className="flex aspect-square w-full items-center justify-center overflow-hidden bg-slate-50">
                  {r.foto_url ? <img src={r.foto_url} alt={r.titulo || 'Anúncio'} className="h-full w-full object-contain transition-transform hover:scale-105" loading="lazy" referrerPolicy="no-referrer" /> : <ImageOff className="h-10 w-10 text-slate-300" />}
                </a>
                <div className="flex min-w-0 flex-1 flex-col p-2">
                  <a href={r.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-xs font-medium text-slate-800 hover:underline" title={r.titulo || r.url}>{r.titulo || r.url}</a>
                  {(() => {
                    const fim = finalDe(r);
                    if (fim != null) {
                      return (
                        <div className="mt-1">
                          <p className="text-[11px] text-slate-500">Valor final</p>
                          <p className="text-lg font-bold leading-tight text-slate-900">{brl(fim)}</p>
                          <p className="text-[11px] text-slate-600">
                            {brl(r.det_preco_cents)} + frete {r.det_frete_cents == null ? '?' : r.det_frete_cents === 0 ? 'grátis' : brl(r.det_frete_cents)} + impostos {r.det_impostos_cents ? brl(r.det_impostos_cents) : 'R$ 0'}
                          </p>
                        </div>
                      );
                    }
                    return (
                      <div className="mt-1">
                        <p className="text-base font-bold text-slate-900">{r.preco_cents != null ? brl(r.preco_cents) : total != null ? brl(total) : '—'}
                          {r.origem === 'manual' && <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] font-normal text-slate-600">semelhante</span>}</p>
                        {r.origem === 'busca' && (r.det_em
                          ? <p className="text-[11px] text-amber-700">Sem frete/impostos: {r.det_erro || 'não li o anúncio'}</p>
                          : <p className="flex items-center gap-1 text-[11px] text-blue-700"><Loader2 className="h-3 w-3 animate-spin" /> calculando frete e impostos…</p>)}
                      </div>
                    );
                  })()}
                  <p className="truncate text-[11px] text-slate-500">{[r.vendidos && `${r.vendidos} vendidos`, r.nota && `nota ${r.nota}`, r.frete_info].filter(Boolean).join(' · ')}</p>
                  {r.situacao === 'acompanhando' && total != null && <p className="text-[11px] text-green-800">Com frete e impostos: {brl(total)}</p>}
                  <div className="mt-auto flex flex-wrap gap-1 pt-2 text-[11px]">
                    {r.situacao === 'excluido' ? (
                      <button type="button" onClick={() => acao(r, 'voltar')} className="rounded border border-slate-300 px-1.5 py-0.5">Voltar</button>
                    ) : (
                      <>
                        {r.situacao === 'acompanhando'
                          ? <span className="flex items-center gap-1 rounded bg-green-100 px-1.5 py-0.5 text-green-800"><Check className="h-3 w-3" /> Acompanhando</span>
                          : <button type="button" disabled={ocupado === r.id} onClick={() => acao(r, 'acompanhar')} className="rounded bg-blue-600 px-1.5 py-0.5 text-white disabled:opacity-50">Acompanhar</button>}
                        <button type="button" disabled={ocupado === r.id} onClick={() => acao(r, 'excluir')} className="rounded border border-red-200 px-1.5 py-0.5 text-red-600" title="Não é o mesmo produto">Excluir (não é o mesmo)</button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </div>
      ))}
      {nExcl > 0 && <button type="button" onClick={() => setVerExcluidos(!verExcluidos)} className="text-xs text-slate-500 underline">{verExcluidos ? 'Voltar para os anúncios' : `Ver excluídos (${nExcl})`}</button>}
    </div>
  );
}

function SitesCadastrados() {
  const [sites, setSites] = useState<Site[]>([]);
  const [aberto, setAberto] = useState(false);
  const [novo, setNovo] = useState({ nome: '', urlBusca: '' });
  const [erro, setErro] = useState(''); const [ocupado, setOcupado] = useState(false);
  const carregar = useCallback(async () => { try { const r = await vpsClient.get<{ sites: Site[] }>('/admin/precos/sites'); setSites(r.sites || []); } catch (e) { setErro(erroTexto(e)); } }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  const fazer = async (fn: () => Promise<unknown>) => { setOcupado(true); setErro(''); try { await fn(); await carregar(); } catch (e) { setErro(erroTexto(e)); } finally { setOcupado(false); } };
  const ligados = sites.filter((x) => x.ativo);
  const aviso: Record<string, string> = { mercadolivre: 'pede verificação para robô', shopee: 'pede login', generico: 'leitura automática (pode precisar de ajuste)' };
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
      <button type="button" onClick={() => setAberto(!aberto)} className="flex w-full items-center gap-2 text-left text-slate-700">
        <Globe className="h-4 w-4" /> Pesquisa em: <b>{ligados.map((x) => x.nome).join(', ') || 'nenhum site ligado'}</b>
        <span className="ml-auto text-xs text-blue-700 underline">{aberto ? 'fechar' : 'sites cadastrados / cadastrar mais'}</span>
      </button>
      {aberto && (
        <div className="mt-3 space-y-2">
          {sites.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white p-2">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!x.ativo} disabled={ocupado} onChange={() => fazer(() => vpsClient.post(`/admin/precos/sites/${x.id}`, { ativo: !x.ativo }))} /> <b>{x.nome}</b></label>
              <span className="truncate text-xs text-slate-500">{x.url_busca}</span>
              {aviso[x.chave] && <span className="text-xs text-amber-700">{aviso[x.chave]}</span>}
              <button type="button" disabled={ocupado} onClick={() => { if (window.confirm(`Tirar o site ${x.nome} da pesquisa?`)) void fazer(() => vpsClient.post(`/admin/precos/sites/${x.id}/apagar`, {})); }} className="ml-auto text-xs text-red-600">Tirar</button>
            </div>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); void fazer(async () => { await vpsClient.post('/admin/precos/sites', novo); setNovo({ nome: '', urlBusca: '' }); }); }} className="grid gap-2 md:grid-cols-[1fr_3fr_auto]">
            <input className="rounded-lg border border-slate-300 px-3 py-1.5" placeholder="Nome do site (ex.: Gimix)" value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} />
            <input className="rounded-lg border border-slate-300 px-3 py-1.5" placeholder="Link de busca com {termo} (ex.: https://www.loja.com.br/busca?q={termo})" value={novo.urlBusca} onChange={(e) => setNovo({ ...novo, urlBusca: e.target.value })} />
            <button type="submit" disabled={ocupado || !novo.nome.trim() || !novo.urlBusca.includes('{termo}')} className="flex items-center justify-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-white disabled:opacity-50"><Plus className="h-4 w-4" /> Cadastrar site</button>
          </form>
          <p className="text-xs text-slate-500">Como pegar o link: pesquise qualquer coisa no site, copie o endereço da página de resultados e troque o que você pesquisou por {'{termo}'}.</p>
          {erro && <p role="alert" className="text-xs text-red-700">{erro}</p>}
        </div>
      )}
    </div>
  );
}

function PesquisaAliExpress({ mudouMonitor }: { mudouMonitor: () => void }) {
  const [lista, setLista] = useState<Busca[]>([]);
  const [termo, setTermo] = useState(''); const [sku, setSku] = useState('');
  const [enviando, setEnviando] = useState(false); const [erro, setErro] = useState('');
  const recarregar = useCallback(async () => {
    try { const r = await vpsClient.get<{ buscas: Busca[] }>('/admin/precos/buscas'); setLista(r.buscas || []); } catch (e) { setErro(erroTexto(e)); }
  }, []);
  useEffect(() => { void recarregar(); }, [recarregar]);
  // v1.2.1267 (dono: "tem 2 pesquisas ao mesmo tempo? deixe só 1 por vez"): uma pesquisa por vez na tela; as anteriores ficam no seletor
  const [vendo, setVendo] = useState<number | null>(null);
  const atual = lista.find((b) => b.id === vendo) || lista[0] || null;
  const rodando = lista.some((b) => b.status === 'pendente' || b.status === 'procurando');
  const calculando = !!atual?.resultados.some((r) => r.situacao !== 'excluido' && r.origem === 'busca' && !r.det_em);
  useEffect(() => {
    if (!rodando && !calculando) return undefined;
    const t = window.setInterval(() => { void recarregar(); }, rodando ? 5000 : 20000); return () => window.clearInterval(t);
  }, [rodando, calculando, recarregar]);
  const pesquisar = async (e: React.FormEvent) => {
    e.preventDefault(); if (termo.trim().length < 3) return;
    setEnviando(true); setErro('');
    try { await vpsClient.post('/admin/precos/buscas', { termo: termo.trim(), sku: sku.trim() }); setTermo(''); setSku(''); setVendo(null); await recarregar(); }
    catch (er) { setErro(erroTexto(er)); } finally { setEnviando(false); }
  };
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold text-slate-900">Pesquise aqui</h2>
      <SitesCadastrados />
      <form onSubmit={pesquisar} className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-[2fr_1fr_auto]">
        <input className="rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Nome do produto (ex.: fone Lenovo LP40)" value={termo} onChange={(e) => setTermo(e.target.value)} />
        <input className="rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="Nosso SKU (opcional)" value={sku} onChange={(e) => setSku(e.target.value)} />
        <button type="submit" disabled={enviando || rodando || termo.trim().length < 3} title={rodando ? 'Espere a pesquisa atual terminar' : undefined} className="flex items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Pesquisar
        </button>
      </form>
      {erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      {rodando && <p className="text-xs text-slate-500">Uma pesquisa por vez: espere a atual terminar para pesquisar outra.</p>}
      {lista.length > 1 && (
        <label className="flex items-center gap-2 text-sm text-slate-600">Pesquisas anteriores:
          <select className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={atual?.id ?? ''} onChange={(e) => setVendo(Number(e.target.value))}>
            {lista.map((b) => <option key={b.id} value={b.id}>"{b.termo}"{b.status === 'pronta' ? ` · ${b.resultados.filter((r) => r.situacao !== 'excluido').length} anúncios` : ` · ${b.status}`}</option>)}
          </select>
        </label>
      )}
      {atual && <CartaoBusca key={atual.id} b={atual} recarregar={recarregar} mudouMonitor={mudouMonitor} />}
    </section>
  );
}

// v1.2.1267 (dono 19/12: "vamos criar a página para ver os itens que estão em acompanhamento"): /admin/precos = pesquisa;
// /admin/precos/acompanhando = itens acompanhados (lista, filtros, histórico).
/** Valor final do item acompanhado: preço + frete + impostos (o que se sabe). */
const totalItem = (it: Item) => (it.preco_cents == null ? null : it.preco_cents + (it.frete_cents ?? 0) + (it.impostos_cents ?? 0));

export default function PrecosPage({ modo = 'pesquisa' }: { modo?: 'pesquisa' | 'acompanhando' }) {
  const [itens, setItens] = useState<Item[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [novo, setNovo] = useState({ url: '', apelido: '', sku: '', alvoReais: '' });
  const [salvando, setSalvando] = useState(false);
  const [filtro, setFiltro] = useState<'todos' | 'mudou' | 'alvo' | 'erro'>('todos');
  const [historicoDe, setHistoricoDe] = useState<number | null>(null);
  const [ordem, setOrdem] = useState<'menor' | 'maior' | 'recente'>('menor');
  const fecharHistorico = useCallback(() => setHistoricoDe(null), []);

  const carregar = useCallback(async () => {
    try { const r = await vpsClient.get<{ itens: Item[] }>('/admin/precos'); setItens(r.itens || []); setErro(''); }
    catch (e) { setErro(erroTexto(e)); } finally { setCarregando(false); }
  }, []);
  useEffect(() => { void carregar(); const t = window.setInterval(() => { void carregar(); }, 60000); return () => window.clearInterval(t); }, [carregar]);

  const adicionar = async (ev: React.FormEvent) => {
    ev.preventDefault(); if (!novo.url.trim()) return;
    setSalvando(true); setErro('');
    try { await vpsClient.post('/admin/precos', novo); setNovo({ url: '', apelido: '', sku: '', alvoReais: '' }); await carregar(); }
    catch (e) { setErro(erroTexto(e)); } finally { setSalvando(false); }
  };
  const mudar = async (id: number, corpo: Record<string, unknown>) => {
    try { await vpsClient.post(`/admin/precos/${id}`, corpo); await carregar(); } catch (e) { setErro(erroTexto(e)); }
  };
  const apagar = async (it: Item) => {
    if (!window.confirm(`Tirar do acompanhamento?\n${it.apelido || it.titulo || it.url}\nO histórico dele também sai.`)) return;
    try { await vpsClient.post(`/admin/precos/${it.id}/apagar`, {}); await carregar(); } catch (e) { setErro(erroTexto(e)); }
  };
  const editarAlvo = (it: Item) => {
    const v = window.prompt('Avisar quando ficar abaixo de (R$). Deixe vazio para tirar o alvo.', it.alvo_cents ? String(it.alvo_cents / 100).replace('.', ',') : '');
    if (v === null) return; void mudar(it.id, { alvoReais: v.trim() });
  };
  const editarSku = (it: Item) => {
    const v = window.prompt('SKU do nosso produto para comparar (vazio tira).', it.product_sku || '');
    if (v === null) return; void mudar(it.id, { sku: v.trim() });
  };

  const lista = useMemo(() => itens.filter((it) => (filtro === 'mudou' ? it.preco_anterior_cents != null && it.preco_anterior_cents !== it.preco_cents
    : filtro === 'alvo' ? it.alvo_cents != null && it.preco_cents != null && it.preco_cents <= it.alvo_cents
      : filtro === 'erro' ? Boolean(it.erro) : true))
    // v1.2.1268: ordem pelo valor final; "Menor preço" vem ligado
    .sort((a, b) => (ordem === 'recente' ? Date.parse(b.mudou_em || b.conferido_em || '0') - Date.parse(a.mudou_em || a.conferido_em || '0')
      : ((totalItem(a) ?? 9e9) - (totalItem(b) ?? 9e9)) * (ordem === 'maior' && totalItem(a) != null && totalItem(b) != null ? -1 : 1))), [itens, filtro, ordem]);
  const ORDEM_SITES = ['mercadolivre', 'shopee', 'amazon', 'aliexpress', 'outro'];
  const porSite = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const it of lista) { const k = SITES[it.site] ? it.site : 'outro'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(it); }
    return [...m.entries()].sort(([a], [b]) => ORDEM_SITES.indexOf(a) - ORDEM_SITES.indexOf(b));
  }, [lista]);
  const campo = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500';

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{modo === 'acompanhando' ? 'Itens em acompanhamento' : 'Acompanhamento de preços'}</h1>
        <p className="text-sm text-slate-600">A 💲 Pietra confere o preço (Mercado Livre a cada 5 min, os outros sites a cada 30 min) e avisa no WhatsApp quando muda ou fica abaixo do alvo.</p>
        <nav className="mt-3 flex gap-2 text-sm" aria-label="Acompanhamento de preços">
          <Link to="/admin/precos" className={`rounded-full border px-3 py-1 ${modo === 'pesquisa' ? 'border-red-600 bg-red-50 text-red-700' : 'border-slate-300 text-slate-600'}`}>Pesquisar</Link>
          <Link to="/admin/precos/acompanhando" className={`rounded-full border px-3 py-1 ${modo === 'acompanhando' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-600'}`}>
            Itens em acompanhamento ({itens.length})
          </Link>
        </nav>
      </div>

      <form onSubmit={adicionar} className="grid gap-2 rounded-2xl border border-slate-200 bg-white p-4 md:grid-cols-[2fr_1fr_1fr_1fr_auto]">
        <input className={campo} placeholder="Link do produto (Mercado Livre, Shopee, Amazon, AliExpress, fornecedor...)" value={novo.url} onChange={(e) => setNovo({ ...novo, url: e.target.value })} />
        <input className={campo} placeholder="Apelido (opcional)" value={novo.apelido} onChange={(e) => setNovo({ ...novo, apelido: e.target.value })} />
        <input className={campo} placeholder="Nosso SKU (opcional)" value={novo.sku} onChange={(e) => setNovo({ ...novo, sku: e.target.value })} />
        <input className={campo} inputMode="decimal" placeholder="Avisar abaixo de R$ (opcional)" value={novo.alvoReais} onChange={(e) => setNovo({ ...novo, alvoReais: e.target.value })} />
        <button type="submit" disabled={salvando || !novo.url.trim()} className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
          {salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Acompanhar
        </button>
      </form>

      {erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</p>}

      {modo === 'pesquisa' && <PesquisaAliExpress mudouMonitor={() => { void carregar(); }} />}
      {modo === 'acompanhando' && (<>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        {([['todos', 'Todos'], ['mudou', 'Mudou de preço'], ['alvo', 'Abaixo do alvo'], ['erro', 'Sem leitura']] as const).map(([k, rotulo]) => (
          <button key={k} type="button" onClick={() => setFiltro(k)} className={`rounded-full border px-3 py-1 ${filtro === k ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-600'}`}>{rotulo}</button>
        ))}
        <label className="ml-auto flex items-center gap-1 text-slate-600">Ordenar:
          <select className="rounded-lg border border-slate-300 px-2 py-1" value={ordem} onChange={(e) => setOrdem(e.target.value as 'menor' | 'maior' | 'recente')}>
            <option value="menor">Menor preço</option><option value="maior">Maior preço</option><option value="recente">Mudou por último</option>
          </select>
        </label>
        <button type="button" onClick={() => { setCarregando(true); void carregar(); }} className="flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1 text-slate-600">
          <RefreshCw className="h-4 w-4" /> Atualizar
        </button>
      </div>

      {carregando && !itens.length ? <p className="text-sm text-slate-500">Carregando…</p> : !lista.length ? (
        <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{itens.length ? 'Nenhum item nesse filtro.' : 'Cole um link acima para começar.'}</p>
      ) : (
        // v1.2.1268 (dono 19/12: "coloque no mesmo formato de card"): mesmo cartão da pesquisa — foto quadrada grande no topo
        // v1.2.1270 (dono 19/12: "temos que separar por site o acompanhamento"): um bloco por site, cada um na ordem escolhida
        <div className="space-y-5">
        {porSite.map(([chaveSite, doSite]) => (
        <section key={chaveSite} className="space-y-2">
          <div className="flex flex-wrap items-baseline gap-2 border-b border-slate-200 pb-1">
            <h3 className="font-semibold text-slate-900">{(SITES[chaveSite] || SITES.outro).nome}</h3>
            <span className="text-xs text-slate-500">{doSite.length} item(ns)</span>
            {doSite.some((x) => totalItem(x) != null) && <span className="text-xs text-green-700">menor: {brl(Math.min(...doSite.map((x) => totalItem(x) ?? 9e9)))}</span>}
          </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
          {doSite.map((it) => {
            const s = SITES[it.site] || SITES.outro;
            const dif = it.preco_anterior_cents != null && it.preco_cents != null ? it.preco_cents - it.preco_anterior_cents : 0;
            const pct = dif && it.preco_anterior_cents ? Math.round((dif / it.preco_anterior_cents) * 1000) / 10 : 0;
            const noAlvo = it.alvo_cents != null && it.preco_cents != null && it.preco_cents <= it.alvo_cents;
            const total = totalItem(it);
            return (
              <div key={it.id} className={`flex flex-col overflow-hidden rounded-xl border bg-white ${noAlvo ? 'border-green-400' : 'border-slate-200'} ${it.ativo ? '' : 'opacity-60'}`}>
                <div className="relative">
                  <a href={it.url} target="_blank" rel="noreferrer" className="flex aspect-square w-full items-center justify-center overflow-hidden bg-slate-50">
                    {it.foto_url ? <img src={it.foto_url} alt={it.apelido || it.titulo || 'Foto do anúncio'} className="h-full w-full object-contain transition-transform hover:scale-105" loading="lazy" referrerPolicy="no-referrer" />
                      : <ImageOff className="h-10 w-10 text-slate-300" aria-label="Sem foto ainda" />}
                  </a>
                  <div className="absolute left-2 top-2 flex flex-wrap gap-1">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${s.cor}`}>{s.nome}</span>
                    {!it.ativo && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px]">pausado</span>}
                    {noAlvo && <span className="rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-semibold text-green-800">🔔 abaixo do alvo</span>}
                  </div>
                </div>
                <div className="flex min-w-0 flex-1 flex-col p-2">
                  <a href={it.url} target="_blank" rel="noreferrer" className="line-clamp-2 text-xs font-medium text-slate-800 hover:underline" title={it.titulo || it.url}>{it.apelido || it.titulo || it.url}</a>
                  <button type="button" onClick={() => setHistoricoDe(it.id)} className="mt-1 text-left" title="Ver histórico">
                    <p className="text-[11px] text-slate-500">Valor final</p>
                    <p className="text-lg font-bold leading-tight text-slate-900">{brl(total)}</p>
                    <p className="text-[11px] text-slate-600">
                      {brl(it.preco_cents)} + frete {it.frete_cents == null ? '?' : it.frete_cents === 0 ? 'grátis' : brl(it.frete_cents)} + impostos {it.impostos_cents ? brl(it.impostos_cents) : it.impostos_cents === 0 ? 'R$ 0' : '?'}
                    </p>
                  </button>
                  {dif !== 0 && (
                    <p className={`flex items-center gap-1 text-[11px] ${dif < 0 ? 'text-green-700' : 'text-red-600'}`}>
                      {dif < 0 ? <TrendingDown className="h-3.5 w-3.5" /> : <TrendingUp className="h-3.5 w-3.5" />}
                      {brl(it.preco_anterior_cents)} → {brl(it.preco_cents)} ({pct > 0 ? '+' : ''}{String(pct).replace('.', ',')}%)
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">Alvo: {it.alvo_cents ? brl(it.alvo_cents) : '—'}{it.product_sku ? ` · Nosso (${it.product_sku}): ${brl(it.product_price_cents)}` : ''}</p>
                  <p className="text-[11px] text-slate-400">Conferido {quando(it.conferido_em)}</p>
                  {it.erro && <p className="text-[11px] text-red-600">Sem leitura: {it.erro}</p>}
                  <div className="mt-auto flex flex-wrap gap-1 pt-2 text-[11px]">
                    <button type="button" onClick={() => setHistoricoDe(it.id)} className="flex items-center gap-1 rounded bg-blue-600 px-1.5 py-0.5 text-white"><History className="h-3 w-3" /> Histórico</button>
                    <button type="button" onClick={() => mudar(it.id, { conferirAgora: true })} className="flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5" title="Conferir agora"><RefreshCw className="h-3 w-3" /> Conferir</button>
                    <button type="button" onClick={() => editarAlvo(it)} className="rounded border border-slate-300 px-1.5 py-0.5">Alvo</button>
                    <button type="button" onClick={() => editarSku(it)} className="rounded border border-slate-300 px-1.5 py-0.5">SKU</button>
                    <button type="button" onClick={() => mudar(it.id, { ativo: !it.ativo })} className="flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5">
                      {it.ativo ? <><Pause className="h-3 w-3" /> Pausar</> : <><Play className="h-3 w-3" /> Retomar</>}
                    </button>
                    <button type="button" onClick={() => apagar(it)} className="flex items-center gap-1 rounded border border-red-200 px-1.5 py-0.5 text-red-600"><Trash2 className="h-3 w-3" /> Tirar</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        </section>
        ))}
        </div>
      )}
      {historicoDe != null && <JanelaHistorico id={historicoDe} fechar={fecharHistorico} />}
      <p className="text-xs text-slate-500">"Conferir agora" entra na próxima passada da Pietra (até 5 min). Shopee costuma pedir login: se aparecer "Sem leitura", é isso.</p>
      </>)}
    </div>
  );
}
