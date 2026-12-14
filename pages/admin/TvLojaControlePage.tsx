import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Eye, EyeOff, ExternalLink, Loader2, MonitorPlay, RotateCcw, Save, Tv } from 'lucide-react';
import { vpsClient } from '@/services/vpsClient';
import { real, PROG_PADRAO, type TvCatalogo, type TvProgramacao } from '../display/TvLojaPage';

// tv-loja-v1 (14/12/2026): controle da TV da loja. O operador escolhe um celular e a TV abre a tela dele;
// "Voltar ao catálogo" ou 2 min sem mexer: a TV volta a girar as marcas.
type Estado = { modo: 'catalogo' | 'modelo' | 'comparar'; modelo: string | null; modelos?: string[]; ate: number; agora: number };
// tv-loja-v2: TVs cadastradas no sistema; a Telma (servidor da loja) liga/desliga pelo horário e instala o app nas novas.
type TvCad = { id: string; nome: string; ip: string; pareada: boolean; status: { texto?: string; erro?: string } | null };
const erroTexto = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — '); try { return JSON.parse(d).error || d || t; } catch { return d || t; } };

function PreviaTv({ tela }: { tela: string }) {
  const caixa = React.useRef<HTMLDivElement>(null);
  const [escala, setEscala] = useState(0.4);
  useEffect(() => {
    const el = caixa.current; if (!el) return undefined;
    const f = () => setEscala(el.clientWidth / 1920);
    f(); const ro = new ResizeObserver(f); ro.observe(el); return () => ro.disconnect();
  }, []);
  return (
    <div ref={caixa} className="relative w-full overflow-hidden rounded-xl border-4 border-slate-800 bg-black" style={{ aspectRatio: '16 / 9' }}>
      <iframe title="Prévia da TV" src={`/tv?previa=1&tela=${encodeURIComponent(tela)}`} style={{ width: 1920, height: 1080, border: 0, transform: `scale(${escala})`, transformOrigin: '0 0', position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }} />
    </div>
  );
}

