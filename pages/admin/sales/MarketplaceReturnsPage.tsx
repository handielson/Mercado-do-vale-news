// marketplace-returns-v1 (08/12/2026, pedido do dono): devolução de pedido de marketplace pela etiqueta.
// O QR do carimbo da etiqueta abre /admin/devolucao/<código> (o nginx manda /D/<código> para cá). Pedido antigo, sem QR:
// digite o código da etiqueta ("SG W7N2"), o nº do pedido ou o rastreio. Cada item: "Voltar ao estoque" (chegou bom)
// ou "Avariado" (não volta), uma vez só. O estoque volta pelo caminho de cada canal (a API decide).
// devolucao-foto-v1 (08/12/2026): cada item com a foto do produto (toque abre grande), o nome com link para o produto no
// site (nova aba) e "ver anúncio" no canal do pedido, "para facilitar a identificação".
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ExternalLink, ImageOff, Loader2, PackageCheck, ScanLine, Undo2, X } from 'lucide-react';
import { vpsClient } from '@/services/vpsClient';

type Destino = { destino: 'estoque' | 'avariado'; acao: string; status: 'ok' | 'erro' | 'enviando'; erro: string | null; por: string | null; em: string | null };
type Item = { sku: string; nome: string; variacao: string; quantidade: number; foto?: string | null; link?: string | null; anuncio?: string | null; estoque: { situacao: string; texto: string }; destino: Destino | null };
type Pedido = { canal: string; canalNome: string; codigo: string; pedido: string; status: string; data: string; rastreio: string | null; itens: Item[] };
type ACaminho = { canal: string; canalNome: string; codigo: string; pedido: string; sku: string | null; quantidade: number | null; desde: string };

