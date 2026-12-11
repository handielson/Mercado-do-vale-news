import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Smartphone, X } from 'lucide-react';
import { vpsClient } from '../../services/vpsClient';
import { entregarPacote, limparPacote, PAPEIS_TELA, rotuloPapel, type PacoteEtiqueta, type PapelTela } from '../../services/leitorTela';

// leitor-pc-campos-v1: a tela do MdV aberta (e visível) no PC espera a etiqueta que o celular manda e põe cada valor no seu campo.
const TELA_ID = (() => { try { const k = 'leitorTela.id'; let v = sessionStorage.getItem(k); if (!v) { v = Math.random().toString(36).slice(2, 12); sessionStorage.setItem(k, v); } return v; } catch { return 'tela'; } })();

type Aviso = { pacote: PacoteEtiqueta; preenchidos: PapelTela[]; recusados: PapelTela[]; original: PacoteEtiqueta; em: number };

export function LeitorTelaReceptor() {
  const { pathname } = useLocation();
  const ativo = !pathname.startsWith('/admin/leitor-pc'); // o celular que manda fica nesta página: não preenche a si mesmo
  const [visivel, setVisivel] = useState(() => typeof document === 'undefined' || document.visibilityState === 'visible');
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const desdeRef = useRef(-1);

  useEffect(() => {
    const f = () => setVisivel(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  useEffect(() => {
    if (!ativo || !visivel) return undefined;
    let parado = false; let espera: number | undefined;
    desdeRef.current = -1;
    const ciclo = async () => {
      let falhou = false;
      try {
        const r = await vpsClient.get<{ ultimo: number; pacotes: PacoteEtiqueta[] }>(`/admin/leitor-pc/tela-esperar?tela=${TELA_ID}&desde=${desdeRef.current}`, { timeoutMs: 40000 });
        if (parado) return;
        for (const bruto of r.pacotes || []) {
          const { pacote: p, recusados } = limparPacote(bruto); // leitor-pc-tipo-v1
          const { preenchidos } = PAPEIS_TELA.some(k => p[k]) ? entregarPacote(p) : { preenchidos: [] as PapelTela[] };
          setAviso({ pacote: p, preenchidos, recusados, original: bruto, em: Date.now() });
        }
        desdeRef.current = Number(r.ultimo) || 0;
      } catch { falhou = true; }
      if (!parado) espera = window.setTimeout(() => { void ciclo(); }, falhou ? 10000 : 200);
    };
    void ciclo();
    return () => { parado = true; if (espera) window.clearTimeout(espera); };
  }, [ativo, visivel]);

  useEffect(() => {
    if (!aviso) return undefined;
    const t = window.setTimeout(() => setAviso(a => (a && a.em === aviso.em ? null : a)), aviso.preenchidos.length ? 6000 : 20000);
    return () => window.clearTimeout(t);
  }, [aviso]);

  if (!aviso) return null;
  const valores = PAPEIS_TELA.filter(p => aviso.pacote[p]);
  return (
    <div role="status" className="fixed bottom-4 right-4 z-[9999] max-w-sm rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-800 shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100" data-leitor-aviso>
      <div className="flex items-start gap-2">
        <Smartphone size={18} className="mt-0.5 shrink-0 text-blue-600" />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="font-semibold">{aviso.preenchidos.length ? 'Chegou do celular e já preenchi:' : 'Chegou do celular, mas esta tela não tem esses campos:'}</p>
          {valores.map(p => (
            <p key={p} className="font-mono text-xs">{aviso.preenchidos.includes(p) ? '✅' : '•'} {rotuloPapel(p)}: <span className="select-all">{aviso.pacote[p]}</span></p>
          ))}
          {aviso.recusados.map(p => (
            <p key={`x-${p}`} className="font-mono text-xs text-rose-600">❌ {rotuloPapel(p)}: {aviso.original[p]} — não é {p === 'ean' ? 'EAN' : p === 'serial' ? 'serial' : 'IMEI'}, não coloquei</p>
          ))}
        </div>
        <button type="button" onClick={() => setAviso(null)} aria-label="Fechar" className="text-slate-400 hover:text-slate-600"><X size={16} /></button>
      </div>
    </div>
  );
}
