import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, KeyRound, Loader2, Send, Trash2, XCircle } from 'lucide-react';
import { vpsClient } from '@/services/vpsClient';

// telegram-agentes-v1 (11/12/2026). Dono: "quero fazer esses bot no telegram com botões, para parar de ter que escrever".
// 1) cola o token do @BotFather (fica só no servidor); 2) gera o link e toca nele no celular; 3) os avisos chegam com botões.
type Estado = { configurado: boolean; bot: string | null; webhook: { ok: boolean; erro?: string | null; pendentes?: number } | null; chats: Array<{ id: string; chat: string; nome: string }> };
const erroTexto = (e: unknown) => { const t = e instanceof Error ? e.message : String(e); const d = t.split(' — ').slice(1).join(' — '); try { return JSON.parse(d).error || d || t; } catch { return d || t; } };

export default function TelegramAgentesPage() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [token, setToken] = useState('');
  const [link, setLink] = useState('');
  const [msg, setMsg] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try { setEstado(await vpsClient.get<Estado>('/admin/telegram/estado', { timeoutMs: 20000 })); } catch (e) { setMsg(erroTexto(e)); }
  }, []);
  useEffect(() => { void carregar(); }, [carregar]);
  const fazer = async (fn: () => Promise<void>) => { setOcupado(true); setMsg(''); try { await fn(); } catch (e) { setMsg(erroTexto(e)); } setOcupado(false); };

  const salvar = () => fazer(async () => {
    const r = await vpsClient.post<{ ok: boolean; bot: string }>('/admin/telegram/token', { token: token.trim() }, { timeoutMs: 30000 });
    setToken(''); setMsg(`✅ Bot @${r.bot} ligado.`); await carregar();
  });
  const parear = () => fazer(async () => {
    const r = await vpsClient.post<{ ok: boolean; link: string }>('/admin/telegram/parear', {}, { timeoutMs: 20000 });
    setLink(r.link);
  });
  const teste = () => fazer(async () => { const r = await vpsClient.post<{ enviados: number }>('/admin/telegram/teste', {}, { timeoutMs: 30000 }); setMsg(`✅ Teste enviado para ${r.enviados} Telegram.`); });
  const remover = (chat: string, nome: string) => { if (window.confirm(`Tirar ${nome || 'este Telegram'}? Ele para de receber os avisos.`)) void fazer(async () => { await vpsClient.post('/admin/telegram/remover', { chat }); await carregar(); }); };

  return (
    <div className="mx-auto max-w-xl space-y-4 p-3 md:p-6" data-telegram-agentes>
      <div className="flex items-center gap-2"><Send className="text-sky-500" size={24} /><h1 className="text-xl font-bold">Telegram dos agentes</h1></div>
      <p className="text-sm text-slate-600 dark:text-slate-300">Os avisos do 📥 Precisa de você e do 📊 Resultados chegam no Telegram com botões: Aprovar, Recusar (com motivo) e as opções de atributo. Sem escrever.</p>

      {estado && (
        <div className="space-y-1 rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
          <p>{estado.configurado ? <><CheckCircle2 className="mr-1 inline text-emerald-500" size={16} />Bot <b>@{estado.bot}</b></> : <><XCircle className="mr-1 inline text-rose-500" size={16} />Bot ainda não ligado</>}</p>
          {estado.webhook && <p>{estado.webhook.ok ? '✅ Recebendo os toques dos botões' : `⚠️ Webhook: ${estado.webhook.erro || 'sem endereço'}`}</p>}
          <p>{estado.chats.length ? `📱 ${estado.chats.length} Telegram pareado(s)` : '📱 Nenhum Telegram pareado'}</p>
          {estado.chats.map(c => (
            <div key={c.chat} className="flex items-center justify-between"><span>{c.nome || 'Sem nome'} ({c.id})</span>
              <button type="button" onClick={() => remover(c.chat, c.nome)} className="flex items-center gap-1 text-rose-600"><Trash2 size={14} /> Tirar</button></div>
          ))}
        </div>
      )}

      <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <p className="font-semibold">1. Token do bot</p>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>No Telegram, abra o <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="font-semibold text-sky-600 underline">@BotFather</a> e mande <b>/newbot</b>.</li>
          <li>Dê um nome (ex.: MdV Agentes) e um usuário terminado em <b>bot</b>.</li>
          <li>Copie o token que ele manda e cole aqui. Ele fica só no servidor.</li>
        </ol>
        <div className="flex gap-2">
          <div className="relative flex-1"><KeyRound className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder={estado?.configurado ? 'Trocar o token (opcional)' : 'Cole o token aqui'} className="h-11 w-full rounded-lg border pl-9 pr-3 text-slate-900" /></div>
          <button type="button" disabled={ocupado || token.trim().length < 30} onClick={() => { void salvar(); }} className="h-11 rounded-lg bg-sky-600 px-4 font-semibold text-white disabled:opacity-50">Salvar</button>
        </div>
      </div>

      <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <p className="font-semibold">2. Parear o seu Telegram</p>
        <p className="text-sm">Gere o link e abra no celular que tem o Telegram. Ele vale 10 minutos e uma vez só.</p>
        <button type="button" disabled={ocupado || !estado?.configurado} onClick={() => { void parear(); }} className="h-11 w-full rounded-lg bg-slate-800 font-semibold text-white disabled:opacity-50">Gerar link de pareamento</button>
        {link && <a href={link} target="_blank" rel="noreferrer" className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-sky-500 font-bold text-white" data-link-parear><ExternalLink size={18} /> Abrir no Telegram e tocar em Começar</a>}
        {link && <button type="button" onClick={() => { void carregar(); }} className="w-full text-sm text-sky-700 underline">Já toquei: atualizar</button>}
      </div>

      <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
        <p className="font-semibold">3. Testar</p>
        <button type="button" disabled={ocupado || !estado?.chats.length} onClick={() => { void teste(); }} className="h-11 w-full rounded-lg bg-emerald-600 font-semibold text-white disabled:opacity-50">Mandar mensagem de teste</button>
      </div>

      {ocupado && <p className="flex items-center gap-2 text-sm"><Loader2 className="animate-spin" size={16} /> Aguarde…</p>}
      {msg && <p className="text-sm text-amber-700 dark:text-amber-300" role="status">{msg}</p>}
      <p className="text-xs text-slate-500">O WhatsApp continua igual por enquanto. O grupo das vendas e etiquetas não vai para o Telegram.</p>
    </div>
  );
}
