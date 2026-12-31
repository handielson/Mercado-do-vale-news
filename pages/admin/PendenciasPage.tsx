import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, ChevronDown, ExternalLink, Link2, Loader2, RefreshCw, RotateCcw, Search, Video, X } from 'lucide-react';
import { getAuthSessionToken } from '@/services/authSession';
import { VPS_DIRECT_BASE_URL } from '@/services/vpsProxyBase';
import { compressImage } from '@/utils/image-compression';

// pendencias-cadastro-v1 (30/12/2026, dono: "crie uma página com essas pendências como se fosse uma planilha... ao preencher lá já corrige"):
// uma linha por produto com tudo o que falta; preencheu, grava no MdV na hora e o agente leva ao Bling. Completo vai para "Corrigidos".
// /admin/pendencias = administrador; /pendencias = quem recebeu o link (código no endereço, guardado só neste navegador).
type Campo = 'custo' | 'preco' | 'peso' | 'medidas' | 'foto' | 'video' | 'ncm' | 'outro';
type Medidas = { a: number; l: number; c: number };
type Item = {
  id: string; sku: string; nome: string; categoria: string; estoque: number; vendas: number; foto: string | null; kit: boolean; bling: string | null; custoTravado: boolean;
  valores: { custo: number; preco: number; peso: number; medidas: Medidas; ncm: string; video: string };
  pend: Partial<Record<Campo, string>>; envio: Partial<Record<Campo, { estado: 'enviando' | 'erro'; erro?: string }>>;
};
type Correcao = { id: number; campo: Campo; antes: string | null; depois: string | null; por: string; estado: string; nota: string | null; quando: string };
type Corrigido = { id: string; sku: string; nome: string; campos: Correcao[] };
type Valor = string | { a: string; l: string; c: string };

const CHAVE = 'mdv-pendencias-codigo';
const NOMES: Record<Campo, string> = { custo: 'Custo', preco: 'Preço da loja', peso: 'Peso (g)', medidas: 'Medidas (cm)', foto: 'Foto', video: 'Vídeo', ncm: 'NCM', outro: 'Conferir' };
const COLUNAS: Campo[] = ['custo', 'preco', 'peso', 'medidas', 'foto', 'video', 'ncm', 'outro'];
const POR_PAGINA = 60;
const dinheiro = (c: number) => (c > 0 ? (c / 100).toFixed(2).replace('.', ',') : '');
const numero = (n: number) => (n > 0 ? String(n).replace('.', ',') : '');

