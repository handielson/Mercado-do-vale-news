import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, PackageCheck, Printer, ScanLine } from 'lucide-react';
import { entradaConferencia, ConferenciaBusca, LoteFrete, reaisParaCents, centsParaReais, custoPrevisto } from '../../services/entradaConferencia';
import { categoryService } from '../../services/categories';
import { productService } from '../../services/products';
import { findBlingProductByExactSku, importBlingProducts, DEFAULT_ENABLED_FIELDS } from '../../services/blingService';
import { LabelPrintModal } from '../products/LabelPrintModal';
import type { Product } from '../../types/product';

// entrada-conferencia-v1 (15/12/2026). Dono: "não quero fazer por aqui, temos que fazer por lá".
// Bipar/digitar → produto do pré-cadastro do Bling (inativo) → completar quantidade, preço do site, preço de venda, peso, EAN e
// categoria → Concluir: ativa no Bling, importa no MdV pelo caminho de sempre, grava o custo (site + 10% + frete do lote) e
// imprime as etiquetas na P50. Produto que já existe no MdV: a entrada é no Bling (o estoque vem sozinho) e aqui saem as etiquetas.
type Cat = { id: string; name: string; parent_id?: string | null };
const caminhoDe = (cats: Cat[], id: string) => {
    const byId = new Map(cats.map(c => [c.id, c])); const partes: string[] = []; let c = byId.get(id); let n = 0;
    while (c && n++ < 5) { partes.unshift(c.name); c = c.parent_id ? byId.get(c.parent_id) : undefined; }
    return partes.join(' › ');
};
const erroTexto = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — '); try { return JSON.parse(d).error || d || t; } catch { return d || t; } };

