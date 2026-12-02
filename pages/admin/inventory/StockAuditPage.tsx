// stock-auditor-v1: tela "Auditoria de estoque" da Estela do Estoque.
// Fase 1: só mostra as divergências, a prova e a correção proposta. O botão "aplicar" ainda não age.
import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ClipboardList, Download, Loader2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { vpsClient } from '@/services/vpsClient';
import MarketplaceStockPanel from './MarketplaceStockPanel';

type Finding = {
  id: string; key: string; type: string; grupo: string; titulo: string; severidade: 'erro' | 'atencao' | 'conferir';
  sku?: string | null; produto?: string | null; product_id?: string | null; sale_id?: string | null; unit_id?: string | null; imei?: string | null;
  quando?: string | null; diz: string; prova?: Record<string, unknown>; proposta?: { acao: string; texto: string; [k: string]: unknown };
  first_seen?: string; resolved_at?: string | null;
};
type Audit = {
  agente: string; findings: Finding[];
  tipos: Record<string, { grupo: string; titulo: string; severidade: string }>;
  last_run: null | { at: string; ms: number; summary: { total: number; por_tipo: Record<string, number> }; resolved: number;
    bling?: { lido_em: string | null; erro: string | null; produtos: number } };
  grupo: { group_jid: string | null; group_name: string; enabled: boolean };
};
type CountRow = { modelo: string; sku: string; cor: string; imei: string; imei_2: string; local: string; entrada: string; suspeito: boolean };
type SaleCheck = { ref: string; canal: string; occurred_at: string; status: string; message: string; sent: number; checked_at: string };

