// insumos-envio-v1 (08/12/2026, pedido do dono): bloco "Envio" no cadastro do produto.
// [v] Etiqueta sempre · Caixa: Nenhuma | P | M | G | GG · [ ] Plástico bolha · [ ] Fita adesiva (e os insumos novos).
// Mostra de onde vem (próprio do produto / da família / do modelo / padrão da categoria) e o custo do envio.
// "Usar como padrão da categoria" grava o padrão; "Usar o padrão da categoria" volta a seguir o padrão.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Package } from 'lucide-react';
import { AplicarCategoria } from './AplicarCategoria';
import { brl, ehEmbalagem, errorText, insumosApi, medidasTexto, type EnvioProduto } from './insumosApi';

// insumos-medidas-v1 (08/12/2026, pedido do dono): caixa automática pelo tamanho (mostra a caixa e as medidas; trocar à mão vira regra do produto/família).
const ORIGEM: Record<string, string> = { 'automática pelo tamanho': 'Automática pelo tamanho', 'próprio do produto': 'Próprio do produto', 'da família': 'Da família', 'do modelo': 'Do modelo', 'padrão da categoria': 'Padrão da categoria', nenhuma: 'Sem regra: só a etiqueta' };

export function EnvioProdutoBlock({ productId }: { productId: string }) {
  const [dados, setDados] = useState<EnvioProduto | null>(null);
  const [caixaId, setCaixaId] = useState<number | null>(null);
  const [extras, setExtras] = useState<number[]>([]);
  const [padrao, setPadrao] = useState(false);
  const [familia, setFamilia] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [aviso, setAviso] = useState('');
  const [conferirCategoria, setConferirCategoria] = useState(false);

  const carregar = async () => {
    try {
      const r = await insumosApi.envio(productId);
      setDados(r); setCaixaId(r.regra.caixaId); setExtras(r.regra.extras); setErro('');
    } catch (e) { setErro(errorText(e)); }
  };
  useEffect(() => { void carregar(); }, [productId]);

  if (erro && !dados) return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">Envio: {erro}</div>;
  if (!dados) return <div className="rounded-xl border bg-white p-4 text-sm text-slate-500"><Loader2 className="inline h-4 w-4 animate-spin" /> Carregando o envio...</div>;

  const caixas = dados.insumos.filter((i) => ehEmbalagem(i) && !i.sempre);
  const sempre = dados.insumos.filter((i) => i.sempre);
  const marcaveis = dados.insumos.filter((i) => !ehEmbalagem(i) && !i.sempre);
  const auto = dados.automatica;
  const MOTIVO: Record<string, string> = {
    'sem medida': 'Sem medida no produto: preencha as dimensões para a caixa automática funcionar.',
    'nenhuma caixa cabe': `Nenhuma caixa cabe${auto?.medidasTexto ? ` (produto ${auto.medidasTexto})` : ''}: cadastre uma maior em Insumos e envio ou escolha à mão.`,
    'nenhuma caixa com medidas': 'Caixa automática desligada: as caixas ainda não têm medidas em Insumos e envio.',
  };
  const cat = dados.produto.categoria || 'da categoria';

  const salvar = async () => {
    setSalvando(true); setErro(''); setAviso('');
    try {
      const escopo = familia && dados.produto.familiaId ? 'familia' : 'produto';
      const r = await insumosApi.salvarEnvio({ escopo, escopoId: escopo === 'familia' ? dados.produto.familiaId : productId, caixaId, extras, padraoCategoria: padrao && escopo === 'produto' });
      setAviso(r.padraoCategoria ? `Salvo. Agora é o padrão de ${cat}.` : 'Envio salvo.');
      if (r.padraoCategoria) setConferirCategoria(true);
      setPadrao(false);
      await carregar();
    } catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
  };
  const seguirPadrao = async () => {
    if (!dados.padraoCategoria) return;
    if (!window.confirm(`Usar o padrão de ${cat} (${dados.padraoCategoria.resumo}) neste produto?`)) return;
    setSalvando(true); setErro(''); setAviso('');
    try {
      await insumosApi.salvarEnvio({ escopo: 'produto', escopoId: productId, remover: true });
      setAviso(`Segue o padrão de ${cat}.`); await carregar();
    } catch (e) { setErro(errorText(e)); } finally { setSalvando(false); }
  };

  const proprio = dados.regra.origem === 'próprio do produto' || dados.regra.origem === 'da família';
  return <div data-envio-produto className="space-y-3 rounded-xl border bg-white p-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2"><Package className="h-5 w-5 text-slate-600" /><h2 className="text-lg font-semibold">Envio</h2></div>
      <div className="text-sm text-slate-600">Custo do envio: <b>{brl(dados.custo.cents)}</b></div>
    </div>
    <div className="text-xs text-slate-500">Origem: <b>{ORIGEM[dados.regra.origem] || dados.regra.origem}</b>{dados.regra.origem === 'automática pelo tamanho' && auto?.caixa ? <>: <b>{auto.caixa}</b>{auto.medidasTexto ? ` (produto ${auto.medidasTexto})` : ''}{auto.deitado ? ' · cabe deitado' : ''}</> : null} · <Link to="/admin/insumos" className="text-blue-700 underline">Insumos e envio</Link></div>
    {dados.regra.origem === 'automática pelo tamanho' && <div className="text-xs text-slate-500">Para trocar, escolha outra caixa e salve: vira regra do produto (ou da família).</div>}
    {auto?.motivo && MOTIVO[auto.motivo] && <div className="text-xs text-amber-700">{MOTIVO[auto.motivo]}</div>}
    {proprio && auto?.caixa && dados.regra.caixaId !== auto.caixaId && <div className="text-xs text-slate-500">Pelo tamanho seria: {auto.caixa}.</div>}

    {sempre.map((i) => <label key={i.id} className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked disabled /> {i.nome} <span className="text-xs text-slate-500">(sempre · {brl(i.custo_cents)})</span></label>)}
    <label className="flex flex-wrap items-center gap-2 text-sm">Caixa/envelope:
      <select value={caixaId ?? ''} onChange={(e) => setCaixaId(e.target.value ? Number(e.target.value) : null)} className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm">
        <option value="">Nenhuma</option>
        {caixas.map((c) => <option key={c.id} value={c.id}>{c.nome}{medidasTexto(c) ? ` ${medidasTexto(c)}` : ''} ({brl(c.custo_cents)})</option>)}
      </select></label>
    {marcaveis.map((i) => <label key={i.id} className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={extras.includes(i.id)} onChange={(e) => setExtras((l) => (e.target.checked ? [...l, i.id] : l.filter((x) => x !== i.id)))} /> {i.nome} <span className="text-xs text-slate-500">({brl(i.custo_cents)})</span></label>)}

    {dados.produto.familiaId && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={familia} onChange={(e) => { setFamilia(e.target.checked); if (e.target.checked) setPadrao(false); }} /> Salvar para toda a família (variações)</label>}
    {dados.produto.categoriaId && !familia && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={padrao} onChange={(e) => setPadrao(e.target.checked)} /> Usar como padrão da categoria {cat}</label>}

    <div className="flex flex-wrap gap-2">
      <button type="button" onClick={salvar} disabled={salvando} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{salvando ? 'Salvando...' : 'Salvar envio'}</button>
      {dados.padraoCategoria && proprio && <button type="button" onClick={seguirPadrao} disabled={salvando}
        className="rounded-lg border border-slate-300 px-3 py-2 text-sm">Aplicar padrão da categoria ({dados.padraoCategoria.resumo})</button>}
    </div>
    {!dados.padraoCategoria && dados.produto.categoriaId && <div className="text-xs text-slate-500">{cat} ainda não tem padrão de envio.</div>}
    {erro && <div className="text-sm text-red-700">{erro}</div>}
    {aviso && <div className="text-sm text-emerald-700">{aviso}</div>}
    {conferirCategoria && dados.produto.categoriaId && dados.padraoCategoria &&
      <AplicarCategoria categoriaId={dados.produto.categoriaId} categoria={dados.produto.categoria} resumo={dados.padraoCategoria.resumo} ignorar={productId} />}
    {dados.imposto_pct == null && <div className="text-xs text-amber-700">Imposto (%) ainda não configurado em Insumos e envio.</div>}
  </div>;
}
