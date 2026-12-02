// marketplace-stock-check-v1: aba "Anúncios (Miguel)" da Auditoria de estoque.
// Miguel do Mercado confere se o estoque publicado na Shopee MV, Shopee G, Mercado Livre e TikTok Shop bate com o certo.
// Fase 1: só mostra a prova e a correção proposta. Nada é alterado em marketplace nenhum.
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Loader2, RefreshCw, Search, Store } from 'lucide-react';
import { vpsClient } from '@/services/vpsClient';

type Finding = {
  id: string; key: string; type: string; titulo: string; severidade: 'erro' | 'atencao' | 'conferir';
  canal?: string; canal_label?: string; anuncio?: string; item_id?: string; model_id?: string | null; sku?: string | null; produto?: string | null;
  titulo_anuncio?: string | null; diz: string; prova?: Record<string, unknown>; proposta?: { acao: string; texto: string };
  confirmado?: boolean; rodadas?: number; first_seen?: string; resolved_at?: string | null; avisado?: boolean;
};
type LastRun = {
  at: string; ms: number; resolved: number; erros: Record<string, string>;
  conferidos: { total: number; por_canal: Record<string, number> } | null;
  summary: { total: number; por_tipo: Record<string, number>; por_canal: Record<string, number> };
  bling?: { lido_em: string | null; erro: string | null; produtos: number };
};
type Data = {
  agente: string; rodando: boolean; findings: Finding[]; last_run: LastRun | null;
  tipos: Record<string, { titulo: string; severidade: string }>;
  config: { enabled: boolean; notify: boolean; every_hours: number; daily_hour: number; baseline_done: boolean };
};

