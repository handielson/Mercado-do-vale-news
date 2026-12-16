import React, { useEffect, useState } from 'react';
import { Copy, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { PassoStatus, VideosPlataformas, corDe, logDoProduto, produtoStatusService } from '../../services/produtoStatus';

// produto-status-v1 (dono, 15/12/2026): progresso do produto com ✅/⚠️/❌/⏳, o porquê, log copiável e os botões
// (ajustar descrição, puxar fotos e vídeo, postar na Shopee M e G, Mercado Livre, TikTok).
export const COR_CLASSE: Record<string, string> = { verde: 'bg-emerald-500', amarelo: 'bg-amber-400', vermelho: 'bg-red-500', azul: 'bg-blue-500' };
export const COR_TEXTO: Record<string, string> = { verde: 'Completo', amarelo: 'Falta alguma coisa', vermelho: 'Com erro', azul: 'Em andamento' };
const ICONE: Record<string, string> = { ok: '✅', aviso: '⚠️', erro: '❌', fazendo: '⏳' };
const PLATAFORMAS = ['shopee_m', 'shopee_g', 'ml', 'tiktok'];

export const ProdutoStatusModal: React.FC<{
    aberto: boolean; onFechar: () => void; productId: string; sku: string; nome: string; passos: PassoStatus[];
    onAtualizar: () => void; onShopee: (e: React.MouseEvent) => void; onTikTok: () => void; mlHref: string;
}> = ({ aberto, onFechar, productId, sku, nome, passos, onAtualizar, onShopee, onTikTok, mlHref }) => {
    const [rodando, setRodando] = useState('');
    const [videos, setVideos] = useState<VideosPlataformas | null>(null);
    const [lendoVideos, setLendoVideos] = useState(false);
    const [enviando, setEnviando] = useState('');
    const [lerDeNovo, setLerDeNovo] = useState(0);
    useEffect(() => { // video-plataformas-v1: lê o vídeo de cada anúncio quando a janela abre
        if (!aberto) return;
        let vivo = true; setLendoVideos(true);
        produtoStatusService.videos(productId).then(r => { if (vivo) setVideos(r.video || null); }).catch(() => { if (vivo) setVideos(null); }).finally(() => { if (vivo) setLendoVideos(false); });
        return () => { vivo = false; };
    }, [aberto, productId, lerDeNovo]);
    if (!aberto) return null;
    const cor = corDe(passos);
    const copiar = async (t: string) => { try { await navigator.clipboard.writeText(t); toast.success('Copiado'); } catch { toast.error('Não consegui copiar'); } };
    const acao = async (a: 'descricao' | 'midia') => {
        if (rodando) return; setRodando(a);
        try {
            const r = await produtoStatusService.acao(productId, a);
            toast.success(a === 'descricao' ? 'A Débora vai refazer a descrição agora.' : `${r.fotos || 0} foto(s) do Canva · vídeo: ${r.video === 'ok' ? 'enviado' : r.video === 'erro' ? 'erro' : 'não encontrado'}`);
            onAtualizar();
        } catch (e) { toast.error(e instanceof Error ? e.message : String(e)); } finally { setRodando(''); }
    };
    const botao = 'px-3 py-1.5 rounded-md border border-slate-300 bg-white text-sm hover:bg-slate-50 disabled:opacity-50';
    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onFechar} role="dialog" aria-modal="true" aria-label={`Progresso de ${sku}`}>
            <div className="w-full max-w-lg rounded-xl bg-white p-4 shadow-xl space-y-3" onClick={e => e.stopPropagation()}>
                <div className="flex items-start gap-2">
                    <span className={`mt-1 h-3 w-3 shrink-0 rounded-full ${COR_CLASSE[cor]}`} />
                    <div className="flex-1"><p className="font-semibold">{sku} · {COR_TEXTO[cor]}</p><p className="text-xs text-slate-500">{nome}</p></div>
                    <button type="button" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
                </div>
                <ol className="space-y-1.5 text-sm" aria-label="Passos do produto">
                    {passos.map(x => (
                        <li key={x.id} className={x.estado === 'erro' ? 'text-red-700' : x.estado === 'aviso' ? 'text-amber-800' : ''}>
                            {ICONE[x.estado]} <b>{x.texto}</b>{x.det ? <span className="text-slate-600"> · {x.det}</span> : null}
                            {PLATAFORMAS.includes(x.id) && (videos?.[x.id as keyof VideosPlataformas] ? (() => {
                                const v = videos[x.id as keyof VideosPlataformas]!;
                                return (
                                    <div className={`ml-6 text-xs ${v.estado === 'erro' ? 'text-red-700' : v.estado === 'aviso' ? 'text-amber-800' : 'text-slate-600'}`} data-testid={`video-${x.id}`}>
                                        🎬 vídeo: {ICONE[v.estado]} {v.det}
                                        {(v.links || []).map(l => <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="ml-2 font-medium text-blue-700 underline">{l.texto}</a>)}
                                        {v.enviar && x.id !== 'ml' && (
                                            <button type="button" disabled={!!enviando} className="ml-2 rounded border border-blue-300 px-2 py-0.5 font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                                                onClick={async () => {
                                                    setEnviando(x.id);
                                                    try { const r = await produtoStatusService.enviarVideo(productId, x.id as 'shopee_m' | 'shopee_g' | 'tiktok'); (r.ok ? toast.success : toast.error)(r.mensagem); setLerDeNovo(n => n + 1); }
                                                    catch (e) { toast.error(e instanceof Error ? e.message : String(e)); } finally { setEnviando(''); }
                                                }}>{enviando === x.id ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null} enviar o vídeo</button>
                                        )}
                                    </div>
                                );
                            })() : lendoVideos ? <div className="ml-6 text-xs text-slate-400">🎬 vídeo: conferindo…</div> : null)}
                            {x.log && (
                                <div className="mt-1 flex items-start gap-2 rounded bg-red-50 p-2 text-xs text-red-800">
                                    <pre className="flex-1 whitespace-pre-wrap break-all">{x.log}</pre>
                                    <button type="button" onClick={() => copiar(`${sku} · ${x.texto}\n${x.log}`)} title="Copiar o log"><Copy size={14} /></button>
                                </div>
                            )}
                        </li>
                    ))}
                </ol>
                <div className="flex flex-wrap gap-2 border-t pt-3">
                    <button type="button" className={botao} disabled={!!rodando} onClick={() => acao('descricao')}>{rodando === 'descricao' ? <Loader2 className="inline h-4 w-4 animate-spin" /> : null} Ajustar descrição</button>
                    <button type="button" className={botao} disabled={!!rodando} onClick={() => acao('midia')}>{rodando === 'midia' ? <Loader2 className="inline h-4 w-4 animate-spin" /> : null} Puxar fotos e vídeo do Canva</button>
                    <button type="button" className={botao} onClick={e => { onFechar(); onShopee(e); }}>Postar na Shopee (M ou G)</button>
                    <a className={botao} href={mlHref}>Mercado Livre</a>
                    <button type="button" className={botao} onClick={() => { onFechar(); onTikTok(); }}>TikTok</button>
                    <button type="button" className={botao} onClick={() => copiar(logDoProduto(sku, passos))}><Copy className="inline h-4 w-4" /> Copiar resumo</button>
                </div>
            </div>
        </div>
    );
};
