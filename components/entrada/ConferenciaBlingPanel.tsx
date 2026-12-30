import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, PackageCheck, Printer, ScanLine } from 'lucide-react';
import { entradaConferencia, ConferenciaBusca, LoteFrete, ReposicaoPrevia, RoloP50, reaisParaCents, centsParaReais, custoPrevisto, precoSiteNoLote } from '../../services/entradaConferencia';
import { categoryService } from '../../services/categories';
import { productService } from '../../services/products';
import { findBlingProductByExactSku, importBlingProducts, searchBlingProducts, DEFAULT_ENABLED_FIELDS } from '../../services/blingService';
import { LabelPrintModal, imprimirEtiquetaDireto } from '../products/LabelPrintModal';
import type { Product } from '../../types/product';

// entrada-conferencia-v1 (15/12/2026). Dono: "não quero fazer por aqui, temos que fazer por lá".
// Bipar/digitar → produto do pré-cadastro do Bling (inativo) → completar quantidade, preço do site, preço de venda, peso, EAN e
// categoria → Concluir: ativa no Bling, importa no MdV pelo caminho de sempre, grava o custo (site + 10% + frete do lote) e
// imprime as etiquetas na P50.
// entrada-conferencia-v2 (dono: "faça a outra parte para testar tudo"): variações (uma linha por variação), reposição de produto que já
// está no MdV (custo médio + etiquetas na hora) e categoria nova sugerida (aprovada → criada no MdV e no Bling).
type Cat = { id: string; name: string; parent_id?: string | null; config?: any; warranty_days?: number; margin_wholesale?: number | null; margin_reseller?: number | null };
// entrada-passos-v1 (dono: "uma lista de todos os processos ... transação realizada com sucesso e volta para imprimir outro")
type EstadoPasso = 'espera' | 'fazendo' | 'ok' | 'aviso' | 'erro';
type Passo = { id: string; texto: string; estado: EstadoPasso; det?: string };
const PASSOS_NOVO: Passo[] = [
    { id: 'bling', texto: 'Ativando no Bling', estado: 'espera' },
    { id: 'mdv', texto: 'Cadastrando no MdV', estado: 'espera' },
    { id: 'custo', texto: 'Gravando o custo', estado: 'espera' },
    { id: 'fotos', texto: 'Fotos do Canva', estado: 'espera' },
    { id: 'video', texto: 'Vídeo do Canva', estado: 'espera' },
    { id: 'rolo', texto: 'Conferindo o rolo da P50', estado: 'espera' },
    { id: 'etiquetas', texto: 'Imprimindo as etiquetas', estado: 'espera' },
    { id: 'debora', texto: 'Descrição: seguindo para a Débora (corrige no MdV)', estado: 'espera' },
    { id: 'equipe', texto: 'Anúncios: seguindo para a equipe (Mercado Livre e Shopee)', estado: 'espera' },
];
const PASSOS_REPOSICAO: Passo[] = [
    { id: 'custo', texto: 'Gravando o custo médio', estado: 'espera' },
    { id: 'rolo', texto: 'Conferindo o rolo da P50', estado: 'espera' },
    { id: 'etiquetas', texto: 'Imprimindo as etiquetas', estado: 'espera' },
];
const ICONE: Record<EstadoPasso, string> = { espera: '⬜', fazendo: '⏳', ok: '✅', aviso: '⚠️', erro: '❌' };
type Linha = { blingId: number; sku: string; nome: string; quantidade: string; precoSite: string; precoVenda: string; pesoG: string; ean: string; semEan: boolean };
const caminhoDe = (cats: Cat[], id: string) => {
    const byId = new Map(cats.map(c => [c.id, c])); const partes: string[] = []; let c = byId.get(id); let n = 0;
    while (c && n++ < 5) { partes.unshift(c.name); c = c.parent_id ? byId.get(c.parent_id) : undefined; }
    return partes.join(' › ');
};
const erroTexto = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — '); try { return JSON.parse(d).error || d || t; } catch { return d || t; } };
const reais = (c?: number | null) => (c ? (c / 100).toFixed(2).replace('.', ',') : '');