const SEV: Record<string, { label: string; cls: string }> = {
  erro: { label: 'Erro', cls: 'bg-red-100 text-red-800 border-red-200' },
  atencao: { label: 'Atenção', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  conferir: { label: 'Conferir', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
};
const PROVA: Record<string, string> = {
  publicado: 'No anúncio', real: 'Certo', certo_pela_conta_do_sistema: 'Conta do sistema', saldo_bling: 'Bling', estoque_mdv: 'MdV',
  fonte: 'Fonte', diferenca: 'Diferença', motivo: 'Motivo', status_no_mdv: 'Status no MdV', ultimo_erro_envio: 'Último erro do envio',
  ligacao_sem_variacao: 'Ligação sem variação', parados: 'Parados', exemplos: 'Exemplos', mais_antigo: 'Mais antigo', falharam_24h: 'Falharam em 24 h',
};
const fmt = (v?: string | null) => {
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z'));
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('pt-BR', { timeZone: 'America/Recife', day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
};
const errorText = (err: unknown) => {
  const text = err instanceof Error ? err.message : String(err);
  const detail = text.split(' — ').slice(1).join(' — ');
  try { return JSON.parse(detail).error || detail || text; } catch { return detail || text; }
};
const val = (v: unknown): string => (v == null ? '—' : Array.isArray(v) ? v.map(val).join('; ')
  : typeof v === 'object' ? Object.entries(v as Record<string, unknown>).filter(([, x]) => x != null && x !== '').map(([k, x]) => `${k}: ${val(x)}`).join(', ') : String(v));
const provaText = (p?: Record<string, unknown>) => Object.entries(p || {}).filter(([, v]) => v != null).map(([k, v]) => `${PROVA[k] || k}: ${val(v)}`).join(' · ');

export default function MarketplaceStockPanel() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [tipo, setTipo] = useState('');
  const [canal, setCanal] = useState('');
  const [term, setTerm] = useState('');
  const [showResolved, setShowResolved] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try { setData(await vpsClient.get<Data>(`/admin/marketplace-stock-check${showResolved ? '?resolvidas=1' : ''}`, { timeoutMs: 60000 })); }
    catch (err) { setError(errorText(err)); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [showResolved]);

  const runNow = async () => {
    setError(''); setMsg('');
    try {
      const r = await vpsClient.post<{ started: boolean; rodando?: boolean }>('/admin/marketplace-stock-check/run', {}, { timeoutMs: 30000 });
      setMsg(r.started ? 'Conferência começou. Ela lê os marketplaces devagar (para não estourar o limite deles) e leva alguns minutos; recarregue depois.' : 'Já tem uma conferência rodando.');
    } catch (err) { setError(errorText(err)); }
  };

  const canais = useMemo(() => [...new Set((data?.findings || []).map((f) => f.canal_label || '').filter(Boolean))].sort(), [data]);
  const list = useMemo(() => {
    const q = term.trim().toLowerCase();
    return (data?.findings || []).filter((f) => (!tipo || f.type === tipo) && (!canal || f.canal_label === canal)
      && (!q || [f.sku, f.produto, f.diz, f.item_id, f.titulo_anuncio].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [data, tipo, canal, term]);
  const countBy = (t: string) => (data?.findings || []).filter((f) => !f.resolved_at && f.type === t).length;
  const lr = data?.last_run;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><Store className="text-indigo-600" /> Estoque dos anúncios</h1>
          <p className="text-sm text-gray-600">{data?.agente || 'Miguel do Mercado'} compara o estoque publicado em cada anúncio com o estoque certo (a mesma conta do envio) e o saldo do Bling. Nesta fase ele só mostra e propõe: nada é alterado nos marketplaces.</p>
          {lr && (
            <p className="mt-1 text-xs text-gray-500">
              Última conferência: {fmt(lr.at)} · {lr.conferidos?.total ?? 0} anúncio(s) conferido(s)
              {lr.conferidos?.por_canal ? ` (${Object.entries(lr.conferidos.por_canal).map(([c, n]) => `${c} ${n}`).join(' · ')})` : ''}
              {lr.bling?.lido_em ? ` · Bling lido em ${fmt(lr.bling.lido_em)}` : ' · Bling não lido'}
              {Object.keys(lr.erros || {}).length ? ` · falhou ao ler: ${Object.entries(lr.erros).map(([k, v]) => `${k} (${v})`).join('; ')}` : ''}
            </p>
          )}
          {data && !data.config.enabled && <p className="mt-1 text-xs font-semibold text-red-700">Conferência desligada.</p>}
        </div>
        <button onClick={runNow} disabled={data?.rodando} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60">
          {data?.rodando ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} {data?.rodando ? 'Conferindo…' : 'Conferir agora'}
        </button>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {msg && <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-800">{msg}</div>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {Object.entries(data?.tipos || {}).map(([t, info]) => (
          <button key={t} onClick={() => setTipo(tipo === t ? '' : t)}
            className={`rounded-lg border p-3 text-left transition ${tipo === t ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
            <div className="text-xs text-gray-500">{info.titulo}</div>
            <div className="text-2xl font-bold text-gray-900">{countBy(t)}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Buscar SKU, produto ou anúncio"
            className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" />
        </div>
        <select value={canal} onChange={(e) => setCanal(e.target.value)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
          <option value="">Todos os canais</option>
          {canais.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Mostrar resolvidos (7 dias)
        </label>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 p-6 text-gray-500"><Loader2 className="animate-spin" /> Carregando…</div>
      ) : !list.length ? (
        <div className="rounded-lg border border-gray-200 bg-white p-6 text-center text-gray-500">{lr ? 'Nenhum problema neste filtro.' : 'A primeira conferência ainda não rodou.'}</div>
      ) : (
        <div className="space-y-2">
          {list.slice(0, 500).map((f) => (
            <div key={f.id} className={`rounded-lg border bg-white p-3 ${f.resolved_at ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded border px-2 py-0.5 text-xs font-semibold ${SEV[f.severidade]?.cls || ''}`}>{SEV[f.severidade]?.label || f.severidade}</span>
                {f.canal_label && <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-800">{f.canal_label}</span>}
                <span className="text-sm font-semibold text-gray-900">{f.titulo}</span>
                {f.sku && <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-700">{f.sku}</span>}
                {f.produto && <span className="text-sm text-gray-600">{f.produto}</span>}
                {f.confirmado === false && <span className="rounded bg-gray-100 px-2 py-0.5 text-xs text-gray-600" title="Não deu para reler nesta rodada (limite de releituras).">a confirmar</span>}
                <span className="ml-auto text-xs text-gray-400">desde {fmt(f.first_seen)}{f.resolved_at ? ` · resolvido ${fmt(f.resolved_at)}` : ''}</span>
              </div>
              <p className="mt-1 text-sm text-gray-800"><b>O que vi:</b> {f.diz}{f.titulo_anuncio ? ` — "${f.titulo_anuncio}"` : ''}</p>
              {f.prova && <p className="mt-1 break-words text-xs text-gray-600"><b>Prova:</b> {provaText(f.prova)}</p>}
              {f.proposta && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded bg-gray-50 p-2">
                  <AlertTriangle size={14} className="text-amber-600" />
                  <span className="flex-1 text-sm text-gray-800"><b>Correção proposta:</b> {f.proposta.texto}</span>
                  <button disabled title="Fase 1: só proposta. Nada é alterado no marketplace."
                    className="cursor-not-allowed rounded border border-gray-300 px-2 py-1 text-xs text-gray-400">Aplicar (fase 2)</button>
                </div>
              )}
            </div>
          ))}
          {list.length > 500 && <p className="text-xs text-gray-500">Mostrando 500 de {list.length}. Use os filtros.</p>}
        </div>
      )}
    </div>
  );
}