export default function TvLojaControlePage() {
  const [cat, setCat] = useState<TvCatalogo | null>(null);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [marca, setMarca] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [tvs, setTvs] = useState<TvCad[]>([]);
  const [alvo, setAlvo] = useState('');
  // tv-loja-v3: programação da TV (vale para todas)
  const [prog, setProg] = useState<TvProgramacao>(PROG_PADRAO);
  const [progSalva, setProgSalva] = useState<TvProgramacao>(PROG_PADRAO);
  useEffect(() => { void (async () => { try { const p = await vpsClient.get<TvProgramacao>('/admin/tv/programacao', { timeoutMs: 15000 }); setProg(p); setProgSalva(p); } catch { /* fica o padrão */ } })(); }, []);
  const mudou = JSON.stringify(prog) !== JSON.stringify(progSalva);
  const salvarProg = async (p = prog) => { setOcupado(true); setMsg(''); try { const r = await vpsClient.post<TvProgramacao>('/admin/tv/programacao', p, { timeoutMs: 15000 }); setProg(r); setProgSalva(r); setMsg('✅ Programação salva. As TVs pegam em até 2 min.'); } catch (e) { setMsg(erroTexto(e)); } setOcupado(false); };
  const alternarOculto = (id: string) => { const ocultos = prog.ocultos.includes(id) ? prog.ocultos.filter((x) => x !== id) : [...prog.ocultos, id]; const p = { ...prog, ocultos }; setProg(p); void salvarProg(p); };
  const alternarMarca = (marca: string) => { const todas = cat?.marcas.map((b) => b.marca) || []; const atuais = prog.marcas.length ? prog.marcas : todas; const marcas = atuais.includes(marca) ? atuais.filter((x) => x !== marca) : [...atuais, marca]; setProg({ ...prog, marcas: marcas.length === todas.length ? [] : marcas }); };
  const carregarTvs = useCallback(async () => { try { setTvs((await vpsClient.get<{ tvs: TvCad[] }>('/admin/tv/tvs', { timeoutMs: 15000 })).tvs); } catch { /* tenta de novo */ } }, []);
  useEffect(() => { void carregarTvs(); const t = setInterval(carregarTvs, 15000); return () => clearInterval(t); }, [carregarTvs]);

  const lerEstado = useCallback(async () => { try { setEstado(await vpsClient.get<Estado>(`/public/tv/estado?tela=${encodeURIComponent(alvo)}`, { timeoutMs: 8000 })); } catch { /* tenta de novo */ } }, [alvo]);
  useEffect(() => {
    void (async () => { try { const c = await vpsClient.get<TvCatalogo>('/public/tv/catalogo', { timeoutMs: 30000 }); setCat(c); setMarca(c.marcas[0]?.marca || ''); } catch (e) { setMsg(erroTexto(e)); } })();
  }, []);
  useEffect(() => { void lerEstado(); const t = setInterval(lerEstado, 3000); return () => clearInterval(t); }, [lerEstado]);

  // tv-loja-v8: comparar até 4 aparelhos (marca em qualquer marca e abre a tabela na TV)
  const [comparar, setComparar] = useState<string[]>([]);
  const alternarComparar = (id: string) => setComparar((l) => (l.includes(id) ? l.filter((x) => x !== id) : l.length >= 4 ? l : [...l, id]));
  // tv-loja-v8: cor da foto que passa na TV (salva na programação na hora)
  const trocarCor = (id: string, cor: string) => { const corFoto = { ...(prog.corFoto || {}) }; if (cor) corFoto[id] = cor; else delete corFoto[id]; const p = { ...prog, corFoto }; setProg(p); void salvarProg(p); };
  const alternarDestaque = (k: string) => { const d = prog.destaques || []; setProg({ ...prog, destaques: d.includes(k) ? d.filter((x) => x !== k) : d.length >= 3 ? d : [...d, k] }); };
  const mostrar = async (modelo: string | null, exibir: 'aparelho' | 'specs' | 'video' | 'comparar' = 'aparelho') => { // tv-loja-v7: ficha e vídeo
    setOcupado(true); setMsg('');
    try { setEstado(await vpsClient.post<Estado>('/admin/tv/mostrar', exibir === 'comparar' ? { exibir, modelos: comparar, tela: alvo } : { modelo, tela: alvo, exibir }, { timeoutMs: 20000 })); } catch (e) { setMsg(erroTexto(e)); }
    setOcupado(false);
  };
  const modelos = useMemo(() => cat?.marcas.find((b) => b.marca === marca)?.modelos || [], [cat, marca]);
  const naTv = estado?.modo === 'modelo' ? cat?.marcas.flatMap((b) => b.modelos).find((m) => m.id === estado.modelo) : undefined;
  const resta = estado && estado.modo !== 'catalogo' ? Math.max(0, Math.ceil((estado.ate - estado.agora) / 1000)) : 0;
  const todos = useMemo(() => cat?.marcas.flatMap((b) => b.modelos) || [], [cat]);
  const nomesComparados = (estado?.modo === 'comparar' ? estado.modelos || [] : []).map((id) => todos.find((m) => m.id === id)?.nome).filter(Boolean).join(' × ');

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-3 md:p-6" data-tv-controle>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><Tv className="text-sky-600" size={24} /><h1 className="text-xl font-bold">TV da loja</h1></div>
        <a href="/tv" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-semibold text-sky-700 underline"><ExternalLink size={14} /> Ver a tela da TV</a>
      </div>
      {/* tv-loja-v6: prévia ao vivo — a mesma tela que está passando na TV agora (rotação pelo relógio) */}
      <div className="space-y-2" data-tv-previa>
        <p className="text-sm font-semibold">📺 Passando agora{alvo ? ` na ${tvs.find((t) => t.id === alvo)?.nome || 'TV'}` : ''} <span className="font-normal text-slate-500">(ao vivo, igual à TV)</span></p>
        <PreviaTv tela={alvo || tvs[0]?.id || ''} />
      </div>
      {tvs.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-semibold">Mostrar em:</span>
          <button type="button" onClick={() => setAlvo('')} className={`h-9 rounded-lg px-3 font-semibold ${alvo === '' ? 'bg-orange-500 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>Todas as TVs</button>
          {tvs.map((t) => <button key={t.id} type="button" onClick={() => setAlvo(t.id)} className={`h-9 rounded-lg px-3 font-semibold ${alvo === t.id ? 'bg-orange-500 text-white' : 'bg-slate-100 dark:bg-slate-800'}`}>{t.nome}</button>)}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
        <span>{naTv ? <>📺 Na TV agora: <b>{naTv.nome}</b> (volta ao catálogo em {resta}s)</> : nomesComparados ? <>📺 Na TV agora: comparativo <b>{nomesComparados}</b> (volta em {resta}s)</> : '📺 Na TV agora: catálogo girando pelas marcas'}</span>
        <button type="button" disabled={ocupado || estado?.modo === 'catalogo' || !estado} onClick={() => { void mostrar(null); }} className="flex h-10 items-center gap-2 rounded-lg bg-slate-800 px-4 font-semibold text-white disabled:opacity-40"><RotateCcw size={16} /> Voltar ao catálogo</button>
      </div>
      {/* tv-loja-v8: comparar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm dark:border-sky-800 dark:bg-sky-950" data-tv-comparar>
        <span className="font-semibold">⚖️ Comparar ({comparar.length}/4):</span>
        {comparar.length ? comparar.map((id) => <button key={id} type="button" onClick={() => alternarComparar(id)} className="h-8 rounded-full bg-white px-3 font-semibold text-sky-800 dark:bg-slate-800 dark:text-sky-200">{todos.find((m) => m.id === id)?.nome || '?'} ✕</button>) : <span className="text-slate-500">marque "Comparar" em 2 a 4 celulares (pode ser de marcas diferentes)</span>}
        <button type="button" disabled={ocupado || comparar.length < 2} onClick={() => { void mostrar(null, 'comparar'); }} className="ml-auto h-9 rounded-lg bg-sky-700 px-4 font-semibold text-white disabled:opacity-40">Comparar na TV</button>
        {comparar.length > 0 && <button type="button" onClick={() => setComparar([])} className="h-9 rounded-lg bg-slate-200 px-3 font-semibold text-slate-700 dark:bg-slate-700 dark:text-slate-100">Limpar</button>}
      </div>
      <div className="flex flex-wrap gap-2">
        {cat?.marcas.map((b) => (
          <button key={b.marca} type="button" onClick={() => setMarca(b.marca)} className={`h-10 rounded-lg px-4 font-bold ${b.marca === marca ? 'bg-blue-900 text-white' : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'}`}>{b.marca}</button>
        ))}
      </div>
      {!cat && !msg && <p className="flex items-center gap-2 text-sm"><Loader2 className="animate-spin" size={16} /> Carregando os celulares…</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {modelos.map((m) => (
          <div key={m.id} className={`flex gap-3 rounded-xl border p-3 ${naTv?.id === m.id ? 'border-orange-500 ring-2 ring-orange-300' : 'border-slate-200 dark:border-slate-700'}`}>
            {m.foto && <img src={m.foto} alt="" className="h-24 w-16 flex-none object-contain" />}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-bold leading-tight">{m.nome}</p>
              {m.variacoes.map((v) => <p key={v.curta} className="text-xs text-slate-600 dark:text-slate-300">{v.curta} · <b>{real(v.pix)}</b> · {v.cores.map((c) => c.nome).join(', ')}</p>)}
              {(() => { const cores = [...new Set(m.variacoes.flatMap((v) => v.cores.map((c) => c.nome)))]; return cores.length > 1 ? (
                <label className="flex items-center gap-1 text-xs"><span className="font-semibold">Cor na TV:</span>
                  <select value={prog.corFoto?.[m.id] || ''} disabled={ocupado} onChange={(e) => trocarCor(m.id, e.target.value)} className="h-7 flex-1 rounded border px-1 text-slate-900">
                    <option value="">Automática ({cores[0]})</option>
                    {cores.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select></label>) : null; })()}
              <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={comparar.includes(m.id)} disabled={!comparar.includes(m.id) && comparar.length >= 4} onChange={() => alternarComparar(m.id)} /> Comparar</label>
              {!(m.ficha || []).length && <p className="text-[11px] text-amber-700 dark:text-amber-300">Sem ficha técnica no cadastro do modelo</p>}
              <button type="button" disabled={ocupado} onClick={() => alternarOculto(m.id)} className={`mt-1 flex h-8 w-full items-center justify-center gap-1 rounded-lg text-xs font-semibold ${prog.ocultos.includes(m.id) ? 'bg-slate-200 text-slate-500 dark:bg-slate-700' : 'bg-emerald-50 text-emerald-700'}`}>{prog.ocultos.includes(m.id) ? <><EyeOff size={14} /> Fora da rotação</> : <><Eye size={14} /> Na rotação</>}</button>
              <button type="button" disabled={ocupado} onClick={() => { void mostrar(m.id); }} className="mt-1 flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-orange-500 text-sm font-semibold text-white disabled:opacity-50"><MonitorPlay size={16} /> Mostrar na TV</button>
              <div className="mt-1 grid grid-cols-2 gap-1">
                <button type="button" disabled={ocupado} onClick={() => { void mostrar(m.id, 'specs'); }} className="h-8 rounded-lg bg-sky-100 text-xs font-semibold text-sky-800 disabled:opacity-50">📋 Ficha</button>
                <button type="button" disabled={ocupado || !m.video} title={m.video ? '' : 'Sem vídeo: cadastre o vídeo no produto (campo vídeo)'} onClick={() => { void mostrar(m.id, 'video'); }} className="h-8 rounded-lg bg-sky-100 text-xs font-semibold text-sky-800 disabled:opacity-40">{m.video ? '🎬 Vídeo' : '🎬 Sem vídeo'}</button>
              </div>
            </div>
          </div>
        ))}
      </div>
      {msg && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">{msg}</p>}

      <div className="space-y-3 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700" data-tv-programacao>
        <h2 className="text-lg font-bold">O que passa na TV</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block"><span className="font-semibold">Sequência</span>
            <select value={prog.modo} onChange={(e) => setProg({ ...prog, modo: e.target.value as TvProgramacao['modo'] })} className="mt-1 h-10 w-full rounded-lg border px-2 text-slate-900">
              <option value="intercalado">Página da marca + cada aparelho</option>
              <option value="aparelhos">Só um aparelho por vez</option>
              <option value="paginas">Só as páginas por marca</option>
            </select></label>
          <label className="block"><span className="font-semibold">Cards por página</span>
            <select value={prog.cardsPorTela} onChange={(e) => setProg({ ...prog, cardsPorTela: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-lg border px-2 text-slate-900">
              {[4, 6, 8, 12].map((n) => <option key={n} value={n}>{n}</option>)}
            </select></label>
          <label className="block"><span className="font-semibold">Segundos por aparelho</span>
            <input type="number" min={5} max={120} value={prog.segModelo} onChange={(e) => setProg({ ...prog, segModelo: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-lg border px-2 text-slate-900" /></label>
          <label className="block"><span className="font-semibold">Segundos por página</span>
            <input type="number" min={5} max={120} value={prog.segCatalogo} onChange={(e) => setProg({ ...prog, segCatalogo: Number(e.target.value) })} className="mt-1 h-10 w-full rounded-lg border px-2 text-slate-900" /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2"><span className="font-semibold">Marcas na TV:</span>
          {cat?.marcas.map((b) => { const on = !prog.marcas.length || prog.marcas.includes(b.marca); return <button key={b.marca} type="button" onClick={() => alternarMarca(b.marca)} className={`h-9 rounded-lg px-3 font-semibold ${on ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-500 line-through dark:bg-slate-700'}`}>{b.marca}</button>; })}
        </div>
        <div className="space-y-1"><span className="font-semibold">Destaque nos cards (junto com os valores, até 3):</span>
          <div className="flex flex-wrap gap-2">
            {(cat?.campos || []).map((c) => { const on = (prog.destaques || []).includes(c.chave); return <button key={c.chave} type="button" onClick={() => alternarDestaque(c.chave)} className={`h-8 rounded-lg px-3 text-xs font-semibold ${on ? 'bg-orange-500 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}>{c.rotulo}</button>; })}
          </div></div>
        <p className="text-xs text-slate-500">Conteúdo: smartphones à venda (com estoque e preço). Tema: Natal azul. Para tirar um aparelho da rotação, use o olho no card dele abaixo.</p>
        <button type="button" disabled={ocupado || !mudou} onClick={() => { void salvarProg(); }} className="flex h-10 items-center gap-2 rounded-lg bg-sky-600 px-4 font-semibold text-white disabled:opacity-40"><Save size={16} /> Salvar programação</button>
      </div>

      <div className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700" data-tv-cadastro>
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-bold">TVs da loja</h2>
          <div className="flex gap-3"><a href="/admin/settings/displays" className="font-semibold text-sky-700 underline">Cadastrar / parear (Displays Android)</a>
            <a href="/downloads/mdv-tv.apk" className="flex items-center gap-1 font-semibold text-sky-700 underline"><Download size={14} /> App MdV TV</a></div></div>
        {tvs.length === 0 && <p>Nenhuma TV ainda. Em Displays Android, crie um display, marque "TV da loja", informe o IP e toque em "Instalar na TV".</p>}
        {tvs.map((t) => (
          <p key={t.id}><b>{t.nome}</b> · {t.ip || 'sem IP'} · {t.pareada ? '✅ pareada' : '⏳ não pareada'}{t.status?.texto ? ` · ${t.status.texto}` : ''}{t.status?.erro ? ` · ⚠️ ${t.status.erro}` : ''}</p>
        ))}
      </div>
    </div>
  );
}
