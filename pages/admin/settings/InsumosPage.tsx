// insumos-envio-v1 (08/12/2026, pedido do dono): página "Insumos e envio" — fonte única para todos os sistemas.
// Insumos (+ Novo insumo), custo, estoque e mínimo; imposto (%), gasolina da viagem e pacotes por viagem; padrões por categoria.
// Insumo não se apaga: arquiva. Custo novo vale daqui para frente (o histórico fica guardado).
import { useEffect, useState } from 'react';
import { Loader2, Package, Plus } from 'lucide-react';
import { AplicarCategoria } from '@/components/insumos/AplicarCategoria';
import { brl, cmTexto, ehEmbalagem, errorText, insumosApi, reais, type Insumo, type InsumosConfig, type PadraoCategoria } from '@/components/insumos/insumosApi';

// insumos-nome-v1 (08/12/2026, pedido do dono): o NOME se edita na própria linha (os produtos guardam o id: o nome novo aparece sozinho).
// insumos-medidas-v1 (08/12/2026, pedido do dono): caixas e envelopes com C × L × A (cm) na linha; tipo Envelope no "+ Novo insumo";
// folga por lado nos custos da loja. Com medidas, o MdV escolhe sozinho a menor caixa onde o produto cabe.
const TIPO: Record<string, string> = { etiqueta: 'Etiqueta (sempre)', caixa: 'Caixa', envelope: 'Envelope', protecao: 'Proteção', outro: 'Outro' };
const input = 'h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm outline-none focus:border-blue-400';
// insumos-layout-v1: campos de medida sem o px-2 (as classes de largura/padding brigavam com as do `input`), para caber "22,5".
const inputMedida = 'h-9 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-0.5 text-center text-sm outline-none focus:border-blue-400';
// envelope-2-medidas-v1 (08/12/2026, pedido do dono: "para envelope não tem as 3 medidas"): envelope é plano, só C × L.
// Na linha do envelope o campo A some (o lugar fica vazio: colunas alinhadas com as caixas); a API grava a altura NULL.