export const ConferenciaBlingPanel: React.FC = () => {
    const [codigo, setCodigo] = useState('');
    const [busca, setBusca] = useState<ConferenciaBusca | null>(null);
    const [buscando, setBuscando] = useState(false);
    const [eanBipado, setEanBipado] = useState('');
    const [fora, setFora] = useState<{ blingId: string; sku: string; nome: string }[]>([]); // entrada-bling-ativo-v1 // entrada-ean-v1: EAN bipado que não achou: já vai preenchido quando achar pelo SKU
    const [cats, setCats] = useState<Cat[]>([]);
    const [lotes, setLotes] = useState<LoteFrete[]>([]);
    const [linhas, setLinhas] = useState<Linha[]>([]);
    const [categoryId, setCategoryId] = useState('');
    const [loteId, setLoteId] = useState('');
    const [rep, setRep] = useState({ quantidade: '', precoSite: '', jaEntrou: true });
    const [previa, setPrevia] = useState<ReposicaoPrevia | null>(null);
    const [etapa, setEtapa] = useState('');
    const [erro, setErroRaw] = useState('');
    // entrada-log-v1 (dono: "coloque o log copiável para identificar o erro"): tudo o que a Entrada faz fica num log que dá para copiar
    const [log, setLog] = useState<string[]>([]);
    const [logCopiado, setLogCopiado] = useState(false);
    const logar = (t: string) => { const h = new Date().toLocaleTimeString('pt-BR'); console.info('[entrada]', t); setLog(l => [...l.slice(-300), `${h} ${t}`]); };
    const setErro = (t: string) => { setErroRaw(t); if (t) logar(`ERRO: ${t}`); };
    const falha = (err: unknown, onde: string) => {
        const bruto = err instanceof Error ? `${err.message}${err.stack ? `\n    ${err.stack.split('\n').slice(1, 4).map(x => x.trim()).join('\n    ')}` : ''}` : String(err);
        logar(`FALHA em ${onde}: ${bruto}`); setErroRaw(erroTexto(err));
    };
    const copiarLog = async () => {
        const versao = await fetch('/VERSION.json', { cache: 'no-store' }).then(r => r.json()).then(j => j.version || '?').catch(() => '?');
        const cab = [`Entrada MdV · ${new Date().toLocaleString('pt-BR')}`, `Versão: ${versao} · ${location.href}`, `Produto: ${busca?.produto?.sku || pendenteImport?.sku || '-'}`, '---'];
        const texto = [...cab, ...log].join('\n');
        try { await navigator.clipboard.writeText(texto); } catch {
            const ta = document.createElement('textarea'); ta.value = texto; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
        }
        setLogCopiado(true); window.setTimeout(() => setLogCopiado(false), 2000);
    };
    const [pendenteImport, setPendenteImport] = useState<{ sku: string; skus: string[]; categoryId: string; quantidades: Record<string, number>; soNovas?: boolean } | null>(null);
    const [feito, setFeito] = useState('');
    // etiqueta-direta-v1: etiquetas que esperam o rolo (sem contagem ou faltando etiqueta). Saem sem abrir janela.
    const [pendentes, setPendentes] = useState<{ product: Product; copias: number }[]>([]);
    const [imprimindo, setImprimindo] = useState(false);
    const [buscandoCanva, setBuscandoCanva] = useState(false);
    // entrada-buscar-canva-v1 (dono 17/12/2026: "coloca la a opção de buscar no canva, assim quando eu colocar depois do cadastro ele vai la e pega"):
    // produto já no MdV → puxa de novo fotos e vídeo do Canva (variação busca o design do pai; página em pé do design = vídeo).
    const buscarCanva = async (productId: string) => {
        if (buscandoCanva) return; setBuscandoCanva(true); setErro(''); setFeito('');
        try {
            const prod = await productService.getById(productId);
            const alvo = String((prod as any)?.parent_id || productId);
            logar(`Canva: buscando para ${alvo === productId ? 'o produto' : 'o produto pai'} (${alvo})`);
            const m = await entradaConferencia.midia(alvo);
            const video = m.video === 'ok' ? 'vídeo enviado' : m.video === 'erro' ? `vídeo deu erro (${m.videoErro || '-'})` : 'vídeo não encontrado';
            logar(`Canva: ${m.design || 'sem design'} · ${m.fotos} foto(s) · ${video}`);
            setFeito(m.design ? `Canva (${m.design}): ${m.fotos} foto(s) · ${video}.` : `Nenhum design no Canva com o SKU ${m.sku} no fim do nome.`);
        } catch (err) { falha(err, 'buscar no Canva'); } finally { setBuscandoCanva(false); }
    };
    // rolo-p50-loja-v1 (dono: "antes de mandar imprimir tem que ver se tem a quantidade de etiqueta"): confere o rolo da P50 da loja
    const [rolo, setRolo] = useState<RoloP50 | null>(null);
    const [roloAviso, setRoloAviso] = useState('');
    const [ajuste, setAjuste] = useState('');
    const inputRef = useRef<HTMLInputElement>(null);
    const [passos, setPassos] = useState<Passo[]>([]);
    const [concluida, setConcluida] = useState('');
    const marcar = (id: string, estado: EstadoPasso, det?: string) => { logar(`passo ${id}: ${estado}${det ? ` (${det})` : ''}`); setPassos(ps => ps.map(x => (x.id === id ? { ...x, estado, det } : x))); };
    const [etiqueta, setEtiqueta] = useState<{ product: Product; copias: number; auto: boolean } | null>(null);
    const [novoLote, setNovoLote] = useState<{ nome: string; frete: string; valor: string; nfs: string } | null>(null);

    const carregarCats = () => categoryService.list(true).then(l => setCats((l || []) as Cat[])).catch(() => {});
    useEffect(() => { void carregarCats(); entradaConferencia.lotes().then(r => setLotes(r.lotes || [])).catch(() => {}); }, []);
    // etiqueta-direta-v1: acabou a impressão → passos concluídos e volta para o campo de busca (próximo produto)
    const concluirEtiquetas = (total: number) => {
        setPassos(ps => ps.map(x => (x.id === 'etiquetas' ? { ...x, estado: 'ok' as EstadoPasso, det: `${total} enviada(s) para a P50` } : x.id === 'debora' || x.id === 'equipe' ? { ...x, estado: 'ok' as EstadoPasso, det: 'segue sozinho' } : x)));
        setConcluida('✅ Entrada concluída com sucesso. Bipe o próximo produto.');
        inputRef.current?.focus();
    };
    const carregarRolo = () => entradaConferencia.rolo().then(r => { setRolo(r); return r; }).catch(() => null);
    useEffect(() => { void carregarRolo(); }, []);
    useEffect(() => { entradaConferencia.foraDoMdv().then(r => setFora(r.itens || [])).catch(() => {}); }, [feito]);
    // entrada-cor-auto-v1: cores novas que entraram sozinhas e ainda estão sem etiqueta
    const [corNova, setCorNova] = useState<{ sku: string; productId: string; qtd: number }[]>([]);
    const carregarCorNova = () => entradaConferencia.etiquetasCorNova().then(r => setCorNova(r.itens || [])).catch(() => {});
    useEffect(() => { void carregarCorNova(); }, []);
    const baixarCorNova = async (skus: string[]) => { await entradaConferencia.etiquetasCorNovaFeitas(skus).catch(() => null); void carregarCorNova(); };
    const imprimirCorNova = async () => {
        const itens: { product: Product; copias: number }[] = [];
        for (const x of corNova) { const product = await productService.getBySku(x.sku); if (product) itens.push({ product, copias: x.qtd }); }
        if (itens.length) await imprimirConferindo(itens);
    };
    /** etiqueta-direta-v1: manda direto para a P50, sem janela. Erro → fica pendente com o botão "Imprimir agora". */
    const mandarEtiquetas = async (itens: { product: Product; copias: number }[]) => {
        const total = itens.reduce((t, x) => t + x.copias, 0);
        setImprimindo(true); marcar('etiquetas', 'fazendo', `enviando ${total} etiqueta(s)`);
        const falhou: { product: Product; copias: number }[] = [];
        let msg = '';
        for (const x of itens) {
            try { await imprimirEtiquetaDireto(x.product, x.copias); if (corNova.some(c => c.sku === x.product.sku)) await baixarCorNova([x.product.sku]); }
            catch (err) { falhou.push(x); msg = err instanceof Error ? err.message : 'Não consegui mandar para a P50.'; }
        }
        setImprimindo(false); void carregarRolo();
        if (falhou.length) {
            setPendentes(falhou); setRoloAviso(`Não consegui mandar as etiquetas para a P50: ${msg} Clique em "Imprimir agora" para tentar de novo.`);
            marcar('etiquetas', 'aviso', 'não saiu, tente de novo');
            return;
        }
        setPendentes([]); setRoloAviso('');
        concluirEtiquetas(total);
    };
    /** Confere o rolo antes de imprimir (dono: "antes de mandar imprimir tem que ver se tem a quantidade"). Tem etiqueta → manda direto. */
    const imprimirConferindo = async (itens: { product: Product; copias: number }[]) => {
        const total = itens.reduce((t, x) => t + x.copias, 0);
        const r = await carregarRolo();
        let aviso = '';
        if (!r) aviso = 'Não consegui conferir o rolo da P50. Confira e clique em "Imprimir agora".';
        else if (!r.conhecido) aviso = `Rolo da P50 sem contagem: clique em "Troquei o rolo" ou informe quantas restam e clique em "Ajustar". Precisa de ${total}.`;
        else if ((r.restantes ?? 0) < total) aviso = `O rolo da P50 tem ${r.restantes} etiquetas e precisa de ${total}. Troque o rolo e clique em "Troquei o rolo": as etiquetas saem sozinhas.`;
        marcar('rolo', aviso ? 'aviso' : 'ok', r?.conhecido ? `restam ${r.restantes}, precisa de ${total}` : 'sem contagem');
        if (aviso) { setRoloAviso(aviso); setPendentes(itens); marcar('etiquetas', 'aviso', 'esperando o rolo'); return; }
        await mandarEtiquetas(itens);
    };
    const trocarRolo = async (b: { capacidade?: number; restantes?: number }) => {
        try {
            const r = await entradaConferencia.trocarRolo(b); setRolo(r); setRoloAviso(''); setAjuste('');
            // etiqueta-direta-v1: estava esperando o rolo e agora dá → sai sozinha
            const total = pendentes.reduce((t, x) => t + x.copias, 0);
            if (pendentes.length && r.conhecido && (r.restantes ?? 0) >= total) { marcar('rolo', 'ok', `restam ${r.restantes}, precisa de ${total}`); await mandarEtiquetas(pendentes); }
        } catch (err) { falha(err, 'entrada'); }
    };
    const catsOrdenadas = useMemo(() => cats.map(c => ({ id: c.id, caminho: caminhoDe(cats, c.id) })).sort((a, b) => a.caminho.localeCompare(b.caminho)), [cats]);
    const lote = lotes.find(l => l.id === loteId) || null;
    const p = busca?.produto;
    // entrada-bling-ativo-v1: produto ativo no Bling que ainda não está no MdV também é conferido aqui
    const ativoForaMdv = busca?.existe === 'bling' && !!p && p.situacao === 'A';
    // entrada-inativo-v1 (dono, 16/12: "todos os produtos novos devem está como inativo no bling"): inativo fora do MdV é conferido mesmo sem a marca de pré-cadastro
    const ehPre = busca?.existe === 'bling' && p && (p.situacao === 'I' || ativoForaMdv);

    const buscar = async (e?: React.FormEvent, cod?: string) => {
        e?.preventDefault();
        const c = (cod ?? codigo).trim(); if (!c || buscando) return;
        if (cod) setCodigo(cod);
        setBuscando(true); setErro(''); setFeito(''); setBusca(null); setPendenteImport(null); setPrevia(null); setPassos([]); setConcluida('');
        try {
            const r = await entradaConferencia.buscar(c);
            setBusca(r);
            const ehEan = /^\d{8,14}$/.test(c);
            const eanPara = (skuEan?: string | null, v?: string) => skuEan || (ehEan && (!r.produto?.variacaoEan || r.produto.variacaoEan === v) ? c : eanBipado);
            if (r.existe === 'nenhum' && ehEan) setEanBipado(c); else if (r.existe !== 'nenhum') setEanBipado('');
            setLoteId(r.lote?.id || (lotes[0]?.id ?? ''));
            setCategoryId(r.categoria?.sugerida?.id || '');
            if (r.existe === 'bling' && r.produto) {
                const base = { quantidade: '', precoVenda: reais(r.produto.precoVendaCents), pesoG: r.produto.pesoKg ? String(Math.round(r.produto.pesoKg * 1000)) : '', ean: '', semEan: false };
                const vars = r.produto.variacoes || [];
                setLinhas(r.produto.formato === 'V' && vars.length
                    // entrada-variacao-dados-v1: cada variação com o estoque, o EAN, o peso e o preço dela no Bling
                    ? vars.map(v => ({ ...base, blingId: v.blingId, sku: v.sku, nome: v.nome, precoSite: reais(v.precoSiteCents),
                        quantidade: v.estoqueBling ? String(v.estoqueBling) : '',
                        precoVenda: v.precoVendaCents ? reais(v.precoVendaCents) : base.precoVenda,
                        pesoG: v.pesoKg ? String(Math.round(v.pesoKg * 1000)) : base.pesoG,
                        ean: v.ean || ((r.produto!.variacaoEan ? r.produto!.variacaoEan === v.sku : vars.length === 1) ? eanPara(null, v.sku) : '') }))
                    : [{ ...base, blingId: r.produto.blingId!, sku: r.produto.sku, nome: r.produto.nome, precoSite: reais(r.produto.precoSiteCents), quantidade: r.produto.estoqueBling ? String(r.produto.estoqueBling) : '', ean: eanPara(r.produto.ean) }]);
            }
            if (r.existe === 'mdv' && r.produto) {
                const achado = lotes.map(l => ({ l, c: precoSiteNoLote(l, r.produto!.sku) })).find(x => x.c);
                if (achado) setLoteId(achado.l.id);
                setRep({ quantidade: '', precoSite: reais(achado?.c), jaEntrou: true });
            }
        } catch (err) { falha(err, 'entrada'); } finally { setBuscando(false); }
    };
    const mudar = (i: number, campo: keyof Linha, v: string | boolean) => setLinhas(ls => ls.map((l, k) => (k === i ? { ...l, [campo]: v } : l)));

    const importarEImprimir = async (sku: string, skus: string[], catId: string, quantidades: Record<string, number>, soNovas = false) => {
        setEtapa('Trazendo para o MdV…'); marcar('mdv', 'fazendo');
        const bp = await findBlingProductByExactSku(sku);
        if (!bp) { marcar('mdv', 'erro', 'o Bling ainda não devolveu o produto ativo'); throw new Error('O Bling ainda não devolveu o produto ativo. Tente "Importar de novo" em alguns segundos.'); }
        logar(`Bling: ${sku} id ${bp.id} formato ${bp.formato || '-'} situação ${bp.situacao || '-'}`);
        // entrada-variacoes-import-v1: o pai sozinho não traz as variações; manda a família do Bling junto (LEY-180 entrou sem LEY-180PRE/BRA)
        let familia = [bp];
        if (bp.formato === 'V' || skus.some(s => s !== sku)) {
            // entrada-bling-429-v1 (17/12/2026, LEY-1564 parou com erro 500 na busca da família): espera e tenta até 3x
            let achados: Awaited<ReturnType<typeof searchBlingProducts>> = [];
            for (let tentativa = 1; ; tentativa++) {
                try { achados = await searchBlingProducts(sku); break; } catch (err) {
                    logar(`Bling: busca das variações falhou (tentativa ${tentativa}): ${err instanceof Error ? err.message.slice(0, 200) : String(err)}`);
                    if (tentativa >= 3) throw new Error('O Bling não respondeu a busca das variações. Espere alguns segundos e clique em "Importar de novo".');
                    await new Promise(r => setTimeout(r, 2000 * tentativa));
                }
            }
            const filhos = achados.filter(x => Number(x.variacao?.produtoPai?.id) === Number(bp.id) || (skus.includes(String(x.codigo || '')) && String(x.codigo) !== sku));
            familia = [bp, ...filhos.filter(x => Number(x.id) !== Number(bp.id) && (!soNovas || skus.includes(String(x.codigo || ''))))]; // cores-novas-v1: só as que faltam no MdV
            logar(`Bling: variações achadas ${filhos.map(x => `${x.codigo}(${x.id},${x.situacao || '-'})`).join(', ') || 'nenhuma'}`);
            const faltam = skus.filter(s => s !== sku && !filhos.some(x => String(x.codigo) === s));
            if (faltam.length) logar(`Bling: não voltaram na busca ${faltam.join(', ')}`);
        }
        const res = await importBlingProducts([bp], DEFAULT_ENABLED_FIELDS, catId, () => {}, undefined, false, familia, { keepExisting: soNovas });
        logar(`Importação: criados ${res.created} · atualizados ${res.updated} · erros ${res.errors?.length || 0}`);
        if (res.errors?.length) { marcar('mdv', 'erro'); throw new Error(`Importação: ${res.errors.map((x) => `${x.sku || x.name}: ${x.reason}`).join('; ')}`); }
        marcar('mdv', 'ok');
        setEtapa('Gravando o custo…'); marcar('custo', 'fazendo');
        const prontos: { product: Product; copias: number }[] = [];
        for (const s of skus) {
            const prod = await productService.getBySku(s);
            logar(`MdV: ${s} ${prod ? `achado (${prod.id})` : 'não encontrado'}`);
            if (!prod) { marcar('custo', 'erro'); throw new Error(`${s} não apareceu no MdV depois da importação.`); }
            await entradaConferencia.gravarCusto(s, prod.id);
            prontos.push({ product: prod, copias: Math.max(0, Math.floor(quantidades[s] || 0)) }); // entrada-qtd-zero-v1: 0 = sem etiqueta
        }
        marcar('custo', 'ok');
        setPendenteImport(null);
        // fotos e vídeo do Canva: nunca travam a Entrada (erro só informa)
        setEtapa('Buscando fotos e vídeo no Canva…'); marcar('fotos', 'fazendo'); marcar('video', 'fazendo');
        let nFotos = 0; let video: string = 'nao-encontrado'; let falhaMidia = '';
        for (const x of prontos) {
            try {
                const m = await entradaConferencia.midia(x.product.id);
                nFotos += m.fotos;
                if (m.video === 'ok') video = 'ok'; else if (m.video === 'erro' && video !== 'ok') { video = 'erro'; falhaMidia = m.videoErro || ''; }
            } catch (err) { falhaMidia = erroTexto(err); }
        }
        marcar('fotos', nFotos ? 'ok' : 'aviso', nFotos ? `${nFotos} foto(s) no MdV` : falhaMidia ? `não deu: ${falhaMidia}` : 'nenhum design com esse SKU no Canva: ficou a foto do Bling');
        marcar('video', video === 'ok' ? 'ok' : 'aviso', video === 'ok' ? 'enviado' : video === 'erro' ? `não deu: ${falhaMidia}` : 'vídeo não encontrado');
        setEtapa('');
        setFeito(`${sku} conferido.`);
        const comEtiqueta = prontos.filter(x => x.copias > 0); // entrada-qtd-zero-v1
        if (comEtiqueta.length) await imprimirConferindo(comEtiqueta); else logar('Quantidade 0: cadastrado sem etiqueta.');
        setBusca(null); setCodigo('');
    };

    const concluir = async () => {
        if (!p?.blingId || etapa) return;
        if (!categoryId) return setErro('Escolha (ou crie) a categoria.');
        // entrada-qtd-zero-v1 (dono 18/12, LB-TWS33PRE: "tem que aceitar 0, assim já fica cadastrado para quando chegar ele já puxa"): 0 vale (sem etiqueta)
        for (const l of linhas) if (String(l.quantidade).trim() === '' || !(Number(l.quantidade) >= 0)) return setErro(`Informe a quantidade de ${l.sku} (0 se não chegou).`);
        for (const l of linhas) if (!(reaisParaCents(l.precoSite) > 0)) return setErro(`Informe o preço de compra de ${l.sku} (quanto custou no site do fornecedor): é dele que sai o custo.`); // entrada-precos-v1
        setErro(''); setEtapa('Ativando no Bling…'); setConcluida(''); setPassos(PASSOS_NOVO.map(x => ({ ...x }))); marcar('bling', 'fazendo');
        setLog([]); logar(`Concluir ${p.sku} (formato ${p.formato || '-'}, Bling ${p.blingId}) · lote ${loteId || 'nenhum'} · categoria ${categoryId}`);
        linhas.forEach(l => logar(`linha ${l.sku}: qtd ${l.quantidade} · compra ${l.precoSite} · venda ${l.precoVenda} · peso ${l.pesoG}g · EAN ${l.semEan ? 'sem' : l.ean || '-'}`));
        const quantidades = Object.fromEntries(linhas.map(l => [l.sku, Number(l.quantidade)]));
        const corpo = (l: Linha) => ({ blingId: l.blingId, precoSiteCents: reaisParaCents(l.precoSite), precoVendaCents: reaisParaCents(l.precoVenda),
            pesoKg: Number(l.pesoG) / 1000, ean: l.semEan ? undefined : l.ean.trim(), semEan: l.semEan });
        try {
            const variacao = p.formato === 'V';
            await entradaConferencia.concluir(variacao ? { blingId: p.blingId, loteId: loteId || null, variacoes: linhas.map(corpo) } : { ...corpo(linhas[0]), loteId: loteId || null });
            marcar('bling', 'ok');
            const skus = linhas.map(l => l.sku);
            const soNovas = !!p.familiaNoMdv;
            setPendenteImport({ sku: p.sku, skus, categoryId, quantidades, soNovas });
            await importarEImprimir(p.sku, skus, categoryId, quantidades, soNovas);
        } catch (err) { falha(err, 'concluir'); setPassos(ps => ps.map(x => (x.estado === 'fazendo' ? { ...x, estado: 'erro' as EstadoPasso } : x))); } finally { setEtapa(''); }
    };
    const tentarImportar = async () => {
        if (!pendenteImport || etapa) return;
        setErro('');
        logar(`Importar de novo ${pendenteImport.sku} (${pendenteImport.skus.join(', ')})`);
        try { await importarEImprimir(pendenteImport.sku, pendenteImport.skus, pendenteImport.categoryId, pendenteImport.quantidades, pendenteImport.soNovas); }
        catch (err) { falha(err, 'importar de novo'); } finally { setEtapa(''); }
    };

    const criarCategoria = async () => {
        const nova = busca?.categoria?.nova; if (!nova || etapa) return;
        setEtapa('Criando a categoria…'); setErro('');
        try {
            const pai = nova.parentId ? cats.find(c => c.id === nova.parentId) : undefined;
            const igual = cats.find(c => c.name.trim().toLowerCase() === nova.nome.trim().toLowerCase() && (c.parent_id || null) === (nova.parentId || null));
            const criada = igual || await categoryService.create({ name: nova.nome, parent_id: nova.parentId, config: pai?.config || {}, warranty_days: pai?.warranty_days || 90,
                margin_wholesale: pai?.margin_wholesale ?? undefined, margin_reseller: pai?.margin_reseller ?? undefined } as any);
            await entradaConferencia.criarCategoriaBling(nova.nome, pai?.name || busca?.categoria?.bling?.pai || null).catch(() => null);
            await carregarCats(); setCategoryId(criada.id);
            setFeito(`Categoria ${nova.caminho} ${igual ? 'já existia: usando' : 'criada no MdV e no Bling'}.`);
        } catch (err) { falha(err, 'entrada'); } finally { setEtapa(''); }
    };

    const reposicaoBody = () => ({ productId: p!.id!, quantidade: Number(rep.quantidade), precoSiteCents: reaisParaCents(rep.precoSite), loteId: loteId || null, jaEntrou: rep.jaEntrou });
    const verPrevia = async () => {
        if (!p?.id) return; setErro('');
        try { setPrevia(await entradaConferencia.reposicaoPrevia(reposicaoBody())); } catch (err) { setPrevia(null); falha(err, 'prévia'); }
    };
    const confirmarReposicao = async () => {
        if (!p?.id || etapa) return; setErro(''); setEtapa('Gravando o custo médio…'); setConcluida(''); setPassos(PASSOS_REPOSICAO.map(x => ({ ...x }))); marcar('custo', 'fazendo');
        try {
            const r = await entradaConferencia.reposicao(reposicaoBody());
            const prod = await productService.getById(p.id);
            marcar('custo', 'ok', `custo médio ${centsParaReais(r.custoMedioCents)}`);
            setFeito(`${p.sku}: custo médio ${centsParaReais(r.custoMedioCents)} gravado.`);
            if (prod) await imprimirConferindo([{ product: prod as Product, copias: Math.max(1, Number(rep.quantidade)) }]);
            setBusca(null); setCodigo(''); setPrevia(null);
        } catch (err) { falha(err, 'entrada'); } finally { setEtapa(''); }
    };

    const salvarLote = async () => {
        if (!novoLote) return;
        try {
            const r = await entradaConferencia.criarLote({ nome: novoLote.nome, freteCents: reaisParaCents(novoLote.frete), valorCents: reaisParaCents(novoLote.valor),
                nfs: novoLote.nfs.split(/[\s,;]+/).filter(Boolean) });
            setLotes(l => [r.lote, ...l]); setLoteId(r.lote.id); setNovoLote(null);
        } catch (err) { falha(err, 'entrada'); }
    };

    const campo = 'w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm';
    const loteSelect = (
        <div className="text-sm space-y-1">
            <label className="block">Lote de frete
                <select value={loteId} onChange={e => { const id = e.target.value; setLoteId(id); // entrada-precos-v2: trocou o lote = o preço de compra do pedido desse lote
                    const l = lotes.find(x => x.id === id); if (l) setLinhas(ls => ls.map(x => { const c = precoSiteNoLote(l, x.sku) || (busca?.produto?.sku ? precoSiteNoLote(l, busca.produto.sku) : null); return c ? { ...x, precoSite: reais(c) } : x; })); }} className={campo}>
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
    );

    return (
        <div className="bg-white border border-emerald-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-emerald-800 font-semibold"><PackageCheck size={18} /> Conferência da chegada</div>
            <form onSubmit={buscar} className="flex gap-2">
                <input ref={inputRef} value={codigo} onChange={e => setCodigo(e.target.value)} placeholder="Bipe o EAN da caixa ou digite o SKU (ex.: LEY-28)" className={campo} autoComplete="off" />
                <button type="submit" disabled={buscando || !codigo.trim()} className="px-3 py-1.5 rounded-md bg-emerald-600 text-white text-sm disabled:opacity-50 flex items-center gap-1">
                    {buscando ? <Loader2 size={16} className="animate-spin" /> : <ScanLine size={16} />} Buscar
                </button>
            </form>

            {corNova.length > 0 && !busca && (
                <div className="rounded-md border border-emerald-200 bg-emerald-50 p-2 text-sm space-y-2">
                    <p className="text-emerald-800">🎨 Cores novas que entraram sozinhas, sem etiqueta: {corNova.map(x => `${x.sku} (${x.qtd})`).join(', ')}</p>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={imprimindo} onClick={() => void imprimirCorNova()} className="px-3 py-1.5 rounded-md bg-emerald-600 text-white disabled:opacity-50">Imprimir {corNova.reduce((t, x) => t + x.qtd, 0)} etiqueta(s)</button>
                        <button type="button" onClick={() => void baixarCorNova(corNova.map(x => x.sku))} className="px-3 py-1.5 rounded-md border">Já etiquetei</button>
                    </div>
                </div>
            )}

            {fora.length > 0 && !busca && (
                <details className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm">
                    <summary className="cursor-pointer text-amber-800">⚠️ {fora.length} produto(s) ativo(s) no Bling fora do MdV (estoque mexido no Bling): clique para conferir</summary>
                    <ul className="mt-2 space-y-1">
                        {fora.map(x => <li key={x.blingId}><button type="button" onClick={() => void buscar(undefined, x.sku)} className="text-left text-blue-700 underline">{x.sku}</button> · {x.nome}{x.variacoes ? <span className="text-slate-500"> · com {x.variacoes} variações</span> : null}</li>)}
                    </ul>
                </details>
            )}

            {busca?.existe === 'nenhum' && (busca.ean
                ? <p className="text-sm text-slate-600">Esse EAN ainda não está em nenhum cadastro (MdV e Bling).<br />Produto novo de nota ainda não tem EAN: digite o SKU ou o código da nota e o EAN bipado já vai preenchido.</p>
                : <p className="text-sm text-slate-600">Não achei esse código no MdV nem no Bling.</p>)}

            {busca?.existe === 'mdv' && p && (
                <div className="rounded-md bg-slate-50 border border-slate-200 p-3 text-sm space-y-2">
                    <p><b>{p.sku}</b> · {p.nome} — reposição. Estoque no MdV: {p.estoqueMdv ?? '—'} · custo atual: {p.custoAtualCents ? centsParaReais(p.custoAtualCents) : 'sem custo'}</p>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                        <label>Quantidade que chegou<input inputMode="numeric" value={rep.quantidade} onChange={e => { setRep({ ...rep, quantidade: e.target.value.replace(/\D/g, '') }); setPrevia(null); }} className={campo} /></label>
                        <label title="Quanto custou no site do fornecedor (pedido)">Preço de compra<input inputMode="decimal" value={rep.precoSite} onChange={e => { setRep({ ...rep, precoSite: e.target.value }); setPrevia(null); }} placeholder="R$" className={campo} /></label>
                        <label className="flex items-center gap-2 mt-5"><input type="checkbox" checked={rep.jaEntrou} onChange={e => { setRep({ ...rep, jaEntrou: e.target.checked }); setPrevia(null); }} /> A entrada já foi feita no Bling</label>
                    </div>
                    {loteSelect}
                    {previa && <p className="rounded bg-white border p-2">Custo novo {centsParaReais(previa.custoNovoCents)} · estoque antes {previa.antes} a {previa.custoAtualCents ? centsParaReais(previa.custoAtualCents) : '—'} → <b>custo médio {centsParaReais(previa.custoMedioCents)}</b> ({previa.base})</p>}
                    <div className="flex gap-2 flex-wrap">
                        <button type="button" onClick={verPrevia} className="px-3 py-1.5 rounded-md border border-slate-300 bg-white">Ver custo médio</button>
                        <button type="button" onClick={confirmarReposicao} disabled={!previa || !!etapa} className="px-3 py-1.5 rounded-md bg-emerald-600 text-white disabled:opacity-50">{etapa || 'Confirmar reposição e imprimir'}</button>
                        <button type="button" onClick={async () => { const prod = await productService.getById(p.id!); if (prod) setEtiqueta({ product: prod as Product, copias: 1, auto: false }); }} className="px-3 py-1.5 rounded-md border border-slate-300 bg-white flex items-center gap-1"><Printer size={16} /> Só etiquetas</button>
                        <button type="button" onClick={() => void buscarCanva(p.id!)} disabled={buscandoCanva} className="px-3 py-1.5 rounded-md border border-slate-300 bg-white flex items-center gap-1 disabled:opacity-50">{buscandoCanva ? <Loader2 size={16} className="animate-spin" /> : '🎨'} {buscandoCanva ? 'Buscando no Canva…' : 'Buscar fotos e vídeo no Canva'}</button>
                    </div>
                </div>
            )}

            {busca?.existe === 'bling' && p && !ehPre && (
                <p className="text-sm text-amber-800">{p.sku} está no Bling {p.situacao === 'A' ? 'ativo' : ''}, mas não é um pré-cadastro aguardando conferência. Importe pela página do Bling.</p>
            )}

            {ehPre && p && (
                <div className="space-y-3">
                    <div className="flex gap-3 items-start">
                        {p.foto && <img src={p.foto} alt="" className="w-16 h-16 object-cover rounded border" />}
                        <div className="text-sm">
                            <p className="font-medium">{p.nome}</p>
                            <p className="text-slate-600">{p.sku} · {p.marca || 'sem marca'} · NCM {p.ncm || '—'}{p.origem ? ` · ${p.origem}` : ''}{p.formato === 'V' ? ` · ${linhas.length} variações` : ''}</p>
                            {p.familiaNoMdv && <p className="text-emerald-700">Já está no MdV com {p.coresNoMdv} variação(ões): aqui aparecem só as {p.variacoes?.length} novas.</p>}
                            {ativoForaMdv && !p.familiaNoMdv && <p className="text-amber-700">Ativo no Bling{p.estoqueBling != null ? ` (estoque ${p.estoqueBling})` : ''}, mas ainda fora do MdV: confira e conclua para trazer.</p>}
                        </div>
                    </div>
                    {loteSelect}
                    {linhas.map((l, i) => {
                        const site = reaisParaCents(l.precoSite); const venda = reaisParaCents(l.precoVenda);
                        const custo = site > 0 ? custoPrevisto(site, lote?.taxaFrete || 0) : 0; const margem = custo > 0 && venda > 0 ? (venda - custo) / venda : null;
                        return (
                            <div key={l.sku} className="border rounded-md p-2 space-y-2">
                                {p.formato === 'V' && <p className="text-sm font-medium">{l.sku} · {l.nome}</p>}
                                <div className="grid grid-cols-2 md:grid-cols-6 gap-2 text-sm">
                                    <label>Quantidade<input inputMode="numeric" value={l.quantidade} onChange={e => mudar(i, 'quantidade', e.target.value.replace(/\D/g, ''))} className={campo} /></label>
                                    <label title="Quanto custou no site do fornecedor (pedido): vira o custo">Preço de compra<input inputMode="decimal" value={l.precoSite} onChange={e => mudar(i, 'precoSite', e.target.value)} placeholder="R$" className={campo} /></label>
                                    <label title="Preço de venda no MdV (vem do Bling)">Preço de venda<input inputMode="decimal" value={l.precoVenda} onChange={e => mudar(i, 'precoVenda', e.target.value)} placeholder="R$" className={campo} /></label>
                                    <label>Peso (g)<input inputMode="numeric" value={l.pesoG} onChange={e => mudar(i, 'pesoG', e.target.value.replace(/\D/g, ''))} className={campo} /></label>
                                    <label>EAN da caixa<input value={l.ean} disabled={l.semEan} onChange={e => mudar(i, 'ean', e.target.value.replace(/\D/g, ''))} className={campo} /></label>
                                    <label className="flex items-center gap-2 mt-5"><input type="checkbox" checked={l.semEan} onChange={e => mudar(i, 'semEan', e.target.checked)} /> Sem EAN</label>
                                </div>
                                <p className="text-xs text-slate-600">{custo > 0 ? <>Custo <b>{centsParaReais(custo)}</b> (site + 10% + frete {((lote?.taxaFrete || 0) * 100).toFixed(2)}%){margem !== null && <> · margem <b className={margem < 0.2 ? 'text-red-600' : 'text-emerald-700'}>{(margem * 100).toFixed(1)}%</b></>}</> : 'Informe o preço de compra para ver o custo.'}</p>
                            </div>
                        );
                    })}
                    <div className="text-sm space-y-1">
                        <label className="block">Categoria no MdV
                            <select value={categoryId} onChange={e => setCategoryId(e.target.value)} className={campo}>
                                <option value="">Escolha…</option>
                                {catsOrdenadas.map(c => <option key={c.id} value={c.id}>{c.caminho}</option>)}
                            </select>
                        </label>
                        {busca?.categoria?.sugerida && <p className="text-emerald-700">Sugerida: {busca.categoria.sugerida.caminho} ({busca.categoria.sugerida.motivo})</p>}
                        {busca?.categoria?.diferente && busca.categoria.bling && <p className="text-amber-700">⚠️ No Bling está em "{busca.categoria.bling.pai ? `${busca.categoria.bling.pai} › ` : ''}{busca.categoria.bling.nome}" ({busca.categoria.bling.caminho} no MdV). A sugestão segue os produtos parecidos; escolha a que fica.</p>}
                        {busca?.categoria?.nova && (
                            <div className="rounded border border-amber-300 bg-amber-50 p-2">
                                <p>🆕 Sugestão de categoria nova: <b>{busca.categoria.nova.caminho}</b> — {busca.categoria.nova.motivo}</p>
                                <button type="button" onClick={criarCategoria} disabled={!!etapa} className="mt-1 px-3 py-1.5 rounded-md bg-amber-600 text-white disabled:opacity-50">Criar e usar</button>
                            </div>
                        )}
                        {!busca?.categoria?.sugerida && !busca?.categoria?.nova && <p className="text-amber-700">Sem sugestão: escolha a categoria.</p>}
                    </div>
                    <button type="button" onClick={concluir} disabled={!!etapa} className="px-4 py-2 rounded-md bg-emerald-600 text-white font-medium disabled:opacity-50 flex items-center gap-2">
                        {etapa ? <><Loader2 size={16} className="animate-spin" /> {etapa}</> : 'Concluir conferência'}
                    </button>
                </div>
            )}
            {pendenteImport && !etapa && (
                <button type="button" onClick={tentarImportar} className="px-3 py-1.5 rounded-md border border-amber-400 bg-amber-50 text-amber-900 text-sm">Importar de novo ({pendenteImport.sku})</button>
            )}
            {passos.length > 0 && (
                <ol className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm space-y-1" aria-label="Passos da entrada">
                    {passos.map(x => (
                        <li key={x.id} className={x.estado === 'erro' ? 'text-red-700' : x.estado === 'aviso' ? 'text-amber-800' : x.estado === 'espera' ? 'text-slate-400' : ''}>
                            {ICONE[x.estado]} {x.texto}{x.det ? <span className="text-slate-500"> · {x.det}</span> : null}
                        </li>
                    ))}
                    {concluida && <li className="pt-1 font-semibold text-emerald-700">{concluida}</li>}
                </ol>
            )}
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span>🏷️ Rolo da P50: {rolo?.conhecido ? <b className={(rolo.restantes ?? 0) <= 30 ? 'text-red-600' : ''}>restam {rolo.restantes}</b> : 'sem contagem'}</span>
                <button type="button" onClick={() => trocarRolo({ capacidade: rolo?.padrao || 320 })} className="px-2 py-0.5 rounded border border-slate-300">Troquei o rolo ({rolo?.padrao || 320})</button>
                <input value={ajuste} onChange={e => setAjuste(e.target.value.replace(/\D/g, ''))} placeholder="restam…" inputMode="numeric" className="w-20 rounded border border-slate-300 px-1 py-0.5" />
                <button type="button" disabled={!ajuste} onClick={() => trocarRolo({ restantes: Number(ajuste) })} className="px-2 py-0.5 rounded border border-slate-300 disabled:opacity-50">Ajustar</button>
            </div>
            {roloAviso && <p role="alert" className="text-sm text-amber-700">⚠️ {roloAviso}</p>}
            {pendentes.length > 0 && (
                <button type="button" disabled={imprimindo} onClick={() => void mandarEtiquetas(pendentes)} className="self-start px-3 py-1.5 rounded-md bg-blue-600 text-white text-sm flex items-center gap-1 disabled:opacity-50">
                    <Printer size={16} /> {imprimindo ? 'Enviando…' : `Imprimir agora (${pendentes.reduce((t, x) => t + x.copias, 0)})`}
                </button>
            )}
            {erro && <p role="alert" className="text-sm text-red-600">{erro}</p>}
            {log.length > 0 && (
                <details className="rounded-md border border-slate-200 bg-white text-xs" open={!!erro}>
                    <summary className="cursor-pointer px-2 py-1 text-slate-600 flex items-center gap-2">
                        Log da entrada ({log.length})
                        <button type="button" onClick={e => { e.preventDefault(); void copiarLog(); }} className="ml-auto px-2 py-0.5 rounded border border-slate-300 bg-slate-50">{logCopiado ? 'Copiado ✓' : 'Copiar log'}</button>
                    </summary>
                    <pre aria-label="Log da entrada" className="max-h-56 overflow-auto whitespace-pre-wrap px-2 py-1 text-[11px] text-slate-700">{log.join('\n')}</pre>
                </details>
            )}
            {feito && <p role="status" className="text-sm text-emerald-700">✅ {feito}</p>}
            <LabelPrintModal isOpen={!!etiqueta} product={etiqueta?.product || null} initialCopies={etiqueta?.copias} autoPrint={etiqueta?.auto}
                onClose={() => { setEtiqueta(null); void carregarRolo(); }}
                onPrinted={() => { window.setTimeout(() => { setEtiqueta(null); void carregarRolo(); }, 1500); }} />
        </div>
    );
};
