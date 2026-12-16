// produto-status-v1 (15/12/2026): status de cada produto para o ícone do card (verde/amarelo/vermelho/azul) e a janela de progresso.
// Os cards da tela pedem juntos: um pedido para até 200 produtos (a API calcula tudo numa consulta por tabela).
import { vpsClient } from './vpsClient';

export type EstadoPasso = 'ok' | 'aviso' | 'erro' | 'fazendo';
export type CorStatus = 'verde' | 'amarelo' | 'vermelho' | 'azul';
export interface PassoStatus { id: string; texto: string; estado: EstadoPasso; det?: string; log?: string; nota?: number } // nota: seo-nota-v1

/** seo-nota-v1: cor do selo da nota de SEO (85+ verde, 70 a 84 amarelo, abaixo vermelho). */
export function corNotaSeo(nota: number): string {
    return nota >= 85 ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : nota >= 70 ? 'bg-amber-100 text-amber-800 border-amber-200' : 'bg-rose-100 text-rose-800 border-rose-200';
}
// video-plataformas-v1: vídeo em cada plataforma (aberto só na janela de progresso; o ML vem com o link para postar o clip)
export interface VideoPlataforma { estado: EstadoPasso; det: string; links?: Array<{ texto: string; url: string }>; enviar?: boolean }
export type VideosPlataformas = Partial<Record<'shopee_m' | 'shopee_g' | 'ml' | 'tiktok', VideoPlataforma>>;
export interface StatusProduto { sku: string; cor: CorStatus; passos: PassoStatus[] }

const T = { timeoutMs: 60000 };
let fila = new Map<string, Array<(s: StatusProduto | null) => void>>();
let agendado = false;
const cache = new Map<string, { em: number; v: StatusProduto | null }>();
const CACHE_MS = 60_000;

async function disparar() {
    agendado = false;
    const lote = fila; fila = new Map();
    const ids = [...lote.keys()];
    for (let i = 0; i < ids.length; i += 200) {
        const parte = ids.slice(i, i + 200);
        let itens: Record<string, StatusProduto> = {};
        try { itens = (await vpsClient.post<{ itens: Record<string, StatusProduto> }>('/admin/produtos/status', { ids: parte }, T)).itens || {}; } catch { itens = {}; }
        for (const id of parte) {
            const v = itens[id] || null;
            if (v) cache.set(id, { em: Date.now(), v });
            for (const cb of lote.get(id) || []) cb(v);
        }
    }
}

/** Status de um produto. Junta os pedidos dos cards montados ao mesmo tempo num só. */
export function statusDoProduto(id: string, { fresco = false } = {}): Promise<StatusProduto | null> {
    const c = cache.get(id);
    if (!fresco && c && Date.now() - c.em < CACHE_MS) return Promise.resolve(c.v);
    return new Promise((ok) => {
        if (!fila.has(id)) fila.set(id, []);
        fila.get(id)!.push(ok);
        if (!agendado) { agendado = true; setTimeout(() => { void disparar(); }, 30); }
    });
}

export const produtoStatusService = {
    acao: (productId: string, acao: 'descricao' | 'midia') =>
        vpsClient.post<{ ok: boolean; acao: string; fotos?: number; video?: string; videoErro?: string }>('/admin/produtos/acao', { productId, acao }, { timeoutMs: 175000 }),
    enviarVideo: (productId: string, plataforma: 'shopee_m' | 'shopee_g' | 'tiktok') => vpsClient.post<{ ok: boolean; mensagem: string }>('/admin/produtos/videos/enviar', { productId, plataforma }, { timeoutMs: 175000 }),
    videos: (productId: string) => vpsClient.post<{ video: VideosPlataformas | null }>('/admin/produtos/videos', { productId }, T),
    lojas: (ids: string[]) => vpsClient.post<{ itens: Record<string, Array<'M' | 'G'>> }>('/admin/produtos/lojas', { ids }, T),
};

/** Cor final juntando um passo calculado na tela (ex.: TikTok). */
export function corDe(passos: PassoStatus[]): CorStatus {
    return passos.some(x => x.estado === 'erro') ? 'vermelho' : passos.some(x => x.estado === 'aviso') ? 'amarelo' : passos.some(x => x.estado === 'fazendo') ? 'azul' : 'verde';
}

/** Log copiável de um produto (o que deu errado e o que falta), para colar no chat. */
export function logDoProduto(sku: string, passos: PassoStatus[]): string {
    const linhas = passos.filter(x => x.estado !== 'ok').map(x => `${x.estado === 'erro' ? '❌' : x.estado === 'fazendo' ? '⏳' : '⚠️'} ${x.texto}: ${x.det || ''}${x.log ? `\n   log: ${x.log}` : ''}`);
    return [`Produto ${sku} · ${new Date().toLocaleString('pt-BR')}`, ...(linhas.length ? linhas : ['✅ tudo completo'])].join('\n');
}