const errorText = (err: unknown) => {
  const text = err instanceof Error ? err.message : String(err);
  const detail = text.split(' — ').slice(1).join(' — ');
  try { return JSON.parse(detail).error || detail || text; } catch { return detail || text; }
};
const quando = (v: string | null) => (v ? new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const STATUS: Record<string, string> = { CANCELLED: 'cancelado', cancelled: 'cancelado', SHIPPED: 'enviado', TO_CONFIRM_RECEIVE: 'entregue (aguardando)', COMPLETED: 'concluído',
  TO_RETURN: 'devolução pedida', READY_TO_SHIP: 'pronto para enviar', PROCESSED: 'processado', paid: 'pago', DELIVERED: 'entregue', IN_TRANSIT: 'em trânsito' };

export default function MarketplaceReturnsPage() {
  const { codigo = '' } = useParams();
  const navigate = useNavigate();
  const [busca, setBusca] = useState(codigo);
  const [pedidos, setPedidos] = useState<Pedido[] | null>(null);
  const [aCaminho, setACaminho] = useState<ACaminho[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [fotoGrande, setFotoGrande] = useState<{ src: string; nome: string } | null>(null);

  const buscar = async (q: string) => {
    const termo = q.trim();
    if (!termo) return;
    setCarregando(true); setErro(''); setAviso('');
    try {
      const r = await vpsClient.get<{ pedidos: Pedido[] }>(`/admin/devolucoes/buscar?q=${encodeURIComponent(termo)}`);
      setPedidos(r.pedidos);
      if (!r.pedidos.length) setErro('Nenhum pedido com esse código. Confira o código da etiqueta, o nº do pedido ou o rastreio.');
    } catch (e) { setPedidos(null); setErro(errorText(e)); } finally { setCarregando(false); }
  };
  useEffect(() => {
    vpsClient.get<{ pedidos: ACaminho[] }>('/admin/devolucoes/a-caminho').then((r) => setACaminho(r.pedidos)).catch(() => {});
  }, []);
  useEffect(() => { setBusca(codigo); if (codigo) buscar(codigo); }, [codigo]);

  const enviar = (e: FormEvent) => { e.preventDefault(); const t = busca.trim().replace(/\s+/g, ''); if (t) navigate(`/admin/devolucao/${encodeURIComponent(t)}`); };

  const destinar = async (p: Pedido, it: Item, destino: 'estoque' | 'avariado') => {
    const pergunta = destino === 'estoque'
      ? `Confirmar: ${it.quantidade} un. de ${it.nome || it.sku} CHEGOU BEM e volta ao estoque?`
      : `Confirmar: ${it.quantidade} un. de ${it.nome || it.sku} chegou AVARIADO e NÃO volta ao estoque?`;
    if (!window.confirm(pergunta)) return;
    setSalvando(`${p.codigo}|${it.sku}`); setErro(''); setAviso('');
    try {
      const r = await vpsClient.post<{ ok: boolean; pedido: Pedido }>('/admin/devolucoes/destinar', { canal: p.canal, pedido: p.pedido, sku: it.sku, destino });
      setPedidos((lista) => (lista || []).map((x) => (x.codigo === p.codigo ? r.pedido : x)));
      setAviso(destino === 'estoque' ? 'Pronto: voltou ao estoque.' : 'Pronto: marcado como avariado.');
      setACaminho((l) => l.filter((x) => !(x.pedido === p.pedido && (!x.sku || x.sku === it.sku))));
    } catch (e) { setErro(errorText(e)); } finally { setSalvando(''); }
  };

  const input = 'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-base outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100';
  return <div className="mx-auto max-w-2xl space-y-4 p-4">
    <div className="flex items-center gap-2"><Undo2 className="h-5 w-5 text-slate-600" /><h1 className="text-lg font-semibold">Devolução de pedido</h1></div>
    <p className="text-sm text-slate-600">Leia o QR da etiqueta com a câmera do celular, ou digite o código da etiqueta (ex.: SG W7N2), o nº do pedido ou o rastreio.</p>
    <form onSubmit={enviar} className="flex gap-2">
      <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Código, pedido ou rastreio" className={input} autoFocus={!codigo} />
      <button className="inline-flex items-center gap-2 rounded-lg bg-slate-800 px-4 text-sm font-semibold text-white" disabled={carregando}>
        {carregando ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanLine className="h-4 w-4" />}Abrir</button>
    </form>
    {erro && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
    {aviso && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{aviso}</div>}

    {(pedidos || []).map((p) => <div key={p.codigo} className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div><div className="text-base font-semibold">{p.canalNome}</div><div className="text-sm text-slate-600">Pedido {p.pedido}</div></div>
        <div className="text-right text-sm text-slate-600"><div>{STATUS[p.status] || p.status}</div><div>{quando(p.data)}</div></div>
      </div>
      {p.rastreio && <div className="text-xs text-slate-500">Rastreio: {p.rastreio}</div>}
      {p.itens.map((it) => {
        const chave = `${p.codigo}|${it.sku}`; const feito = it.destino?.status === 'ok';
        return <div key={it.sku} className="space-y-2 rounded-lg border border-slate-200 p-3">
          <div className="flex items-start gap-3">
            {it.foto
              ? <button type="button" onClick={() => setFotoGrande({ src: it.foto!, nome: it.nome || it.sku })} aria-label="Ver foto grande"
                className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                <img src={it.foto} alt={it.nome || it.sku} loading="lazy" className="h-full w-full object-contain"
                  onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = 'none'; }} /></button>
              : <div className="flex h-[72px] w-[72px] shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-slate-300"><ImageOff className="h-5 w-5" /></div>}
            <div className="min-w-0 flex-1 space-y-1">
              <div className="break-words text-sm font-medium">
                {it.link
                  ? <a href={it.link} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline decoration-blue-200 underline-offset-2">{it.nome || it.sku}</a>
                  : (it.nome || it.sku)}
                {it.variacao ? ` · ${it.variacao}` : ''}</div>
              <div className="text-xs text-slate-500">SKU {it.sku} · {it.quantidade} un.</div>
              {it.anuncio && <a href={it.anuncio} target="_blank" rel="noopener noreferrer"
                className="inline-flex items-center gap-1 py-1 text-xs font-medium text-slate-600 underline underline-offset-2">ver anúncio <ExternalLink className="h-3 w-3" /></a>}
            </div>
          </div>
          <div className="text-xs text-slate-600">{it.estoque.texto}</div>
          {feito ? <div className="flex items-center gap-2 rounded-md bg-slate-50 p-2 text-sm text-slate-700"><PackageCheck className="h-4 w-4" />
            {it.destino!.destino === 'estoque' ? 'Voltou ao estoque' : 'Avariado (não volta)'} · {it.destino!.por || 'admin'} · {quando(it.destino!.em)}</div>
            : it.estoque.situacao === 'celular' ? null
              : <div className="flex gap-2">
                {it.destino?.status === 'erro' && <div className="text-xs text-red-600">Falhou: {it.destino.erro}. Tente de novo.</div>}
                <button onClick={() => destinar(p, it, 'estoque')} disabled={!!salvando}
                  className="flex-1 rounded-lg bg-emerald-600 px-3 py-3 text-sm font-semibold text-white disabled:opacity-50">
                  {salvando === chave ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : 'Voltar ao estoque'}</button>
                <button onClick={() => destinar(p, it, 'avariado')} disabled={!!salvando}
                  className="flex-1 rounded-lg border border-red-300 bg-white px-3 py-3 text-sm font-semibold text-red-700 disabled:opacity-50">Avariado (não volta)</button>
              </div>}
        </div>;
      })}
    </div>)}

    {fotoGrande && <div role="dialog" aria-modal="true" onClick={() => setFotoGrande(null)}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/85 p-4">
      <button type="button" onClick={() => setFotoGrande(null)} aria-label="Fechar"
        className="absolute right-3 top-3 rounded-full bg-white/90 p-2 text-slate-800"><X className="h-5 w-5" /></button>
      <img src={fotoGrande.src} alt={fotoGrande.nome} className="max-h-[80vh] max-w-full rounded-lg bg-white object-contain" />
      <div className="max-w-full text-center text-sm text-white">{fotoGrande.nome}</div>
    </div>}

    {aCaminho.length > 0 && <div className="space-y-2 rounded-xl border bg-white p-4">
      <div className="text-sm font-semibold">A caminho (cancelados depois de enviados)</div>
      {aCaminho.map((x) => <button key={`${x.codigo}|${x.sku || ''}`} onClick={() => navigate(`/admin/devolucao/${x.codigo}`)}
        className="flex w-full items-center justify-between rounded-md px-2 py-2 text-left text-sm hover:bg-slate-50">
        <span>{x.canalNome} · {x.pedido}{x.sku ? ` · ${x.sku} (${x.quantidade} un.)` : ''}</span><span className="text-xs text-slate-500">{quando(x.desde)}</span></button>)}
    </div>}
  </div>;
}