export const ConferenciaBlingPanel: React.FC = () => {
    const [codigo, setCodigo] = useState('');
    const [busca, setBusca] = useState<ConferenciaBusca | null>(null);
    const [buscando, setBuscando] = useState(false);
    const [cats, setCats] = useState<Cat[]>([]);
    const [lotes, setLotes] = useState<LoteFrete[]>([]);
    const [f, setF] = useState({ quantidade: '', precoSite: '', precoVenda: '', pesoG: '', ean: '', semEan: false, categoryId: '', loteId: '' });
    const [etapa, setEtapa] = useState('');
    const [erro, setErro] = useState('');
    const [pendenteImport, setPendenteImport] = useState<{ sku: string; categoryId: string; quantidade: number } | null>(null);
    const [feito, setFeito] = useState('');
    const [etiqueta, setEtiqueta] = useState<{ product: Product; copias: number; auto: boolean } | null>(null);
    const [novoLote, setNovoLote] = useState<{ nome: string; frete: string; valor: string; nfs: string } | null>(null);

    useEffect(() => {
        categoryService.list().then(l => setCats((l || []) as Cat[])).catch(() => {});
        entradaConferencia.lotes().then(r => setLotes(r.lotes || [])).catch(() => {});
    }, []);
    const catsOrdenadas = useMemo(() => cats.map(c => ({ id: c.id, caminho: caminhoDe(cats, c.id) })).sort((a, b) => a.caminho.localeCompare(b.caminho)), [cats]);
    const lote = lotes.find(l => l.id === f.loteId) || null;
    const siteCents = reaisParaCents(f.precoSite); const vendaCents = reaisParaCents(f.precoVenda);
    const custo = siteCents > 0 ? custoPrevisto(siteCents, lote?.taxaFrete || 0) : 0;
    const margem = custo > 0 && vendaCents > 0 ? (vendaCents - custo) / vendaCents : null;
    const p = busca?.produto;

    const buscar = async (e?: React.FormEvent) => {
        e?.preventDefault();
        const c = codigo.trim(); if (!c || buscando) return;
        setBuscando(true); setErro(''); setFeito(''); setBusca(null); setPendenteImport(null);
        try {
            const r = await entradaConferencia.buscar(c);
            setBusca(r);
            if (r.existe === 'bling' && r.produto) {
                setF({ quantidade: r.produto.estoqueBling ? String(r.produto.estoqueBling) : '', precoSite: '',
                    precoVenda: r.produto.precoVendaCents ? (r.produto.precoVendaCents / 100).toFixed(2).replace('.', ',') : '',
                    pesoG: r.produto.pesoKg ? String(Math.round(r.produto.pesoKg * 1000)) : '', ean: r.produto.ean || '', semEan: false,
                    categoryId: r.categoria?.sugerida?.id || '', loteId: r.lote?.id || '' });
            }
        } catch (err) { setErro(erroTexto(err)); } finally { setBuscando(false); }
    };

    const importarEImprimir = async (sku: string, categoryId: string, quantidade: number) => {
        setEtapa('Trazendo para o MdV…');
        const bp = await findBlingProductByExactSku(sku);
        if (!bp) throw new Error('O Bling ainda não devolveu o produto ativo. Tente "Importar de novo" em alguns segundos.');
        const res = await importBlingProducts([bp], DEFAULT_ENABLED_FIELDS, categoryId, () => {});
        if (res.errors?.length) throw new Error(`Importação: ${res.errors.map((x) => `${x.sku || x.name}: ${x.reason}`).join('; ')}`);
        const prod = await productService.getBySku(sku);
        if (!prod) throw new Error('O produto não apareceu no MdV depois da importação.');
        setEtapa('Gravando o custo…');
        await entradaConferencia.gravarCusto(sku, prod.id);
        setPendenteImport(null);
        setFeito(`${sku} conferido: ativo no Bling, no MdV com o custo calculado. Etiquetas indo para a P50.`);
        setEtiqueta({ product: prod, copias: Math.max(1, quantidade), auto: true });
        setBusca(null); setCodigo('');
    };

    const concluir = async () => {
        if (!p?.blingId || etapa) return;
        const quantidade = Number(f.quantidade);
        if (!(quantidade > 0)) return setErro('Informe a quantidade que chegou.');
        if (!f.categoryId) return setErro('Escolha a categoria.');
        setErro(''); setEtapa('Ativando no Bling…');
        try {
            await entradaConferencia.concluir({ blingId: p.blingId, precoSiteCents: siteCents, precoVendaCents: vendaCents,
                pesoKg: Number(f.pesoG) / 1000, ean: f.semEan ? undefined : f.ean.trim(), semEan: f.semEan, loteId: f.loteId || null });
            setPendenteImport({ sku: p.sku, categoryId: f.categoryId, quantidade });
            await importarEImprimir(p.sku, f.categoryId, quantidade);
        } catch (err) { setErro(erroTexto(err)); } finally { setEtapa(''); }
    };

    const tentarImportar = async () => {
        if (!pendenteImport || etapa) return;
        setErro('');
        try { await importarEImprimir(pendenteImport.sku, pendenteImport.categoryId, pendenteImport.quantidade); }
        catch (err) { setErro(erroTexto(err)); } finally { setEtapa(''); }
    };

    const etiquetasExistente = async () => {
        if (!p?.id) return;
        try { const prod = await productService.getById(p.id); if (prod) setEtiqueta({ product: prod as Product, copias: 1, auto: false }); }
        catch (err) { setErro(erroTexto(err)); }
    };

    const salvarLote = async () => {
        if (!novoLote) return;
        try {
            const r = await entradaConferencia.criarLote({ nome: novoLote.nome, freteCents: reaisParaCents(novoLote.frete), valorCents: reaisParaCents(novoLote.valor),
                nfs: novoLote.nfs.split(/[\s,;]+/).filter(Boolean) });
            setLotes(l => [r.lote, ...l]); setF(x => ({ ...x, loteId: r.lote.id })); setNovoLote(null);
        } catch (err) { setErro(erroTexto(err)); }
    };

    const campo = 'w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm';
    return (
        <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-800 font-semibold"><PackageCheck size={18} /> Conferência da chegada (pré-cadastro do Bling)</div>
            <form onSubmit={buscar} className="flex gap-2">
                <input value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Bipe a caixa ou digite o SKU (ex.: LEY-28)" className={campo} autoComplete="off" />
                <button type="submit" disabled={buscando || !codigo.trim()} className="px-3 py-1.5 rounded-md bg-emerald-600 text-white text-sm disabled:opacity-50 flex items-center gap-1">
                    {buscando ? <Loader2 size={16} className="animate-spin" /> : <ScanLine size={16} />} Buscar
                </button>
            </form>

            {busca?.existe === 'nenhum' && <p className="text-sm text-slate-600">Não achei esse código no MdV nem no Bling.</p>}
            {busca?.existe === 'mdv' && p && (
                <div className="rounded-md bg-slate-50 border border-slate-200 p-3 text-sm space-y-2">
                    <p><b>{p.sku}</b> · {p.nome} já está no MdV.</p>
                    <p className="text-slate-600">Dê a entrada no Bling: o estoque vem sozinho para o MdV, a Shopee e o Mercado Livre.</p>
                    <button type="button" onClick={etiquetasExistente} className="px-3 py-1.5 rounded-md border border-slate-300 bg-white flex items-center gap-1"><Printer size={16} /> Imprimir etiquetas</button>
                </div>
            )}
            {busca?.existe === 'bling' && p && (!p.preCadastro || p.situacao !== 'I') && (
                <p className="text-sm text-amber-800">{p.sku} está no Bling {p.situacao === 'A' ? 'ativo' : ''}, mas não é um pré-cadastro aguardando conferência. Importe pela página do Bling.</p>
            )}
            {busca?.existe === 'bling' && p && p.preCadastro && p.situacao === 'I' && p.formato === 'V' && (
                <p className="text-sm text-amber-800">{p.sku} tem variações ({p.variacoes?.map(v => v.sku).join(', ')}): a conferência de produto com variação chega na próxima versão.</p>
            )}
            {busca?.existe === 'bling' && p && p.preCadastro && p.situacao === 'I' && p.formato !== 'V' && (
                <div className="space-y-3">
                    <div className="flex gap-3 items-start">
                        {p.foto && <img src={p.foto} alt="" className="w-16 h-16 object-cover rounded border" />}
                        <div className="text-sm">
                            <p className="font-medium">{p.nome}</p>
                            <p className="text-slate-600">{p.sku} · {p.marca || 'sem marca'} · NCM {p.ncm || '—'}{p.origem ? ` · ${p.origem}` : ''}</p>
                            <p className="text-slate-600">Estoque no Bling: {p.estoqueBling ?? '—'}</p>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-sm">
                        <label>Quantidade que chegou<input inputMode="numeric" value={f.quantidade} onChange={e => setF({ ...f, quantidade: e.target.value.replace(/\D/g, '') })} className={campo} /></label>
                        <label>Preço no site (pedido)<input inputMode="decimal" value={f.precoSite} onChange={e => setF({ ...f, precoSite: e.target.value })} placeholder="R$" className={campo} /></label>
                        <label>Preço de venda<input inputMode="decimal" value={f.precoVenda} onChange={e => setF({ ...f, precoVenda: e.target.value })} placeholder="R$" className={campo} /></label>
                        <label>Peso com embalagem (g)<input inputMode="numeric" value={f.pesoG} onChange={e => setF({ ...f, pesoG: e.target.value.replace(/\D/g, '') })} className={campo} /></label>
                        <label>EAN da caixa<input value={f.ean} disabled={f.semEan} onChange={e => setF({ ...f, ean: e.target.value.replace(/\D/g, '') })} className={campo} /></label>
                        <label className="flex items-center gap-2 mt-5"><input type="checkbox" checked={f.semEan} onChange={e => setF({ ...f, semEan: e.target.checked })} /> Sem EAN</label>
                    </div>
                    <div className="text-sm space-y-1">
                        <label className="block">Categoria
                            <select value={f.categoryId} onChange={e => setF({ ...f, categoryId: e.target.value })} className={campo}>
                                <option value="">Escolha…</option>
                                {catsOrdenadas.map(c => <option key={c.id} value={c.id}>{c.caminho}</option>)}
                            </select>
                        </label>
                        {busca.categoria?.sugerida ? <p className="text-emerald-700">Sugerida: {busca.categoria.sugerida.caminho} ({busca.categoria.sugerida.motivo})</p>
                            : <p className="text-amber-700">Sem sugestão: nenhum produto parecido no MdV. Escolha a categoria.</p>}
                    </div>
                    <div className="text-sm space-y-1">
                        <label className="block">Lote de frete
                            <select value={f.loteId} onChange={e => setF({ ...f, loteId: e.target.value })} className={campo}>
                                <option value="">Sem frete (só os 10% de imposto)</option>
                                {lotes.map(l => <option key={l.id} value={l.id}>{l.nome} · frete {centsParaReais(l.freteCents)} ({(l.taxaFrete * 100).toFixed(2)}%)</option>)}
                            </select>
                        </label>
                        {!novoLote ? <button type="button" className="text-emerald-700 underline" onClick={() => setNovoLote({ nome: '', frete: '', valor: '', nfs: '' })}>+ Novo lote de frete</button> : (
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 border rounded p-2">
                                <input placeholder="Nome (ex.: Lote 15/12)" value={novoLote.nome} onChange={e => setNovoLote({ ...novoLote, nome: e.target.value })} className={campo} />
                                <input placeholder="Frete pago R$" value={novoLote.frete} onChange={e => setNovoLote({ ...novoLote, frete: e.target.value })} className={campo} />
                                <input placeholder="Valor dos produtos R$" value={novoLote.valor} onChange={e => setNovoLote({ ...novoLote, valor: e.target.value })} className={campo} />
                                <input placeholder="NFs (1343, 1647…)" value={novoLote.nfs} onChange={e => setNovoLote({ ...novoLote, nfs: e.target.value })} className={campo} />
                                <button type="button" onClick={salvarLote} className="px-3 py-1.5 rounded-md bg-emerald-600 text-white">Salvar lote</button>
                                <button type="button" onClick={() => setNovoLote(null)} className="px-3 py-1.5 rounded-md border">Cancelar</button>
                            </div>
                        )}
                    </div>
                    <div className="rounded-md bg-slate-50 border p-2 text-sm">
                        {custo > 0 ? <>Custo: <b>{centsParaReais(custo)}</b> = site {centsParaReais(siteCents)} + 10% imposto + frete {((lote?.taxaFrete || 0) * 100).toFixed(2)}%
                            {margem !== null && <> · Margem: <b className={margem < 0.2 ? 'text-red-600' : 'text-emerald-700'}>{(margem * 100).toFixed(1)}%</b></>}</> : 'Informe o preço do site para ver o custo e a margem.'}
                    </div>
                    <button type="button" onClick={concluir} disabled={!!etapa} className="px-4 py-2 rounded-md bg-emerald-600 text-white font-medium disabled:opacity-50 flex items-center gap-2">
                        {etapa ? <><Loader2 size={16} className="animate-spin" /> {etapa}</> : 'Concluir conferência'}
                    </button>
                </div>
            )}
            {pendenteImport && !etapa && (
                <button type="button" onClick={tentarImportar} className="px-3 py-1.5 rounded-md border border-amber-400 bg-amber-50 text-amber-900 text-sm">Importar de novo ({pendenteImport.sku})</button>
            )}
            {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
            {feito && <p role="status" className="text-sm text-emerald-700">✅ {feito}</p>}
            <LabelPrintModal isOpen={!!etiqueta} product={etiqueta?.product || null} initialCopies={etiqueta?.copias} autoPrint={etiqueta?.auto} onClose={() => setEtiqueta(null)} />
        </div>
    );
};
