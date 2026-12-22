import { vpsClient } from './vpsClient';

// card-canva-v1: botão do card que manda a Vivi buscar no Canva as fotos e o vídeo do produto (design com o SKU no fim do nome).
export interface CanvaResultado {
    sku: string; design: string | null; videoDesign: string | null; fotos: number; variacoes?: Record<string, number>; variacoesDuvida?: string;
    video: 'ok' | 'erro' | 'nao-encontrado' | 'enviando'; videoErro?: string; doPai?: boolean; images: string[]; videoAtual: string | null;
}
interface Situacao { estado: 'rodando' | 'pronto' | 'erro' | 'nenhum'; resultado?: CanvaResultado | null; erro?: string | null }

const esperar = (ms: number) => new Promise(r => setTimeout(r, ms));

export async function atualizarDoCanva(productId: string, { passoMs = 4000, limiteMs = 8 * 60_000 } = {}): Promise<CanvaResultado> {
    await vpsClient.post<Situacao>('/admin/produtos/canva', { productId }, { timeoutMs: 30000 });
    const fim = Date.now() + limiteMs;
    let falhas = 0;
    while (Date.now() < fim) {
        await esperar(passoMs);
        let s: Situacao;
        try { s = await vpsClient.get<Situacao>(`/admin/produtos/canva?productId=${encodeURIComponent(productId)}`, { timeoutMs: 20000 }); falhas = 0; }
        catch (err) { if (++falhas >= 5) throw err; continue; } // rede oscilou: a Vivi continua no servidor
        if (s.estado === 'pronto' && s.resultado) return s.resultado;
        if (s.estado === 'erro') throw new Error(s.erro || 'a Vivi não conseguiu buscar no Canva');
        if (s.estado === 'nenhum') throw new Error('o servidor reiniciou no meio. Toque de novo.');
    }
    throw new Error('está demorando. As fotos entram sozinhas quando terminar; recarregue a página daqui a pouco.');
}

/** Frase do aviso depois de atualizar. */
export function resumoCanva(r: CanvaResultado): { titulo: string; detalhe: string; achou: boolean } {
    if (!r.design && !r.videoDesign) return { achou: false, titulo: 'Não achei esse produto no Canva', detalhe: `O título do design precisa terminar com o SKU ${r.sku}.` };
    const partes = [r.fotos ? `${r.fotos} foto${r.fotos > 1 ? 's' : ''}` : 'sem fotos no Canva: ficaram as atuais'];
    const nv = Object.keys(r.variacoes || {}).length;
    if (nv) partes.push(`${nv} variaç${nv > 1 ? 'ões' : 'ão'} com foto própria`);
    partes.push(r.video === 'ok' ? 'vídeo atualizado' : r.video === 'erro' ? `vídeo deu erro (${r.videoErro || '-'})` : 'sem vídeo no Canva: ficou o atual');
    if (r.variacoesDuvida) partes.push(`cores não separadas: ${r.variacoesDuvida}`);
    if (r.doPai) partes.push('usei o design do produto pai');
    return { achou: true, titulo: 'Atualizado do Canva', detalhe: partes.join(' · ') };
}
