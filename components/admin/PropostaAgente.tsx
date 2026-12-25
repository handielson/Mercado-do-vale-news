import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { vpsClient } from '../../services/vpsClient';

// proposta-no-admin-v1 (25/12/2026, dono: "quando clico na notificação, leva para o painel, quero que abra a notificação para corrigir"):
// mostra a proposta dos agentes (#N) e resolve ali: escolher/escrever o que falta, aprovar, recusar ou tirar dos marketplaces.
type Falta = { nome: string; opcoes: string[]; livre: boolean };
type Proposta = {
  num: number; status: string; titulo: string; correcao: string; porque: string; resultado: string; erro: string;
  produto: { id: string; sku: string; nome: string } | null; problemas: string[]; falta: Falta[]; podeAprovar: boolean; podeConferir?: boolean;
};
type Resposta = { proposta: Proposta | null; resposta?: string };
const msg = (e: unknown) => (e instanceof Error ? e.message : 'não consegui agora');
const botao = 'rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50';

export function PropostaAgente({ num, onResolvida }: { num: number; onResolvida?: () => void }) {
  const [p, setP] = useState<Proposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [valores, setValores] = useState<string[]>([]);
  const [motivo, setMotivo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');

  const ler = useCallback(async () => {
    try { const r = await vpsClient.get<Resposta>(`/admin/marketplaces/proposta?num=${num}`, { timeoutMs: 20000 }); setP(r.proposta); setErro(''); }
    catch (e) { setErro(msg(e)); } finally { setCarregando(false); }
  }, [num]);
  useEffect(() => { void ler(); }, [ler]);

  const agir = async (acao: string, extra: Record<string, unknown> = {}) => {
    setEnviando(true); setErro('');
    try {
      const r = await vpsClient.post<Resposta>('/admin/marketplaces/proposta', { num, acao, ...extra }, { timeoutMs: 120000 });
      setAviso(r.resposta || 'Feito.'); if (r.proposta) setP(r.proposta); setMotivo(null); onResolvida?.();
    } catch (e) { setErro(msg(e)); } finally { setEnviando(false); }
  };

  if (carregando) return <p className="text-xs text-slate-500">Abrindo a #{num}…</p>;
  if (!p) return <p className="text-xs text-slate-500">{erro || `A #${num} já saiu da lista: foi resolvida.`}</p>;
  const pendente = p.status === 'pendente';
  const completo = p.falta.length > 0 && p.falta.every((_, i) => (valores[i] || '').trim());

  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-700">
      <p className="font-semibold text-slate-800">#{p.num} {p.produto?.nome || p.titulo}</p>
      {p.produto && (
        <a href={`/admin/products/${encodeURIComponent(p.produto.id)}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 underline">
          Abrir cadastro ({p.produto.sku}) <ExternalLink size={11} />
        </a>
      )}
      {p.erro && <p className="whitespace-pre-line text-red-700">❌ {p.erro}</p>}
      {pendente && p.problemas.map((x) => <p key={x} className="text-amber-800">⚠️ {x}</p>)}
      {!pendente && <p className="text-slate-500">Situação: {p.status}{p.resultado && !p.erro ? ` · ${p.resultado}` : ''}</p>}

      {pendente && !aviso && p.falta.map((f, i) => (
        <div key={f.nome} className="space-y-1">
          <p className="font-semibold">{f.nome}</p>
          <div className="flex flex-wrap gap-1">
            {f.opcoes.map((o) => (
              <button key={o} type="button" aria-pressed={valores[i] === o} onClick={() => setValores((v) => { const n = [...v]; n[i] = o; return n; })}
                className={`rounded-full border px-2 py-0.5 ${valores[i] === o ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-300 bg-white hover:bg-slate-50'}`}>{o}</button>
            ))}
          </div>
          {f.livre && (
            <input value={valores[i] || ''} aria-label={`Valor de ${f.nome}`} placeholder="ou escreva o valor" maxLength={100}
              onChange={(e) => { const t = e.target.value.replace(/;/g, ','); setValores((v) => { const n = [...v]; n[i] = t; return n; }); }}
              className="w-full rounded border border-slate-300 px-2 py-1" />
          )}
        </div>
      ))}

      {aviso && <p className="whitespace-pre-line rounded bg-emerald-50 p-2 text-emerald-800">{aviso}</p>}
      {erro && <p className="rounded bg-red-50 p-2 text-red-700">{erro}</p>}

      {pendente && !aviso && motivo === null && (
        <div className="flex flex-wrap gap-2">
          {p.falta.length > 0 && <button type="button" disabled={enviando || !completo} onClick={() => void agir('valor', { valor: p.falta.map((_, i) => valores[i].trim()).join('; ') })} className={`${botao} bg-blue-600 text-white`}>Salvar e publicar</button>}
          {p.podeConferir && <button type="button" disabled={enviando} onClick={() => void agir('conferir')} className={`${botao} bg-blue-600 text-white`}>Conferir de novo e publicar</button>}
          {p.podeAprovar && <button type="button" disabled={enviando} onClick={() => void agir('aprovar')} className={`${botao} bg-emerald-600 text-white`}>Aprovar</button>}
          <button type="button" disabled={enviando} onClick={() => setMotivo('')} className={`${botao} border border-slate-300`}>Recusar</button>
        </div>
      )}
      {pendente && !aviso && motivo !== null && (
        <div className="space-y-1">
          <input autoFocus value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo da recusa" placeholder="motivo (opcional)" maxLength={280} className="w-full rounded border border-slate-300 px-2 py-1" />
          <button type="button" disabled={enviando} onClick={() => void agir('recusar', { motivo })} className={`${botao} mr-2 bg-red-600 text-white`}>Confirmar recusa</button>
          <button type="button" onClick={() => setMotivo(null)} className={`${botao} border border-slate-300`}>Voltar</button>
        </div>
      )}
      {p.produto && !aviso && (
        <button type="button" disabled={enviando} className={`${botao} border border-red-200 text-red-700`}
          onClick={() => { if (window.confirm(`Tirar "${p.produto?.nome}" (e os kits dele) do envio para os marketplaces?\n\nAnúncio que já existe não muda.`)) void agir('nao-postar'); }}>
          🗑 Não enviar para as plataformas
        </button>
      )}
      {enviando && <p className="text-slate-500">Enviando…</p>}
      {(p.correcao || p.porque) && (
        <details>
          <summary className="cursor-pointer text-slate-500">Ver tudo</summary>
          <p className="mt-1 whitespace-pre-line">{[p.correcao, p.porque].filter(Boolean).join('\n\n')}</p>
        </details>
      )}
    </div>
  );
}
