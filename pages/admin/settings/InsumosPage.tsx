// insumos-envio-v1 (08/12/2026, pedido do dono): página "Insumos e envio" — fonte única para todos os sistemas.
// Insumos (+ Novo insumo), custo, estoque e mínimo; imposto (%), gasolina da viagem e pacotes por viagem; padrões por categoria.
// Insumo não se apaga: arquiva. Custo novo vale daqui para frente (o histórico fica guardado).
import { useEffect, useState } from 'react';
import { Loader2, Package, Plus } from 'lucide-react';
import { AplicarCategoria } from '@/components/insumos/AplicarCategoria';
import { brl, errorText, insumosApi, reais, type Insumo, type InsumosConfig, type PadraoCategoria } from '@/components/insumos/insumosApi';

const TIPO: Record<string, string> = { etiqueta: 'Etiqueta (sempre)', caixa: 'Caixa', protecao: 'Proteção', outro: 'Outro' };
const input = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm outline-none focus:border-blue-400';

function LinhaInsumo({ i, onSalvo }: { i: Insumo; onSalvo: (msg: string) => void }) {
  const [custo, setCusto] = useState(reais(i.custo_cents));
  const [minimo, setMinimo] = useState(i.estoque_min == null ? '' : String(i.estoque_min));
  const [entrada, setEntrada] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setOcupado(true); setErro('');
    try { await fn(); onSalvo(msg); } catch (e) { setErro(errorText(e)); } finally { setOcupado(false); }
  };
  const mudou = custo !== reais(i.custo_cents) || minimo !== (i.estoque_min == null ? '' : String(i.estoque_min));
  return <tr className={i.ativo ? '' : 'opacity-50'}>
    <td className="py-2 pr-2 text-sm font-medium">{i.nome}<div className="text-xs font-normal text-slate-500">{TIPO[i.tipo] || i.tipo}{i.sempre && i.tipo !== 'etiqueta' ? ' · sempre' : ''}{!i.ativo ? ' · arquivado' : ''}</div></td>
    <td className="py-2 pr-2"><div className="flex items-center gap-1 text-sm">R$<input value={custo} onChange={(e) => setCusto(e.target.value)} inputMode="decimal" className={`${input} w-20`} /></div></td>
    <td className="py-2 pr-2 text-sm">{i.estoque == null ? <span className="text-xs text-slate-400">sem controle</span> : i.estoque}
      {i.estoque != null && i.estoque_min != null && i.estoque <= i.estoque_min && <div className="text-xs font-semibold text-red-600">acabando</div>}</td>
    <td className="py-2 pr-2"><input value={minimo} onChange={(e) => setMinimo(e.target.value)} inputMode="numeric" placeholder="—" className={`${input} w-16`} /></td>
    <td className="py-2 pr-2"><div className="flex gap-1"><input value={entrada} onChange={(e) => setEntrada(e.target.value)} inputMode="numeric" placeholder="qtd" className={`${input} w-16`} />
      <button type="button" disabled={ocupado || !entrada} className="rounded-lg border px-2 text-xs disabled:opacity-40"
        onClick={() => run(async () => { await insumosApi.entrada(i.id, Number.parseInt(entrada, 10)); setEntrada(''); }, `Entrada de ${entrada} em ${i.nome}.`)}>Dar entrada</button></div></td>
    <td className="py-2 text-right"><div className="flex justify-end gap-1">
      <button type="button" disabled={ocupado || !mudou} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-30"
        onClick={() => run(() => insumosApi.salvar(i.id, { custo, estoque_min: minimo }), `${i.nome} salvo.`)}>Salvar</button>
      {i.tipo !== 'etiqueta' && <button type="button" disabled={ocupado} className="rounded-lg border px-2 py-1.5 text-xs"
        onClick={() => { if (i.ativo && !window.confirm(`Arquivar ${i.nome}? Ele sai das listas, mas o histórico fica.`)) return; void run(() => insumosApi.salvar(i.id, { ativo: !i.ativo }), i.ativo ? `${i.nome} arquivado.` : `${i.nome} reativado.`); }}>
        {i.ativo ? 'Arquivar' : 'Reativar'}</button>}
    </div>{erro && <div className="text-xs text-red-600">{erro}</div>}</td>
  </tr>;
}

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[] | null>(null);
  const [cfg, setCfg] = useState<InsumosConfig | null>(null);
  const [padroes, setPadroes] = useState<PadraoCategoria[]>([]);
  const [form, setForm] = useState({ imposto: '', gasolina: '', pacotes: '' });
  const [novo, setNovo] = useState<{ nome: string; tipo: string; custo: string } | null>(null);
  const [abrirCat, setAbrirCat] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    try {
      const r = await insumosApi.painel();
      setInsumos(r.insumos); setCfg(r.config); setPadroes(r.padroesCategoria);
      setForm({ imposto: r.config.imposto_pct == null ? '' : String(r.config.imposto_pct).replace('.', ','), gasolina: reais(r.config.gasolina_viagem_cents), pacotes: String(r.config.pacotes_por_viagem) });
    } catch (e) { setErro(errorText(e)); }
  };
  useEffect(() => { void carregar(); }, []);
  const ok = (msg: string) => { setAviso(msg); setErro(''); void carregar(); };

  const salvarConfig = async () => {
    setSalvando(true); setErro('');
    try { await insumosApi.config({ imposto_pct: form.imposto, gasolina_viagem: form.gasolina, pacotes_por_viagem: form.pacotes }); ok('Custos da loja salvos.'); }
    catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
  };
  const criar = async () => {
    if (!novo) return;
    setSalvando(true); setErro('');
    try { await insumosApi.criar(novo); setNovo(null); ok(`${novo.nome} criado.`); } catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
  };

  if (!insumos || !cfg) return <div className="p-6 text-sm text-slate-500">{erro || <><Loader2 className="inline h-4 w-4 animate-spin" /> Carregando...</>}</div>;
  const gasPacote = Math.round((Number(String(form.gasolina).replace(',', '.')) || 0) * 100 / Math.max(1, Number.parseInt(form.pacotes, 10) || 1));
  return <div className="mx-auto max-w-5xl space-y-5 p-4">
    <div><div className="flex items-center gap-2"><Package className="h-5 w-5 text-slate-600" /><h1 className="text-xl font-semibold">Insumos e envio</h1></div>
      <p className="mt-1 text-sm text-slate-600">Fonte única dos custos de envio: o site, o painel e o Paulo leem daqui.</p></div>
    {erro && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
    {aviso && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{aviso}</div>}

    <section className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-semibold">Custos da loja</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm">Imposto (% do preço de venda)<input value={form.imposto} onChange={(e) => setForm({ ...form, imposto: e.target.value })} inputMode="decimal" placeholder="ex.: 6" className={input} /></label>
        <label className="text-sm">Gasolina por viagem (R$)<input value={form.gasolina} onChange={(e) => setForm({ ...form, gasolina: e.target.value })} inputMode="decimal" className={input} /></label>
        <label className="text-sm">Pacotes por viagem (média)<input value={form.pacotes} onChange={(e) => setForm({ ...form, pacotes: e.target.value })} inputMode="numeric" className={input} /></label>
      </div>
      <div className="text-xs text-slate-600">Gasolina por pacote: <b>{brl(gasPacote)}</b> (entra em todo envio).</div>
      <button type="button" onClick={salvarConfig} disabled={salvando} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Salvar custos da loja</button>
    </section>

    <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Insumos</h2>
        <button type="button" onClick={() => setNovo({ nome: '', tipo: 'protecao', custo: '' })} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"><Plus className="h-4 w-4" />Novo insumo</button></div>
      {novo && <div className="grid gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 sm:grid-cols-4">
        <input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Nome (ex.: Saco plástico)" className={input} autoFocus />
        <select value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })} className={input}>
          <option value="caixa">Caixa (uma por pedido)</option><option value="protecao">Proteção (marcar no produto)</option><option value="outro">Outro (marcar no produto)</option></select>
        <input value={novo.custo} onChange={(e) => setNovo({ ...novo, custo: e.target.value })} placeholder="Custo R$" inputMode="decimal" className={input} />
        <div className="flex gap-2"><button type="button" onClick={criar} disabled={salvando || !novo.nome.trim()} className="rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Criar</button>
          <button type="button" onClick={() => setNovo(null)} className="rounded-lg border px-3 text-sm">Cancelar</button></div>
      </div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[720px]">
        <thead><tr className="text-left text-xs text-slate-500"><th className="pb-2">Insumo</th><th className="pb-2">Custo</th><th className="pb-2">Estoque</th><th className="pb-2">Mínimo</th><th className="pb-2">Entrada</th><th /></tr></thead>
        <tbody className="divide-y">{insumos.map((i) => <LinhaInsumo key={`${i.id}-${i.custo_cents}-${i.estoque}-${i.estoque_min}-${i.ativo}`} i={i} onSalvo={ok} />)}</tbody>
      </table></div>
      <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
        <li>Custo por pedido: etiqueta + a maior caixa + proteções marcadas, uma vez só.</li>
        <li>Custo novo vale daqui para frente; vendas antigas usam o da época.</li>
        <li>Estoque: dê a primeira entrada para controlar; cada pedido enviado dá baixa.</li>
        <li>No mínimo, a Marta avisa no grupo (uma vez até a próxima entrada).</li>
      </ul>
    </section>

    <section className="space-y-3 rounded-xl border bg-white p-4">
      <h2 className="font-semibold">Padrões por categoria</h2>
      {!padroes.length && <p className="text-sm text-slate-500">Nenhum ainda. No cadastro do produto, bloco Envio, marque "Usar como padrão da categoria".</p>}
      {padroes.map((p) => <div key={p.categoriaId} className="space-y-2 rounded-lg border p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><span><b>{p.categoria || p.categoriaId}</b> · {p.resumo}</span>
          <button type="button" onClick={() => setAbrirCat(abrirCat === p.categoriaId ? '' : p.categoriaId)} className="rounded-lg border px-2 py-1 text-xs">Conferir produtos com envio próprio</button></div>
        {abrirCat === p.categoriaId && <AplicarCategoria categoriaId={p.categoriaId} categoria={p.categoria} resumo={p.resumo} />}
      </div>)}
    </section>
  </div>;
}