const GRUPOS: Record<string, string> = {
  a: 'Venda sem baixa', b: 'Venda duplicada', c: 'Aparelhos', d: 'Saldos (MdV × Bling)', e: 'Cancelamentos', f: 'Celular no Bling',
};
const SEV: Record<string, { label: string; cls: string }> = {
  erro: { label: 'Erro', cls: 'bg-red-100 text-red-800 border-red-200' },
  atencao: { label: 'Atenção', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  conferir: { label: 'Conferir', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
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
const provaText = (v: unknown): string => (Array.isArray(v) ? v.map(provaText).join(', ')
  : v && typeof v === 'object' ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${provaText(x)}`).join(' · ') : String(v ?? '—'));
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

function EstelaAuditTab() {
  const [data, setData] = useState<Audit | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [grupo, setGrupo] = useState('');
  const [sev, setSev] = useState('');
  const [term, setTerm] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const [checks, setChecks] = useState<SaleCheck[]>([]);
  const [downloading, setDownloading] = useState(false);

  const load = async () => {
    setLoading(true); setError('');
    try {
      setData(await vpsClient.get<Audit>(`/admin/stock-audit${showResolved ? '?resolvidas=1' : ''}`, { timeoutMs: 60000 }));
      vpsClient.get<SaleCheck[]>('/admin/stock-audit/sale-checks').then(setChecks).catch(() => {});
    } catch (err) { setError(errorText(err)); } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [showResolved]);

  const runNow = async () => {
    setRunning(true); setError('');
    try { await vpsClient.post('/admin/stock-audit/run', {}, { timeoutMs: 170000 }); await load(); }
    catch (err) { setError(errorText(err)); } finally { setRunning(false); }
  };

  const downloadCount = async () => {
    setDownloading(true); setError('');
    try {
      const rows = await vpsClient.get<CountRow[]>('/admin/stock-audit/contagem', { timeoutMs: 60000 });
      const head = ['Modelo', 'SKU', 'Cor', 'IMEI', 'IMEI 2', 'Local', 'Entrada', 'Suspeito (parado)', 'Achei? (S/N)'];
      const lines = [head, ...rows.map((r) => [r.modelo, r.sku, r.cor, r.imei ? `'${r.imei}` : '', r.imei_2 ? `'${r.imei_2}` : '', r.local, r.entrada, r.suspeito ? 'SIM' : '', ''])];
      const blob = new Blob(['﻿' + lines.map((l) => l.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `contagem-celulares-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err) { setError(errorText(err)); } finally { setDownloading(false); }
  };

  const list = useMemo(() => {
    const q = term.trim().toLowerCase();
    return (data?.findings || []).filter((f) => (!grupo || f.grupo === grupo) && (!sev || f.severidade === sev)
      && (!q || [f.sku, f.produto, f.diz, f.sale_id, f.imei, f.titulo].some((v) => String(v || '').toLowerCase().includes(q))));
  }, [data, grupo, sev, term]);
  const countBy = (g: string) => (data?.findings || []).filter((f) => !f.resolved_at && f.grupo === g).length;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900"><ShieldCheck className="text-emerald-600" /> Auditoria de estoque</h1>
          <p className="text-sm text-gray-600">{data?.agente || 'Estela do Estoque'} cruza vendas, saídas, aparelhos e o Bling. Nesta fase ela só mostra e propõe: nada é corrigido sozinho.</p>
          {data?.last_run && (
            <p className="mt-1 text-xs text-gray-500">
              Última conferência: {fmt(data.last_run.at)} · {data.last_run.summary.total} divergência(s) abertas
              {data.last_run.bling?.lido_em ? ` · saldo do Bling lido em ${fmt(data.last_run.bling.lido_em)}` : ' · saldo do Bling ainda não lido'}
              {data.last_run.bling?.erro ? ` (erro: ${data.last_run.bling.erro})` : ''}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={downloadCount} disabled={downloading} className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-60">
            {downloading ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} Lista para contagem (CSV)
          </button>
          <button onClick={runNow} disabled={running} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60">
            {running ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />} Conferir agora
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {Object.entries(GRUPOS).map(([g, label]) => (
          <button key={g} onClick={() => setGrupo(grupo === g ? '' : g)}
            className={`rounded-lg border p-3 text-left transition ${grupo === g ? 'border-emerald-500 bg-emerald-50' : 'border-gray-200 bg-white hover:bg-gray-50'}`}>
            <div className="text-xs uppercase text-gray-500">{g.toUpperCase()}) {label}</div>
            <div className="text-2xl font-bold text-gray-900">{countBy(g)}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search size={16} className="absolute left-3 top-2.5 text-gray-400" />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Buscar SKU, produto, venda ou IMEI"
            className="w-full rounded-lg border border-gray-300 py-2 pl-9 pr-3 text-sm" />
        </div>
        <select value={sev} onChange={(e) => setSev(e.target.value)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
          <option value="">Todas as gravidades</option>
          <option value="erro">Erro</option><option value="atencao">Atenção</option><option value="conferir">Conferir</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} /> Mostrar resolvidas (7 dias)
        </label>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 p-6 text-gray-500"><Loader2 className="animate-spin" /> Carregando…</div>
      ) : !list.length ? (
        <div className="rounded-lg border border-gray-200 bg-white p-6 text-center text-gray-500">Nenhuma divergência neste filtro.</div>
      ) : (
        <div className="space-y-2">
          {list.slice(0, 500).map((f) => (
            <div key={f.id} className={`rounded-lg border bg-white p-3 ${f.resolved_at ? 'opacity-60' : ''}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded border px-2 py-0.5 text-xs font-semibold ${SEV[f.severidade]?.cls || ''}`}>{SEV[f.severidade]?.label || f.severidade}</span>
                <span className="text-sm font-semibold text-gray-900">{f.titulo}</span>
                {f.sku && <span className="rounded bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-700">{f.sku}</span>}
                {f.produto && <span className="text-sm text-gray-600">{f.produto}</span>}
                <span className="ml-auto text-xs text-gray-400">{f.quando ? fmt(f.quando) : ''}{f.resolved_at ? ` · resolvida ${fmt(f.resolved_at)}` : ''}</span>
              </div>
              <p className="mt-1 text-sm text-gray-800"><b>O sistema diz:</b> {f.diz}</p>
              {f.prova && <p className="mt-1 break-words text-xs text-gray-600"><b>Prova:</b> {provaText(f.prova)}</p>}
              {f.proposta && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded bg-gray-50 p-2">
                  <AlertTriangle size={14} className="text-amber-600" />
                  <span className="flex-1 text-sm text-gray-800"><b>Correção proposta:</b> {f.proposta.texto}</span>
                  <button disabled title="Fase 1: só proposta. Aplicar com aprovação do admin vem na próxima entrega."
                    className="cursor-not-allowed rounded border border-gray-300 px-2 py-1 text-xs text-gray-400">Aplicar (em breve)</button>
                </div>
              )}
            </div>
          ))}
          {list.length > 500 && <p className="text-xs text-gray-500">Mostrando 500 de {list.length}. Use os filtros.</p>}
        </div>
      )}

      <div className="rounded-lg border border-gray-200 bg-white p-3">
        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-gray-900"><ClipboardList size={16} /> Últimas vendas conferidas no grupo</h2>
        {!data?.grupo.group_jid && <p className="text-xs text-gray-500">O grupo "{data?.grupo.group_name || '📦 Estela do Estoque'}" ainda não foi criado.</p>}
        {!checks.length ? <p className="text-xs text-gray-500">Nenhuma venda conferida ainda.</p> : (
          <ul className="space-y-1">
            {checks.slice(0, 30).map((c) => (
              <li key={c.ref} className="text-xs text-gray-700">
                <span className={c.status === 'ok' ? 'text-emerald-700' : 'text-amber-700'}>{c.status === 'ok' ? '✅' : '⚠️'}</span>{' '}
                {fmt(c.occurred_at)} · {c.canal} · {String(c.message || '').split('\n')[1] || c.ref}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

// marketplace-stock-check-v1: duas abas na mesma tela. "Estoque" (Estela) e "Anúncios" (Miguel, ?aba=anuncios).
export default function StockAuditPage() {
  const [params, setParams] = useSearchParams();
  const aba = params.get('aba') === 'anuncios' ? 'anuncios' : 'estoque';
  const go = (next: 'estoque' | 'anuncios') => {
    const p = new URLSearchParams(params);
    if (next === 'anuncios') p.set('aba', 'anuncios'); else p.delete('aba');
    setParams(p, { replace: true });
  };
  const tab = (id: 'estoque' | 'anuncios', label: string) => (
    <button onClick={() => go(id)} className={`rounded-t-lg border-b-2 px-4 py-2 text-sm font-medium ${aba === id ? 'border-emerald-600 text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>{label}</button>
  );
  return (
    <div>
      <div className="flex gap-1 border-b border-gray-200 px-4 pt-3 md:px-6">
        {tab('estoque', 'Estoque (Estela)')}
        {tab('anuncios', 'Anúncios nos marketplaces (Miguel)')}
      </div>
      {aba === 'anuncios' ? <MarketplaceStockPanel /> : <EstelaAuditTab />}
    </div>
  );
}