class ErroApi extends Error { confirmar = false; status = 0; }
async function api<T>(caminho: string, codigo: string | null, corpo?: unknown): Promise<T> {
  const arquivo = corpo instanceof FormData;
  const token = codigo ? null : await getAuthSessionToken();
  const r = await fetch(`${VPS_DIRECT_BASE_URL}${caminho}`, {
    method: corpo === undefined ? 'GET' : 'POST', cache: 'no-store',
    headers: { ...(codigo ? { 'x-pendencias': codigo } : token ? { Authorization: `Bearer ${token}` } : {}), ...(corpo !== undefined && !arquivo ? { 'Content-Type': 'application/json' } : {}) },
    body: corpo === undefined ? undefined : arquivo ? (corpo as FormData) : JSON.stringify(corpo),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) { const e = new ErroApi(d?.error || 'Não consegui falar com o sistema. Tente de novo.'); e.confirmar = !!d?.confirmar; e.status = r.status; throw e; }
  return d as T;
}

/** Célula: amarela enquanto falta; o valor que já existe aparece e também pode ser corrigido. Grava ao sair do campo ou no Enter. */
function Celula({ item, campo, salvar }: { item: Item; campo: Campo; salvar: (id: string, campo: Campo, valor: Valor, op?: { certo?: boolean; confirmar?: boolean }) => Promise<void> }) {
  const motivo = item.pend[campo];
  const v = item.valores;
  const inicial = useMemo<Valor>(() => (campo === 'medidas' ? { a: numero(v.medidas.a), l: numero(v.medidas.l), c: numero(v.medidas.c) }
    : campo === 'custo' ? dinheiro(v.custo) : campo === 'preco' ? dinheiro(v.preco) : campo === 'peso' ? numero(v.peso) : campo === 'ncm' ? v.ncm : ''),
  [campo, v.custo, v.preco, v.peso, v.ncm, v.medidas.a, v.medidas.l, v.medidas.c]);
  const [valor, setValor] = useState<Valor>(inicial);
  const [estado, setEstado] = useState<'' | 'salvando' | 'salvo'>('');
  const [erro, setErro] = useState<{ texto: string; confirmar: boolean } | null>(null);
  const caixa = useRef<HTMLDivElement>(null);
  useEffect(() => { setValor(inicial); setErro(null); }, [inicial]);

  const mudou = JSON.stringify(valor) !== JSON.stringify(inicial);
  const cheio = typeof valor === 'string' ? valor.trim() !== '' : !!(valor.a.trim() && valor.l.trim() && valor.c.trim());
  const gravar = async (op: { certo?: boolean; confirmar?: boolean } = {}) => {
    if (estado === 'salvando' || (!op.certo && (!mudou || !cheio))) return;
    setEstado('salvando'); setErro(null);
    try { await salvar(item.id, campo, valor, op); setEstado('salvo'); window.setTimeout(() => setEstado(''), 2500); }
    catch (e) { setEstado(''); setErro({ texto: e instanceof Error ? e.message : 'Não gravou.', confirmar: e instanceof ErroApi && e.confirmar }); }
  };
  const tecla = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); void gravar(); } if (e.key === 'Escape') { setValor(inicial); setErro(null); } };
  const sair = (e: React.FocusEvent) => { if (!caixa.current?.contains(e.relatedTarget as Node)) void gravar(); };

  if (campo === 'outro') {
    if (!motivo) return <span className="text-slate-300">—</span>;
    return (
      <div className="space-y-1.5">
        <p className="text-xs text-amber-900">{motivo}</p>
        <button type="button" disabled={estado === 'salvando'} onClick={() => void gravar({ certo: true })} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">Já conferi</button>
        {erro && <p role="alert" className="text-xs text-red-700">{erro.texto}</p>}
      </div>
    );
  }
  const travado = campo === 'custo' && item.custoTravado && !motivo;
  if (travado) return <span className="text-sm text-slate-500" title={item.kit ? 'O custo do kit vem das peças' : 'O custo vem da compra de cada aparelho'}>{dinheiro(v.custo) ? `R$ ${dinheiro(v.custo)}` : '—'}</span>;
  if ((campo === 'ncm' || campo === 'preco') && !motivo) return <span className="text-sm text-slate-500">{campo === 'preco' ? (v.preco ? `R$ ${dinheiro(v.preco)}` : '—') : v.ncm || '—'}</span>;
  const cor = motivo ? 'border-amber-400 bg-amber-50 focus:border-amber-600' : 'border-slate-200 bg-white focus:border-blue-500';
  const base = `rounded-md border px-2 py-1.5 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-blue-200 ${cor}`;
  const rotulo = `${NOMES[campo]} de ${item.nome}`;
  return (
    <div ref={caixa} onBlur={sair} className="space-y-1">
      <div className="flex items-center gap-1">
        {typeof valor === 'string'
          ? <input aria-label={rotulo} inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} onKeyDown={tecla} placeholder={campo === 'ncm' ? '00000000' : campo === 'peso' ? 'gramas' : '0,00'} className={`${base} ${campo === 'ncm' ? 'w-28' : 'w-20'}`} />
          : (['a', 'l', 'c'] as const).map((k, i) => (
            <React.Fragment key={k}>
              {i > 0 && <span className="text-xs text-slate-400">×</span>}
              <input aria-label={`${['Altura', 'Largura', 'Comprimento'][i]} de ${item.nome}`} title={['Altura', 'Largura', 'Comprimento'][i]} placeholder={['Alt.', 'Larg.', 'Comp.'][i]} inputMode="decimal" value={valor[k]}
                onChange={(e) => setValor({ ...valor, [k]: e.target.value })} onKeyDown={tecla} className={`${base} w-14 px-1.5 text-center`} />
            </React.Fragment>
          ))}
        <span className="w-4 shrink-0" aria-live="polite">{estado === 'salvando' ? <Loader2 size={14} className="animate-spin text-slate-400" /> : estado === 'salvo' ? <Check size={14} className="text-emerald-600" aria-label="Gravado" /> : null}</span>
      </div>
      {erro ? (
        <div role="alert" className="max-w-[13rem] text-xs text-red-700">{erro.texto}
          {erro.confirmar && <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => void gravar({ confirmar: true })} className="ml-1 font-semibold underline">Gravar assim mesmo</button>}
        </div>
      ) : motivo && (
        <p className="max-w-[13rem] text-xs text-amber-800">{motivo}
          {cheio && !mudou && !/^sem |reaberto/.test(motivo) && <button type="button" onClick={() => void gravar({ certo: true })} className="ml-1 font-semibold text-slate-700 underline">Está certo</button>}
        </p>
      )}
    </div>
  );
}

