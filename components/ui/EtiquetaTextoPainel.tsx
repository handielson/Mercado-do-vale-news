import React, { useState } from 'react';
import { ArrowUpDown } from 'lucide-react';

// etiqueta-texto-v1 (11/12/2026, dono: "ele pode ler toda a etiqueta e eu somente escolher o que é o que, ele deve identificar os
// imei 1 e 2, mas em alguns casos pode falhar ou trocar, assim eu posso só escolher"). O texto lido vira sugestão; tocar num
// campo mostra os números encontrados para trocar; "⇅" troca IMEI 1 e IMEI 2.
export type PapelEtiqueta = 'imei1' | 'imei2' | 'serial' | 'ean';
export type LeituraEtiqueta = { sugestao: Record<PapelEtiqueta, string>; candidatos: Array<{ valor: string; tipo: string }> };

const NOME: Record<PapelEtiqueta, string> = { imei1: 'IMEI 1', imei2: 'IMEI 2', serial: 'Serial', ean: 'EAN (código de barras)' };
const TIPO: Record<string, string> = { imei: 'IMEI', serial: 'serial', ean: 'EAN' };

interface Props {
  leitura: LeituraEtiqueta;
  papeis: PapelEtiqueta[];
  rotuloUsar?: string;
  onUsar: (escolha: Record<PapelEtiqueta, string>) => void;
  onLerDeNovo?: () => void;
}

export function EtiquetaTextoPainel({ leitura, papeis, rotuloUsar = 'Usar', onUsar, onLerDeNovo }: Props) {
  const [escolha, setEscolha] = useState<Record<PapelEtiqueta, string>>({ ...leitura.sugestao });
  const [aberto, setAberto] = useState<PapelEtiqueta | null>(null);
  const nada = !leitura.candidatos.length;
  const temImeis = papeis.includes('imei1') && papeis.includes('imei2');
  return (
    <div className="space-y-2" data-etiqueta-texto>
      {nada ? (
        <p className="text-sm text-amber-300">Não achei IMEI, serial nem EAN no texto. Chegue mais perto da etiqueta, com boa luz, e leia de novo.</p>
      ) : (
        <p className="text-xs text-white/70">Lido no texto da etiqueta. Toque num campo para trocar.</p>
      )}
      {!nada && papeis.map(papel => (
        <div key={papel} className="rounded-xl bg-white/10">
          <button type="button" onClick={() => setAberto(aberto === papel ? null : papel)} className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3 text-left" data-papel={papel}>
            <span className="text-xs text-white/70">{NOME[papel]}</span>
            <span className={`font-mono text-base font-bold ${escolha[papel] ? 'text-white' : 'text-white/40'}`}>{escolha[papel] || '—'}</span>
          </button>
          {aberto === papel && (
            <div className="space-y-1 px-2 pb-2">
              {leitura.candidatos.map(c => (
                <button key={`${papel}-${c.valor}`} type="button" onClick={() => { setEscolha(e => ({ ...e, [papel]: c.valor })); setAberto(null); }}
                  className={`flex min-h-[44px] w-full items-center justify-between rounded-lg px-3 ${escolha[papel] === c.valor ? 'bg-emerald-500 text-white' : 'bg-white text-slate-900'}`}>
                  <span className="font-mono text-sm font-bold">{c.valor}</span><span className="text-xs opacity-70">{TIPO[c.tipo] || c.tipo}</span>
                </button>
              ))}
              <button type="button" onClick={() => { setEscolha(e => ({ ...e, [papel]: '' })); setAberto(null); }} className="min-h-[40px] w-full rounded-lg bg-white/10 px-3 text-sm">Deixar vazio</button>
            </div>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        {temImeis && !nada && (
          <button type="button" onClick={() => setEscolha(e => ({ ...e, imei1: e.imei2, imei2: e.imei1 }))} className="flex min-h-[48px] items-center justify-center gap-1 rounded-xl bg-white/10 px-3 text-sm font-semibold" title="Trocar IMEI 1 e IMEI 2">
            <ArrowUpDown size={18} /> Trocar 1 e 2
          </button>
        )}
        {onLerDeNovo && <button type="button" onClick={onLerDeNovo} className="min-h-[48px] rounded-xl bg-white/10 px-3 text-sm font-semibold">Ler de novo</button>}
        {!nada && (
          <button type="button" disabled={!papeis.some(p => escolha[p])} onClick={() => onUsar(escolha)} className="min-h-[48px] flex-1 rounded-xl bg-emerald-500 px-3 text-base font-bold text-white disabled:opacity-50">
            {rotuloUsar}
          </button>
        )}
      </div>
    </div>
  );
}
