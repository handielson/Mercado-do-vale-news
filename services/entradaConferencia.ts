import { vpsClient } from './vpsClient';

// entrada-conferencia-v1: Entrada do MdV conclui o pré-cadastro do Bling.
export interface LoteFrete { id: string; nome: string; freteCents: number; valorCents: number; nfs: string[]; taxaFrete: number; itens?: { sku: string; nome: string; unitCents: number; qtd: number }[] }
export interface ConferenciaBusca {
    existe: 'mdv' | 'bling' | 'nenhum';
    ean?: boolean; // entrada-ean-v1: o código buscado era um EAN
    produto?: {
        id?: string; blingId?: number; sku: string; nome: string; marca?: string | null; ncm?: string | null; foto?: string | null;
        situacao?: string; preCadastro?: boolean; origem?: string | null; formato?: string;
        familiaNoMdv?: boolean; coresNoMdv?: number; // cores-novas-v1: o pai já está no MdV; as variações são só as que faltam
        variacoes?: { blingId: number; sku: string; nome: string; precoSiteCents?: number | null; estoqueBling?: number | null; ean?: string | null; pesoKg?: number | null; precoVendaCents?: number | null }[];
        precoVendaCents?: number | null; pesoKg?: number | null; ean?: string | null; estoqueBling?: number | null;
        precoSiteCents?: number | null; estoqueMdv?: number; custoAtualCents?: number | null;
        variacaoEan?: string | null; // entrada-ean-v1: SKU da variação dona do EAN
    };
    lote?: LoteFrete | null;
    categoria?: {
        sugerida: { id: string; caminho: string; motivo: string } | null; blingId: number | null;
        bling?: { id: number; nome: string; pai: string | null; mdvId: string | null; caminho: string | null } | null;
        diferente?: boolean;
        nova?: { nome: string; parentId: string | null; caminho: string; motivo: string } | null;
    };
}
export interface VariacaoBody { blingId: number; precoSiteCents: number; precoVendaCents: number; pesoKg: number; ean?: string; semEan?: boolean }
export interface ConcluirBody { blingId: number; precoSiteCents?: number; precoVendaCents?: number; pesoKg?: number; ean?: string; semEan?: boolean; loteId?: string | null; variacoes?: VariacaoBody[] }
export interface RoloP50 { printer: string; conhecido: boolean; padrao: number; capacidade?: number; usadas?: number; restantes?: number; trocadoEm?: string }
export interface ReposicaoBody { productId: string; quantidade: number; precoSiteCents: number; loteId?: string | null; jaEntrou: boolean }
export interface ReposicaoPrevia { produto: { id: string; sku: string; nome: string }; estoqueAtual: number; custoAtualCents: number | null; custoNovoCents: number; taxaFrete: number; antes: number; custoMedioCents: number; base: string }

const T = { timeoutMs: 60000 };
export const entradaConferencia = {
    buscar: (codigo: string) => vpsClient.post<ConferenciaBusca>('/admin/entrada/conferencia/buscar', { codigo }, T),
    concluir: (body: ConcluirBody) => vpsClient.post<{ ok: boolean; sku: string; custoCents?: number; taxaFrete: number; estoqueBling?: number | null; variacoes?: { sku: string; custoCents: number }[] }>('/admin/entrada/conferencia/concluir', body, T),
    reposicaoPrevia: (body: ReposicaoBody) => vpsClient.post<ReposicaoPrevia>('/admin/entrada/conferencia/reposicao/previa', body, T),
    reposicao: (body: ReposicaoBody) => vpsClient.post<ReposicaoPrevia & { ok: boolean }>('/admin/entrada/conferencia/reposicao', body, T),
    midia: (productId: string) => vpsClient.post<{ sku: string; design: string | null; fotos: number; video: 'ok' | 'erro' | 'nao-encontrado' | 'enviando'; videoDesign: string | null; videoErro?: string }>('/admin/entrada/conferencia/midia', { productId }, { timeoutMs: 175000 }),
    rolo: () => vpsClient.get<RoloP50>('/admin/entrada/rolo', T),
    trocarRolo: (b: { capacidade?: number; restantes?: number }) => vpsClient.post<RoloP50>('/admin/entrada/rolo', b, T),
    criarCategoriaBling: (nome: string, paiNome: string | null) => vpsClient.post<{ ok: boolean; blingId: number | null; jaExistia: boolean }>('/admin/entrada/conferencia/categoria-bling', { nome, paiNome }, T),
    gravarCusto: (sku: string, productId: string) => vpsClient.post<{ ok: boolean; custoCents: number }>('/admin/entrada/conferencia/custo', { sku, productId }, T),
    lotes: () => vpsClient.get<{ lotes: LoteFrete[] }>('/admin/entrada/conferencia/lotes', T),
    foraDoMdv: () => vpsClient.get<{ itens: { blingId: string; sku: string; nome: string; pai: string | null; variacoes?: number | null }[] }>('/admin/entrada/conferencia/fora-do-mdv', T), // entrada-bling-ativo-v1
    etiquetasCorNova: () => vpsClient.get<{ itens: { sku: string; productId: string; qtd: number }[] }>('/admin/entrada/etiquetas-cor-nova', T), // entrada-cor-auto-v1
    etiquetasCorNovaFeitas: (skus: string[]) => vpsClient.post<{ ok: boolean }>('/admin/entrada/etiquetas-cor-nova', { skus }, T),
    criarLote: (body: { nome: string; freteCents: number; valorCents: number; nfs: string[]; itens?: { sku: string; nome: string; unitCents: number; qtd: number }[] }) => vpsClient.post<{ lote: LoteFrete }>('/admin/entrada/conferencia/lotes', body, T),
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

/** Preço do site do item no lote (mesmo SKU, ou nome do item começando com o SKU). Igual ao precoSiteDoLote da API. */
export function precoSiteNoLote(lote: LoteFrete | null | undefined, sku: string): number | null {
    const s = String(sku || '').trim().toUpperCase();
    if (!s || !lote?.itens?.length) return null;
    const re = new RegExp(`^${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|-|$)`, 'i');
    const it = lote.itens.find(x => String(x.sku || '').trim().toUpperCase() === s) || lote.itens.find(x => re.test(String(x.nome || '').trim()));
    return it ? it.unitCents : null;
}
