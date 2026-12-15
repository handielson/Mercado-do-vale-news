import { vpsClient } from './vpsClient';

// entrada-conferencia-v1: Entrada do MdV conclui o pré-cadastro do Bling.
export interface LoteFrete { id: string; nome: string; freteCents: number; valorCents: number; nfs: string[]; taxaFrete: number }
export interface ConferenciaBusca {
    existe: 'mdv' | 'bling' | 'nenhum';
    produto?: {
        id?: string; blingId?: number; sku: string; nome: string; marca?: string | null; ncm?: string | null; foto?: string | null;
        situacao?: string; preCadastro?: boolean; origem?: string | null; formato?: string;
        variacoes?: { blingId: number; sku: string; nome: string }[];
        precoVendaCents?: number | null; pesoKg?: number | null; ean?: string | null; estoqueBling?: number | null;
    };
    lote?: LoteFrete | null;
    categoria?: { sugerida: { id: string; caminho: string; motivo: string } | null; blingId: number | null };
}
export interface ConcluirBody { blingId: number; precoSiteCents: number; precoVendaCents: number; pesoKg: number; ean?: string; semEan?: boolean; loteId?: string | null }

const T = { timeoutMs: 60000 };
export const entradaConferencia = {
    buscar: (codigo: string) => vpsClient.post<ConferenciaBusca>('/admin/entrada/conferencia/buscar', { codigo }, T),
    concluir: (body: ConcluirBody) => vpsClient.post<{ ok: boolean; sku: string; custoCents: number; taxaFrete: number; estoqueBling: number | null }>('/admin/entrada/conferencia/concluir', body, T),
    gravarCusto: (sku: string, productId: string) => vpsClient.post<{ ok: boolean; custoCents: number }>('/admin/entrada/conferencia/custo', { sku, productId }, T),
    lotes: () => vpsClient.get<{ lotes: LoteFrete[] }>('/admin/entrada/conferencia/lotes', T),
    criarLote: (body: { nome: string; freteCents: number; valorCents: number; nfs: string[] }) => vpsClient.post<{ lote: LoteFrete }>('/admin/entrada/conferencia/lotes', body, T),
};

/** "29,90" / "29.90" / "R$ 1.299,90" → centavos. */
export function reaisParaCents(v: string): number {
    const s = String(v || '').replace(/[^\d,.-]/g, '').trim();
    if (!s) return 0;
    const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
    const n = Number(norm);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
export const centsParaReais = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
/** custo = site × (1 + 10% + frete do lote). Igual ao servidor (services/entradaConferenciaServer.cjs). */
export const custoPrevisto = (siteCents: number, taxa: number) => Math.round(siteCents * (1 + 0.1 + (taxa || 0)));