function Arquivo({ item, campo, enviar }: { item: Item; campo: 'foto' | 'video'; enviar: (id: string, campo: 'foto' | 'video', f: File) => Promise<void> }) {
  const [erro, setErro] = useState(''); const [indo, setIndo] = useState(false);
  const motivo = item.pend[campo]; const envio = item.envio[campo];
  const mandar = async (f?: File) => { if (!f) return; setErro(''); setIndo(true); try { await enviar(item.id, campo, f); } catch (e) { setErro(e instanceof Error ? e.message : 'Não enviou.'); } finally { setIndo(false); } };
  if (indo || envio?.estado === 'enviando') return <span className="inline-flex items-center gap-1.5 text-xs text-slate-600"><Loader2 size={14} className="animate-spin" />Enviando</span>;
  if (!motivo) return <span className="inline-flex items-center gap-1 text-xs text-emerald-700"><Check size={14} />Tem</span>;
  return (
    <div className="space-y-1">
      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-amber-400 bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-900 focus-within:ring-2 focus-within:ring-blue-300 hover:bg-amber-100">
        {campo === 'foto' ? <Camera size={14} /> : <Video size={14} />}{campo === 'foto' ? 'Enviar foto' : 'Enviar vídeo'}
        <input type="file" className="sr-only" accept={campo === 'foto' ? 'image/*' : 'video/mp4'} onChange={(e) => { void mandar(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      <p className="text-xs text-amber-800">{motivo}</p>
      {(erro || envio?.erro) && <p role="alert" className="max-w-[10rem] text-xs text-red-700">{erro || envio?.erro}</p>}
    </div>
  );
}

const mostrar = (campo: Campo, v: string | null) => {
  if (!v) return 'vazio';
  if (campo === 'custo' || campo === 'preco') return `R$ ${dinheiro(Number(v))}`;
  if (campo === 'peso') return `${Math.round(Number(v) * 1000)} g`;
  if (campo === 'medidas') return `${v.replace(/\./g, ',').replace(/x/g, ' × ')} cm`;
  if (campo === 'foto' || campo === 'video') return 'arquivo';
  return v;
};

function Corrigidos({ codigo, aoReabrir }: { codigo: string | null; aoReabrir: () => void }) {
  const [itens, setItens] = useState<Corrigido[] | null>(null); const [busca, setBusca] = useState(''); const [erro, setErro] = useState('');
  const carregar = useCallback(async () => { try { setItens((await api<{ itens: Corrigido[] }>(`/pendencias/corrigidos?busca=${encodeURIComponent(busca)}`, codigo)).itens); setErro(''); } catch (e) { setErro(e instanceof Error ? e.message : ''); } }, [busca, codigo]);
  useEffect(() => { const t = window.setTimeout(() => void carregar(), 300); const r = window.setInterval(() => void carregar(), 20000); return () => { window.clearTimeout(t); window.clearInterval(r); }; }, [carregar]);
  const acao = async (rota: string, id: number) => { try { await api(rota, codigo, { id }); await carregar(); if (rota.endsWith('reabrir')) aoReabrir(); } catch (e) { setErro(e instanceof Error ? e.message : ''); } };
  return (
    <section className="space-y-3">
      <Busca valor={busca} mudar={setBusca} />
      {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
      {!itens ? <Carregando /> : !itens.length ? <p className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">{busca ? 'Nenhuma correção com esse nome ou SKU.' : 'O que for preenchido na planilha aparece aqui.'}</p> : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {itens.map((p) => (
            <li key={p.id} className="grid gap-2 p-3 md:grid-cols-[18rem_1fr]">
              <div><p className="text-sm font-semibold text-slate-900">{p.nome}</p><p className="text-xs text-slate-500">{p.sku}</p></div>
              <ul className="space-y-1.5">
                {p.campos.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm">
                    <span className="w-24 shrink-0 font-medium text-slate-700">{NOMES[c.campo]}</span>
                    <span className="text-slate-900">{c.antes === c.depois ? `${mostrar(c.campo, c.depois)} (estava certo)` : c.campo === 'outro' ? 'conferido' : `${mostrar(c.campo, c.antes)} → ${mostrar(c.campo, c.depois)}`}</span>
                    <span className={`text-xs ${c.estado === 'erro' ? 'font-semibold text-red-700' : c.estado === 'pendente' ? 'text-amber-800' : 'text-emerald-700'}`}>{c.estado === 'erro' ? `Bling ou anúncio não aceitou: ${c.nota}` : c.estado === 'pendente' ? (c.nota ? `tentando de novo: ${c.nota}` : 'indo para o Bling') : c.nota || 'gravado'}</span>
                    <span className="text-xs text-slate-500">{c.quando} · {c.por}</span>
                    {c.estado === 'erro' && <button type="button" onClick={() => void acao('/pendencias/tentar', c.id)} className="text-xs font-semibold text-blue-700 underline">Tentar de novo</button>}
                    <button type="button" onClick={() => void acao('/pendencias/reabrir', c.id)} className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 underline"><RotateCcw size={12} />Reabrir</button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Busca({ valor, mudar }: { valor: string; mudar: (v: string) => void }) {
  return (
    <label className="relative block w-full max-w-sm"><Search size={16} className="absolute left-2.5 top-2.5 text-slate-400" />
      <input aria-label="Buscar produto" value={valor} onChange={(e) => mudar(e.target.value)} placeholder="Nome ou SKU" className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-200" />
    </label>
  );
}
const Carregando = () => <p className="flex items-center gap-2 p-6 text-sm text-slate-600"><Loader2 size={16} className="animate-spin" />Carregando</p>;

/** Link de quem vai preencher (só o dono): abre só esta página, sem o resto do sistema. */
function Links() {
  const [aberto, setAberto] = useState(false); const [nome, setNome] = useState(''); const [novo, setNovo] = useState(''); const [copiado, setCopiado] = useState(false); const [erro, setErro] = useState('');
  const [links, setLinks] = useState<{ id: number; nome: string; criado: string; usado: string | null }[]>([]);
  const carregar = async () => { try { setLinks((await api<{ links: typeof links }>('/admin/pendencias/links', null)).links); } catch (e) { setErro(e instanceof Error ? e.message : ''); } };
  const criar = async (e: React.FormEvent) => { e.preventDefault(); setErro(''); setCopiado(false); try { const r = await api<{ codigo: string }>('/admin/pendencias/links', null, { nome }); setNovo(`${window.location.origin}/pendencias#${r.codigo}`); setNome(''); await carregar(); } catch (x) { setErro(x instanceof Error ? x.message : ''); } };
  const cancelar = async (id: number) => { try { setLinks((await api<{ links: typeof links }>('/admin/pendencias/links/cancelar', null, { id })).links); setNovo(''); } catch (x) { setErro(x instanceof Error ? x.message : ''); } };
  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <button type="button" aria-expanded={aberto} onClick={() => { setAberto(!aberto); if (!aberto) void carregar(); }} className="flex w-full items-center gap-2 px-3 py-2.5 text-sm font-semibold text-slate-800"><Link2 size={16} />Link para quem vai preencher<ChevronDown size={16} className={`ml-auto transition-transform ${aberto ? 'rotate-180' : ''}`} /></button>
      {aberto && (
        <div className="space-y-3 border-t border-slate-200 p-3">
          <p className="text-sm text-slate-600">Quem abrir o link vê só esta página, com custo e preço dos produtos. Não entra no resto do sistema.</p>
          <form onSubmit={(e) => void criar(e)} className="flex flex-wrap gap-2">
            <input aria-label="Nome de quem vai preencher" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome da pessoa" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900" />
            <button type="submit" disabled={nome.trim().length < 2} className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Criar link</button>
          </form>
          {novo && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-900"><code className="min-w-0 flex-1 break-all text-xs">{novo}</code><button type="button" onClick={() => { void navigator.clipboard.writeText(novo).then(() => setCopiado(true)); }} className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-xs font-semibold">{copiado ? 'Copiado' : 'Copiar'}</button><p className="w-full text-xs">Copie agora: ele não aparece de novo.</p></div>}
          {erro && <p role="alert" className="text-sm text-red-700">{erro}</p>}
          {links.map((l) => <div key={l.id} className="flex items-center gap-3 text-sm text-slate-700"><span className="font-medium">{l.nome}</span><span className="text-xs text-slate-500">{l.usado ? `usado em ${l.usado}` : `criado em ${l.criado}`}</span><button type="button" onClick={() => void cancelar(l.id)} className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-red-700"><X size={12} />Cancelar</button></div>)}
        </div>
      )}
    </div>
  );
}

function Planilha({ codigo }: { codigo: string | null }) {
  const [itens, setItens] = useState<Item[] | null>(null); const [corrigidos, setCorrigidos] = useState(0); const [erros, setErros] = useState(0);
  const [quem, setQuem] = useState<string | null>(null); const [falha, setFalha] = useState(''); const [aba, setAba] = useState<'falta' | 'corrigidos'>('falta');
  const [busca, setBusca] = useState(''); const [filtro, setFiltro] = useState<Campo | ''>(''); const [soEstoque, setSoEstoque] = useState(true); const [categoria, setCategoria] = useState('');
  const [ver, setVer] = useState(POR_PAGINA); const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [lote, setLote] = useState<{ campo: 'peso' | 'medidas' | 'custo'; valor: Valor }>({ campo: 'peso', valor: '' }); const [loteMsg, setLoteMsg] = useState(''); const [aplicando, setAplicando] = useState(false);

  const carregar = useCallback(async () => {
    try { const r = await api<{ itens: Item[]; corrigidos: number; erros: number; quem: string | null }>('/pendencias/lista', codigo); setItens(r.itens); setCorrigidos(r.corrigidos); setErros(r.erros); setQuem(r.quem); setFalha(''); }
    catch (e) { setFalha(e instanceof Error ? e.message : 'Não abriu.'); }
  }, [codigo]);
  useEffect(() => { void carregar(); }, [carregar]);

  // completo: fica verde um instante na linha e vai para os corrigidos
  const receber = useCallback((novo: Item) => {
    setItens((l) => (l || []).map((x) => (x.id === novo.id ? novo : x)));
    if (!Object.keys(novo.pend).length && !Object.keys(novo.envio).length) {
      window.setTimeout(() => { setItens((l) => (l || []).filter((x) => x.id !== novo.id)); setMarcados((m) => { const s = new Set(m); s.delete(novo.id); return s; }); setCorrigidos((n) => n + 1); }, 2500);
    }
  }, []);
  const salvar = useCallback(async (id: string, campo: Campo, valor: Valor, op: { certo?: boolean; confirmar?: boolean } = {}) => {
    receber((await api<{ item: Item }>('/pendencias/salvar', codigo, { productId: id, campo, valor, ...op })).item);
  }, [codigo, receber]);
  const enviar = useCallback(async (id: string, campo: 'foto' | 'video', f: File) => {
    const form = new FormData(); form.append('file', campo === 'foto' ? await compressImage(f) : f, campo === 'foto' ? 'foto.jpg' : 'video.mp4');
    receber((await api<{ item: Item }>(`/pendencias/arquivo?productId=${encodeURIComponent(id)}&campo=${campo}`, codigo, form)).item);
  }, [codigo, receber]);
  // vídeo em envio: pergunta como está
  const enviando = (itens || []).filter((x) => Object.values(x.envio).some((e) => e?.estado === 'enviando')).map((x) => x.id).join(',');
  useEffect(() => {
    if (!enviando) return undefined;
    const t = window.setInterval(() => { for (const id of enviando.split(',')) void api<{ item: Item }>(`/pendencias/item?productId=${encodeURIComponent(id)}`, codigo).then((r) => receber(r.item)).catch(() => { /* tenta de novo */ }); }, 5000);
    return () => window.clearInterval(t);
  }, [enviando, codigo, receber]);

  const base = useMemo(() => { const t = busca.trim().toLowerCase(); return (itens || []).filter((x) => (!soEstoque || x.estoque > 0 || !!x.pend.outro) && (!categoria || x.categoria === categoria) && (!t || `${x.nome} ${x.sku}`.toLowerCase().includes(t))); }, [itens, busca, soEstoque, categoria]);
  const contagem = useMemo(() => { const c = {} as Record<Campo, number>; for (const x of base) for (const k of Object.keys(x.pend) as Campo[]) c[k] = (c[k] || 0) + 1; return c; }, [base]);
  const lista = useMemo(() => (filtro ? base.filter((x) => x.pend[filtro]) : base), [base, filtro]);
  const categorias = useMemo(() => [...new Set((itens || []).map((x) => x.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [itens]);
  useEffect(() => { setVer(POR_PAGINA); }, [busca, filtro, soEstoque, categoria]);
  const visiveis = lista.slice(0, ver);
  const colunas = COLUNAS.filter((c) => contagem[c] || c === 'peso' || c === 'medidas');
  const todosMarcados = visiveis.length > 0 && visiveis.every((x) => marcados.has(x.id));

  const aplicarLote = async () => {
    const alvo = (itens || []).filter((x) => marcados.has(x.id)); setAplicando(true); let ok = 0; const ruins: string[] = [];
    for (const x of alvo) { setLoteMsg(`Gravando ${ok + ruins.length + 1} de ${alvo.length}`); try { await salvar(x.id, lote.campo, lote.valor); ok++; } catch (e) { ruins.push(`${x.sku}: ${e instanceof Error ? e.message : 'não gravou'}`); } }
    setAplicando(false); setLoteMsg(`${ok} gravado(s)${ruins.length ? `. ${ruins.length} não: ${ruins.slice(0, 3).join(' · ')}` : ''}`); if (!ruins.length) setMarcados(new Set());
  };

  if (falha && !itens) return <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">{falha} <button type="button" onClick={() => void carregar()} className="ml-2 font-semibold underline">Tentar de novo</button></div>;
  const botaoAba = (id: 'falta' | 'corrigidos', nome: string, n: number) => <button type="button" role="tab" aria-selected={aba === id} onClick={() => setAba(id)} className={`border-b-2 px-3 py-2 text-sm font-semibold ${aba === id ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{nome} <span className="tabular-nums font-normal">{n}</span></button>;
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex items-end gap-1 border-b border-slate-200">
        {botaoAba('falta', 'Falta corrigir', base.length)}{botaoAba('corrigidos', 'Corrigidos', corrigidos)}
        <button type="button" onClick={() => void carregar()} aria-label="Atualizar" className="mb-1.5 ml-auto rounded-md p-1.5 text-slate-500 hover:bg-slate-100"><RefreshCw size={16} /></button>
      </div>
      {erros > 0 && aba === 'falta' && <p className="flex items-center gap-2 text-sm text-red-700"><AlertTriangle size={16} />{erros} correção(ões) não entraram no Bling ou no anúncio. Veja em Corrigidos.</p>}
      {aba === 'corrigidos' ? <Corrigidos codigo={codigo} aoReabrir={() => void carregar()} /> : !itens ? <Carregando /> : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Busca valor={busca} mudar={setBusca} />
            <select aria-label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900"><option value="">Todas as categorias</option>{categorias.map((c) => <option key={c}>{c}</option>)}</select>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={soEstoque} onChange={(e) => setSoEstoque(e.target.checked)} className="h-4 w-4" />Só com estoque</label>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="O que falta">
            {(['', ...COLUNAS] as (Campo | '')[]).filter((c) => !c || contagem[c]).map((c) => <button key={c || 'tudo'} type="button" aria-pressed={filtro === c} onClick={() => setFiltro(c)} className={`rounded-full border px-3 py-1 text-sm ${filtro === c ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>{c ? NOMES[c].replace(/ \(.*/, '') : 'Tudo'} <span className="tabular-nums">{c ? contagem[c] : base.length}</span></button>)}
          </div>
          {marcados.size > 0 && (
            <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 p-2 text-sm text-slate-900">
              <strong>{marcados.size} marcado(s)</strong><span>recebem o mesmo</span>
              <select aria-label="Campo" value={lote.campo} onChange={(e) => { const campo = e.target.value as 'peso' | 'medidas' | 'custo'; setLote({ campo, valor: campo === 'medidas' ? { a: '', l: '', c: '' } : '' }); }} className="rounded-md border border-slate-300 bg-white px-2 py-1.5"><option value="peso">peso (g)</option><option value="medidas">medidas (cm)</option><option value="custo">custo</option></select>
              {typeof lote.valor === 'string' ? <input aria-label="Valor" inputMode="decimal" value={lote.valor} onChange={(e) => setLote({ ...lote, valor: e.target.value })} className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1.5" />
                : (['a', 'l', 'c'] as const).map((k, i) => <input key={k} aria-label={['Altura', 'Largura', 'Comprimento'][i]} placeholder={['Alt.', 'Larg.', 'Comp.'][i]} inputMode="decimal" value={(lote.valor as { a: string; l: string; c: string })[k]} onChange={(e) => setLote({ ...lote, valor: { ...(lote.valor as { a: string; l: string; c: string }), [k]: e.target.value } })} className="w-16 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-center" />)}
              <button type="button" disabled={aplicando || !(typeof lote.valor === 'string' ? lote.valor.trim() : lote.valor.a && lote.valor.l && lote.valor.c)} onClick={() => void aplicarLote()} className="rounded-md bg-blue-700 px-3 py-1.5 font-semibold text-white disabled:opacity-40">Aplicar</button>
              <button type="button" onClick={() => { setMarcados(new Set()); setLoteMsg(''); }} className="text-slate-600 underline">Desmarcar</button>
            </div>
          )}
          {loteMsg && <p aria-live="polite" className="text-sm text-slate-700">{loteMsg}</p>}
          {!lista.length ? <p className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-600">Nada pendente com este filtro.</p> : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full border-collapse text-left">
                <thead className="bg-slate-50 text-xs text-slate-600"><tr>
                  <th className="w-8 p-2"><input type="checkbox" aria-label="Marcar todos os que aparecem" checked={todosMarcados} onChange={() => setMarcados(todosMarcados ? new Set() : new Set(visiveis.map((x) => x.id)))} className="h-4 w-4" /></th>
                  <th className="min-w-[16rem] p-2 font-semibold">Produto</th>
                  {colunas.map((c) => <th key={c} className="whitespace-nowrap p-2 font-semibold">{c === 'medidas' ? 'Alt. × larg. × comp. (cm)' : NOMES[c]}</th>)}
                </tr></thead>
                <tbody>
                  {visiveis.map((x) => {
                    const pronto = !Object.keys(x.pend).length && !Object.keys(x.envio).length;
                    return (
                      <tr key={x.id} className={`border-t border-slate-200 align-top transition-colors ${pronto ? 'bg-emerald-50' : marcados.has(x.id) ? 'bg-blue-50' : ''}`}>
                        <td className="p-2"><input type="checkbox" aria-label={`Marcar ${x.nome}`} checked={marcados.has(x.id)} onChange={() => setMarcados((m) => { const s = new Set(m); if (s.has(x.id)) s.delete(x.id); else s.add(x.id); return s; })} className="h-4 w-4" /></td>
                        <td className="p-2"><div className="flex gap-2">
                          {x.foto ? <img src={x.foto} alt="" loading="lazy" className="h-11 w-11 shrink-0 rounded border border-slate-200 object-contain" /> : <div className="grid h-11 w-11 shrink-0 place-items-center rounded border border-dashed border-slate-300 text-slate-400"><Camera size={16} /></div>}
                          <div className="min-w-0"><p className="text-sm font-medium leading-snug text-slate-900">{x.nome}</p>
                            <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500"><span>{x.sku}</span><span>estoque {x.estoque}</span>{!codigo && x.bling && <a href={x.bling} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-blue-700 underline">Bling<ExternalLink size={11} /></a>}{pronto && <strong className="text-emerald-700">Completo</strong>}</p></div>
                        </div></td>
                        {colunas.map((c) => <td key={c} className="p-2">{c === 'foto' || c === 'video' ? <Arquivo item={x} campo={c} enviar={enviar} /> : <Celula item={x} campo={c} salvar={salvar} />}</td>)}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {lista.length > ver && <button type="button" onClick={() => setVer(ver + POR_PAGINA)} className="w-full rounded-lg border border-slate-300 bg-white py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Mostrar mais {Math.min(POR_PAGINA, lista.length - ver)} de {lista.length - ver}</button>}
        </>
      )}
      {quem && <p className="text-xs text-slate-500">Preenchendo como {quem}.</p>}
    </div>
  );
}

export default function PendenciasPage() {
  return (
    <div className="space-y-4 p-4 md:p-6">
      <header><h1 className="text-xl font-bold text-slate-900">Pendências</h1><p className="mt-1 max-w-2xl text-sm text-slate-600">Preencha o que está em amarelo. Grava ao sair do campo, já no MdV, e em seguida vai para o Bling.</p></header>
      <Links />
      <Planilha codigo={null} />
    </div>
  );
}

/** /pendencias#código: quem recebeu o link. O código sai do endereço e fica só neste navegador. */
export function PendenciasLinkPage() {
  const [codigo] = useState<string | null>(() => {
    const h = window.location.hash.slice(1); const bom = /^[\w-]{32}$/;
    try { if (bom.test(h)) { window.localStorage.setItem(CHAVE, h); window.history.replaceState(null, '', window.location.pathname); return h; } const g = window.localStorage.getItem(CHAVE); return g && bom.test(g) ? g : null; } catch { return bom.test(h) ? h : null; }
  });
  useEffect(() => { document.title = 'Pendências do Mercado do Vale'; const m = document.createElement('meta'); m.name = 'robots'; m.content = 'noindex'; document.head.appendChild(m); return () => m.remove(); }, []);
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6">
      <div className="mx-auto max-w-[96rem] space-y-4">
        <header><h1 className="text-xl font-bold text-slate-900">Pendências do Mercado do Vale</h1><p className="mt-1 max-w-2xl text-sm text-slate-600">Preencha o que está em amarelo. Grava sozinho ao sair do campo. Se faltar mais de uma coisa no produto, faça todas de uma vez.</p></header>
        {codigo ? <Planilha codigo={codigo} /> : <p className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-700">Abra pelo link que você recebeu do Handielson.</p>}
      </div>
    </main>
  );
}