function LinhaInsumo({ i, onSalvo }: { i: Insumo; onSalvo: (msg: string) => void }) {
  const [nome, setNome] = useState(i.nome);
  const [med, setMed] = useState({ c: cmTexto(i.comp_cm), l: cmTexto(i.larg_cm), a: cmTexto(i.alt_cm) });
  const [custo, setCusto] = useState(reais(i.custo_cents));
  const [minimo, setMinimo] = useState(i.estoque_min == null ? '' : String(i.estoque_min));
  const [entrada, setEntrada] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setOcupado(true); setErro('');
    try { await fn(); onSalvo(msg); } catch (e) { setErro(errorText(e)); } finally { setOcupado(false); }
  };
  const emb = ehEmbalagem(i);
  const envelope = i.tipo === 'envelope';
  const medMudou = emb && (med.c !== cmTexto(i.comp_cm) || med.l !== cmTexto(i.larg_cm) || (!envelope && med.a !== cmTexto(i.alt_cm)));
  const mudou = nome !== i.nome || medMudou || custo !== reais(i.custo_cents) || minimo !== (i.estoque_min == null ? '' : String(i.estoque_min));
  const salvarLinha = () => {
    if (!nome.trim()) { setErro('O nome não pode ficar vazio.'); return; }
    void run(() => insumosApi.salvar(i.id, { nome: nome.trim(), custo, estoque_min: minimo, ...(emb ? { comp_cm: med.c, larg_cm: med.l, alt_cm: envelope ? '' : med.a } : {}) }), `${nome.trim()} salvo.`);
  };
  // insumos-layout-v1 (08/12/2026, pedido do dono): colunas de largura fixa (colgroup na tabela), tudo centrado na vertical,
  // sem quebra de linha; "Salvar" sempre no mesmo lugar (na Etiqueta, um espaço invisível do tamanho do "Arquivar").
  const btnAcao = 'h-9 w-[76px] whitespace-nowrap rounded-lg text-xs';
  return <tr className={`align-middle ${i.ativo ? '' : 'opacity-50'}`}>
    <td className="py-2 pr-3 text-sm font-medium"><input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={80} aria-label={`Nome do insumo ${i.nome}`} className={`${input} font-medium`} />
      <div className="truncate text-xs font-normal text-slate-500">{TIPO[i.tipo] || i.tipo}{i.sempre && i.tipo !== 'etiqueta' ? ' · sempre' : ''}{!i.ativo ? ' · arquivado' : ''}</div></td>
    <td className="py-2 pr-3">{emb ? <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-1 text-xs text-slate-500">
      <input value={med.c} onChange={(e) => setMed({ ...med, c: e.target.value })} inputMode="decimal" placeholder="C" aria-label="Comprimento (cm)" className={inputMedida} /><span>×</span>
      <input value={med.l} onChange={(e) => setMed({ ...med, l: e.target.value })} inputMode="decimal" placeholder="L" aria-label="Largura (cm)" className={inputMedida} />
      {envelope ? <><span aria-hidden="true" className="invisible">×</span><span className="text-center text-[10px] leading-tight text-slate-400" title="Envelope é plano: só comprimento × largura">plano</span></>
        : <><span>×</span><input value={med.a} onChange={(e) => setMed({ ...med, a: e.target.value })} inputMode="decimal" placeholder="A" aria-label="Altura (cm)" className={inputMedida} /></>}</div>
      : <div className="text-center text-xs text-slate-300">—</div>}</td>
    <td className="py-2 pr-3"><div className="flex items-center gap-1 text-sm">R$<input value={custo} onChange={(e) => setCusto(e.target.value)} inputMode="decimal" className={`${input} min-w-0`} /></div></td>
    <td className="whitespace-nowrap py-2 pr-3 text-sm">{i.estoque == null ? <span className="text-xs text-slate-400">sem controle</span> : i.estoque}
      {i.estoque != null && i.estoque_min != null && i.estoque <= i.estoque_min && <div className="text-xs font-semibold text-red-600">acabando</div>}</td>
    <td className="py-2 pr-3"><input value={minimo} onChange={(e) => setMinimo(e.target.value)} inputMode="numeric" placeholder="—" className={`${input} min-w-0`} /></td>
    <td className="py-2 pr-3"><div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1"><input value={entrada} onChange={(e) => setEntrada(e.target.value)} inputMode="numeric" placeholder="qtd" className={`${input} min-w-0`} />
      <button type="button" disabled={ocupado || !entrada} className="h-9 whitespace-nowrap rounded-lg border px-2 text-xs disabled:opacity-40"
        onClick={() => run(async () => { await insumosApi.entrada(i.id, Number.parseInt(entrada, 10)); setEntrada(''); }, `Entrada de ${entrada} em ${i.nome}.`)}>Dar entrada</button></div></td>
    <td className="py-2"><div className="flex justify-end gap-1">
      <button type="button" disabled={ocupado || !mudou} className={`${btnAcao} bg-slate-800 font-semibold text-white disabled:opacity-30`}
        onClick={salvarLinha}>Salvar</button>
      {i.tipo !== 'etiqueta' ? <button type="button" disabled={ocupado} className={`${btnAcao} border`}
        onClick={() => { if (i.ativo && !window.confirm(`Arquivar ${i.nome}? Ele sai das listas, mas o histórico fica.`)) return; void run(() => insumosApi.salvar(i.id, { ativo: !i.ativo }), i.ativo ? `${i.nome} arquivado.` : `${i.nome} reativado.`); }}>
        {i.ativo ? 'Arquivar' : 'Reativar'}</button> : <span aria-hidden="true" className="invisible inline-block h-9 w-[76px] shrink-0" />}
    </div>{erro && <div className="text-right text-xs text-red-600">{erro}</div>}</td>
  </tr>;
}

