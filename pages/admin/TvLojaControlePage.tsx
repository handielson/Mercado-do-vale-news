import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, Loader2, MonitorPlay, RotateCcw, Tv } from 'lucide-react';
import { vpsClient } from '@/services/vpsClient';
import { real, type TvCatalogo } from '../display/TvLojaPage';

// tv-loja-v1 (14/12/2026): controle da TV da loja. O operador escolhe um celular e a TV abre a tela dele;
// "Voltar ao catálogo" ou 2 min sem mexer: a TV volta a girar as marcas.
type Estado = { modo: 'catalogo' | 'modelo'; modelo: string | null; ate: number; agora: number };
const erroTexto = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — '); try { return JSON.parse(d).error || d || t; } catch { return d || t; } };

export default function TvLojaControlePage() {
  const [cat, setCat] = useState<TvCatalogo | null>(null);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [marca, setMarca] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const lerEstado = useCallback(async () => { try { setEstado(await vpsClient.get<Estado>('/public/tv/estado', { timeoutMs: 8000 })); } catch { /* tenta de novo */ } }, []);
  useEffect(() => {
    void (async () => { try { const c = await vpsClient.get<TvCatalogo>('/public/tv/catalogo', { timeoutMs: 30000 }); setCat(c); setMarca(c.marcas[0]?.marca || ''); } catch (e) { setMsg(erroTexto(e)); } })();
    void lerEstado(); const t = setInterval(lerEstado, 3000); return () => clearInterval(t);
  }, [lerEstado]);

  const mostrar = async (modelo: string | null) => {
    setOcupado(true); setMsg('');
    try { setEstado(await vpsClient.post<Estado>('/admin/tv/mostrar', { modelo }, { timeoutMs: 20000 })); } catch (e) { setMsg(erroTexto(e)); }
    setOcupado(false);
  };
  const modelos = useMemo(() => cat?.marcas.find((b) => b.marca === marca)?.modelos || [], [cat, marca]);
  const naTv = estado?.modo === 'modelo' ? cat?.marcas.flatMap((b) => b.modelos).find((m) => m.id === estado.modelo) : undefined;
  const resta = estado?.modo === 'modelo' ? Math.max(0, Math.ceil((estado.ate - estado.agora) / 1000)) : 0;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-3 md:p-6" data-tv-controle>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2"><Tv className="text-sky-600" size={24} /><h1 className="text-xl font-bold">TV da loja</h1></div>
        <a href="/tv" target="_blank" rel="noreferrer" className="flex items-center gap-1 text-sm font-semibold text-sky-700 underline"><ExternalLink size={14} /> Ver a tela da TV</a>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
        <span>{naTv ? <>📺 Na TV agora: <b>{naTv.nome}</b> (volta ao catálogo em {resta}s)</> : '📺 Na TV agora: catálogo girando pelas marcas'}</span>
        <button type="button" disabled={ocupado || estado?.modo !== 'modelo'} onClick={() => { void mostrar(null); }} className="flex h-10 items-center gap-2 rounded-lg bg-slate-800 px-4 font-semibold text-white disabled:opacity-40"><RotateCcw size={16} /> Voltar ao catálogo</button>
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
              <button type="button" disabled={ocupado} onClick={() => { void mostrar(m.id); }} className="mt-1 flex h-9 w-full items-center justify-center gap-1 rounded-lg bg-orange-500 text-sm font-semibold text-white disabled:opacity-50"><MonitorPlay size={16} /> Mostrar na TV</button>
            </div>
          </div>
        ))}
      </div>
      {msg && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">{msg}</p>}
    </div>
  );
}
