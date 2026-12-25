import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bell, ExternalLink, X } from 'lucide-react';
import { vpsClient } from '../../services/vpsClient';
import { PropostaAgente } from './PropostaAgente';

// admin-notificacoes-v1 (10/12/2026, dono: "precisamos colocar um sino de notificações para ver essas, era so clicar, ver a notificação que ja
// vem com a previa e o link para clicar e ir para onde precisa de atenção"): os avisos dos agentes (📥 Precisa de você / 📊 Resultados).
type Aba = 'precisa' | 'resultados';
type Notificacao = { id: number; setor: Aba; titulo: string; previa: string | null; texto?: string | null; propostas?: number[]; link: string | null; urgente: boolean; lida: boolean; criada_em: string };
type Resposta = { naoLidas: Record<Aba, number>; itens: Notificacao[] };

const quando = (iso: string) => {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return 'agora';
  if (ms < 3_600_000) return `há ${Math.floor(ms / 60_000)} min`;
  if (ms < 86_400_000) return `há ${Math.floor(ms / 3_600_000)} h`;
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

export function NotificationBell() {
  const [aberto, setAberto] = useState(false);
  const [aba, setAba] = useState<Aba>('precisa');
  const [dados, setDados] = useState<Resposta>({ naoLidas: { precisa: 0, resultados: 0 }, itens: [] });
  const [vendo, setVendo] = useState<Notificacao | null>(null); // proposta-no-admin-v1: o aviso abre aqui, não no painel
  const caixa = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async (qual: Aba = aba) => {
    try { setDados(await vpsClient.get<Resposta>(`/admin/notificacoes?aba=${qual}&limite=30`)); } catch { /* sem rede: tenta no próximo minuto */ }
  }, [aba]);
  useEffect(() => { void carregar(); const t = window.setInterval(() => void carregar(), 60_000); return () => window.clearInterval(t); }, [carregar]);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (caixa.current && !caixa.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);

  const marcar = async (corpo: Record<string, unknown>) => { try { await vpsClient.post('/admin/notificacoes/lidas', corpo); } catch { /* ignora */ } void carregar(); };
  const abrir = (n: Notificacao) => {
    if (!n.lida) void marcar({ ids: [n.id] });
    setVendo(n);
  };
  const total = dados.naoLidas.precisa;

  return (
    <div ref={caixa} data-admin-notificacoes className="fixed right-3 top-2 z-50 md:right-5">
      <button type="button" onClick={() => setAberto((v) => !v)} aria-label={`Notificações${total ? `: ${total} precisam de você` : ''}`} aria-expanded={aberto}
        className="relative flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50">
        <Bell size={20} />
        {total > 0 && <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-5 text-white">{total > 99 ? '99+' : total}</span>}
        {total === 0 && dados.naoLidas.resultados > 0 && <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-blue-500" />}
      </button>
      {aberto && (
        <div role="dialog" aria-label="Notificações" className="absolute right-0 mt-2 flex max-h-[80vh] w-[min(92vw,460px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
            {(['precisa', 'resultados'] as Aba[]).map((a) => (
              <button key={a} type="button" onClick={() => { setVendo(null); setAba(a); void carregar(a); }}
                className={`rounded-full px-3 py-1 text-sm font-semibold ${aba === a ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                {a === 'precisa' ? '📥 Precisa de você' : '📊 Resultados'}{dados.naoLidas[a] ? ` (${dados.naoLidas[a]})` : ''}
              </button>
            ))}
            <button type="button" onClick={() => setAberto(false)} aria-label="Fechar" className="ml-auto text-slate-400 hover:text-slate-700"><X size={18} /></button>
          </div>
          {vendo && (
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              <button type="button" onClick={() => setVendo(null)} className="inline-flex items-center gap-1 text-sm font-semibold text-blue-600"><ArrowLeft size={15} /> Voltar aos avisos</button>
              <div>
                <p className="text-sm font-semibold text-slate-800">{vendo.titulo}</p>
                <p className="text-[11px] text-slate-400">{quando(vendo.criada_em)}</p>
              </div>
              {(vendo.propostas || []).map((num) => <PropostaAgente key={num} num={num} />)}
              <p className="whitespace-pre-line break-words text-xs text-slate-600">{vendo.texto || vendo.previa}</p>
              {vendo.link && <a href={vendo.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-blue-600 underline">Abrir o link do aviso <ExternalLink size={11} /></a>}
            </div>
          )}
          <div className={`flex-1 overflow-y-auto ${vendo ? 'hidden' : ''}`}>
            {dados.itens.length === 0 && <p className="p-6 text-center text-sm text-slate-500">Nada por aqui.</p>}
            {dados.itens.map((n) => (
              <button key={n.id} type="button" onClick={() => abrir(n)} title="Abrir o aviso"
                className={`block w-full border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50 ${n.lida ? 'opacity-70' : 'bg-blue-50/40'}`}>
                <div className="flex items-start gap-2">
                  {!n.lida && <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.urgente ? 'bg-red-600' : 'bg-blue-600'}`} />}
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm font-semibold ${n.urgente ? 'text-red-700' : 'text-slate-800'}`}>{n.titulo}</div>
                    {n.previa && <div className="mt-0.5 line-clamp-4 whitespace-pre-line text-xs text-slate-600">{n.previa}</div>}
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                      <span>{quando(n.criada_em)}</span>
                      <span className="text-blue-600">Abrir</span>
                    </div>
                  </div>
                </div>
              </button>
            ))}
          </div>
          {!vendo && dados.naoLidas[aba] > 0 && (
            <button type="button" onClick={() => void marcar({ todas: true, aba })} className="border-t border-slate-100 px-4 py-2 text-sm font-semibold text-blue-600 hover:bg-slate-50">
              Marcar todas como lidas
            </button>
          )}
        </div>
      )}
    </div>
  );
}