export default function InsumosPage() {
  const [insumos, setInsumos] = useState<Insumo[] | null>(null);
  const [cfg, setCfg] = useState<InsumosConfig | null>(null);
  const [padroes, setPadroes] = useState<PadraoCategoria[]>([]);
  const [form, setForm] = useState({ imposto: '', gasolina: '', pacotes: '', folga: '0,5', espMax: '4' });
  const [novo, setNovo] = useState<{ nome: string; tipo: string; custo: string; comp_cm: string; larg_cm: string; alt_cm: string } | null>(null);
  const [abrirCat, setAbrirCat] = useState('');
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [salvando, setSalvando] = useState(false);

  const carregar = async () => {
    try {
      const r = await insumosApi.painel();
      setInsumos(r.insumos); setCfg(r.config); setPadroes(r.padroesCategoria);
      setForm({ imposto: r.config.imposto_pct == null ? '' : String(r.config.imposto_pct).replace('.', ','), gasolina: reais(r.config.gasolina_viagem_cents), pacotes: String(r.config.pacotes_por_viagem), folga: cmTexto(r.config.folga_cm ?? 0.5), espMax: cmTexto(r.config.envelope_esp_max_cm ?? 4) });
    } catch (e) { setErro(errorText(e)); }
  };
  useEffect(() => { void carregar(); }, []);
  const ok = (msg: string) => { setAviso(msg); setErro(''); void carregar(); };

  const salvarConfig = async () => {
    setSalvando(true); setErro('');
    try { await insumosApi.config({ imposto_pct: form.imposto, gasolina_viagem: form.gasolina, pacotes_por_viagem: form.pacotes, folga_cm: form.folga, envelope_esp_max_cm: form.espMax }); ok('Custos da loja salvos.'); }
    catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
  };
  const criar = async () => {
    if (!novo) return;
    setSalvando(true); setErro('');
    const emb = novo.tipo === 'caixa' || novo.tipo === 'envelope';
    const corpo = !emb ? { nome: novo.nome, tipo: novo.tipo, custo: novo.custo } : novo.tipo === 'envelope' ? { ...novo, alt_cm: '' } : novo;
    try { await insumosApi.criar(corpo); setNovo(null); ok(`${novo.nome} criado.`); } catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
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
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <label className="text-sm">Imposto (% do preço de venda)<input value={form.imposto} onChange={(e) => setForm({ ...form, imposto: e.target.value })} inputMode="decimal" placeholder="ex.: 6" className={input} /></label>
        <label className="text-sm">Gasolina por viagem (R$)<input value={form.gasolina} onChange={(e) => setForm({ ...form, gasolina: e.target.value })} inputMode="decimal" className={input} /></label>
        <label className="text-sm">Pacotes por viagem (média)<input value={form.pacotes} onChange={(e) => setForm({ ...form, pacotes: e.target.value })} inputMode="numeric" className={input} /></label>
        <label className="text-sm">Folga da caixa por lado (cm)<input value={form.folga} onChange={(e) => setForm({ ...form, folga: e.target.value })} inputMode="decimal" placeholder="0,5" className={input} /></label>
        <label className="text-sm">Espessura máxima no envelope (cm)<input value={form.espMax} onChange={(e) => setForm({ ...form, espMax: e.target.value })} inputMode="decimal" placeholder="4" className={input} /></label>
      </div>
      <div className="text-xs text-slate-600">Caixa automática: o produto (C × L × A do cadastro, girando) + a folga de cada lado tem que caber; fica a menor caixa/envelope.</div>
      <div className="text-xs text-slate-600">Envelope é plano (só C × L) e estica: cabe se maior + menor ≤ C e média + menor ≤ L (com a folga, pode girar) e a espessura até o máximo acima.</div>
      <div className="text-xs text-slate-600">Entre as que cabem, fica a mais barata (empate: a menor).</div>
      <div className="text-xs text-slate-600">Gasolina por pacote: <b>{brl(gasPacote)}</b> (entra em todo envio).</div>
      <button type="button" onClick={salvarConfig} disabled={salvando} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Salvar custos da loja</button>
    </section>

    <section className="space-y-3 rounded-xl border bg-white p-4">
      <div className="flex items-center justify-between"><h2 className="font-semibold">Insumos</h2>
        <button type="button" onClick={() => setNovo({ nome: '', tipo: 'protecao', custo: '', comp_cm: '', larg_cm: '', alt_cm: '' })} className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white"><Plus className="h-4 w-4" />Novo insumo</button></div>
      {novo && <div className="grid gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 sm:grid-cols-4">
        <input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} placeholder="Nome (ex.: Saco plástico)" className={input} autoFocus />
        <select value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })} className={input}>
          <option value="caixa">Caixa (uma por pedido)</option><option value="envelope">Envelope (plástico/bolha, um por pedido)</option><option value="protecao">Proteção (marcar no produto)</option><option value="outro">Outro (marcar no produto)</option></select>
        <input value={novo.custo} onChange={(e) => setNovo({ ...novo, custo: e.target.value })} placeholder="Custo R$" inputMode="decimal" className={input} />
        <div className="flex gap-2"><button type="button" onClick={criar} disabled={salvando || !novo.nome.trim()} className="rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white disabled:opacity-50">Criar</button>
          <button type="button" onClick={() => setNovo(null)} className="rounded-lg border px-3 text-sm">Cancelar</button></div>
        {(novo.tipo === 'caixa' || novo.tipo === 'envelope') && <div className="flex items-center gap-1 text-sm sm:col-span-4">Medidas (cm):
          <input value={novo.comp_cm} onChange={(e) => setNovo({ ...novo, comp_cm: e.target.value })} inputMode="decimal" placeholder="Comprimento" className={`${input} w-28`} />×
          <input value={novo.larg_cm} onChange={(e) => setNovo({ ...novo, larg_cm: e.target.value })} inputMode="decimal" placeholder="Largura" className={`${input} w-28`} />
          {novo.tipo === 'envelope' ? <span className="text-xs text-slate-500">(envelope é plano: só comprimento × largura)</span>
            : <>×<input value={novo.alt_cm} onChange={(e) => setNovo({ ...novo, alt_cm: e.target.value })} inputMode="decimal" placeholder="Altura" className={`${input} w-28`} /></>}</div>}
      </div>}
      <div className="overflow-x-auto"><table className="w-full min-w-[920px] table-fixed">
        <colgroup><col /><col className="w-[180px]" /><col className="w-[112px]" /><col className="w-[96px]" /><col className="w-[76px]" /><col className="w-[164px]" /><col className="w-[160px]" /></colgroup>
        <thead><tr className="whitespace-nowrap text-left align-middle text-xs text-slate-500"><th className="pb-2 pr-3 font-medium">Insumo (nome editável)</th><th className="pb-2 pr-3 text-center font-medium">Medidas C×L×A (cm)</th><th className="pb-2 pr-3 font-medium">Custo</th><th className="pb-2 pr-3 font-medium">Estoque</th><th className="pb-2 pr-3 font-medium">Mínimo</th><th className="pb-2 pr-3 font-medium">Entrada</th><th className="pb-2 text-right font-medium"><span className="sr-only">Ações</span></th></tr></thead>
        <tbody className="divide-y">{insumos.map((i) => <LinhaInsumo key={`${i.id}-${i.nome}-${i.custo_cents}-${i.estoque}-${i.estoque_min}-${i.ativo}-${i.comp_cm}-${i.larg_cm}-${i.alt_cm}`} i={i} onSalvo={ok} />)}</tbody>
      </table></div>
      <ul className="list-disc space-y-1 pl-5 text-xs text-slate-500">
        <li>Custo por pedido: etiqueta + a maior caixa + proteções marcadas, uma vez só.</li>
        <li>Mudar o nome vale em todo lugar: os produtos guardam o insumo, não o nome.</li>
        <li>Caixa/envelope com medidas: produto sem regra própria (nem da família ou do modelo) usa a mais barata onde cabe.</li>
        <li>Envelope: só comprimento × largura (é plano).</li>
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
