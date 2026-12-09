// insumos-envio-v1 (08/12/2026): tipos e chamadas da API de insumos e custo de envio (fonte única do MdV).
import { vpsClient } from '@/services/vpsClient';

// insumos-medidas-v1: tipo envelope e medidas C × L × A (cm) nas caixas/envelopes; folga por lado na config.
export type Insumo = { id: number; nome: string; tipo: 'etiqueta' | 'caixa' | 'envelope' | 'protecao' | 'outro'; custo_cents: number; sempre: number; ativo: number; ordem: number; estoque: number | null; estoque_min: number | null;
  comp_cm?: number | string | null; larg_cm?: number | string | null; alt_cm?: number | string | null };
export type InsumosConfig = { imposto_pct: number | null; gasolina_viagem_cents: number; pacotes_por_viagem: number; gasolina_por_pacote_cents: number; folga_cm?: number; envelope_esp_max_cm?: number };
export const ehEmbalagem = (i: { tipo: string }) => i.tipo === 'caixa' || i.tipo === 'envelope';
export const cmTexto = (v: unknown) => (v == null || v === '' ? '' : String(Math.round(Number(v) * 10) / 10).replace('.', ','));
// envelope-2-medidas-v1: envelope é plano (só C × L).
export const medidasTexto = (i: Insumo) => (i.tipo === 'envelope' ? (i.comp_cm && i.larg_cm ? `${cmTexto(i.comp_cm)}×${cmTexto(i.larg_cm)}` : '')
  : i.comp_cm && i.larg_cm && i.alt_cm ? `${cmTexto(i.comp_cm)}×${cmTexto(i.larg_cm)}×${cmTexto(i.alt_cm)}` : '');
export type PadraoCategoria = { categoriaId: string; categoria: string; resumo: string; caixaId: number | null; extras: number[] };
export type Regra = { origem: string; escopo: string | null; escopoId: string | null; caixaId: number | null; extras: number[]; semAuto?: string; auto?: { caixa: string } };
export type EnvioProduto = {
  produto: { id: string; nome: string; sku: string; categoriaId: string | null; categoria: string; familiaId: string | null };
  regra: Regra; custo: { cents: number; linhas: { id: number | null; nome: string; cents: number }[] };
  insumos: Insumo[]; padraoCategoria: (Regra & { resumo: string }) | null; imposto_pct: number | null;
  folga_cm?: number;
  automatica?: { caixaId: number | null; caixa: string | null; motivo: string; medidasTexto: string | null; deitado?: boolean };
};

export const brl = (c: number | null | undefined) => `R$ ${(Number(c || 0) / 100).toFixed(2).replace('.', ',')}`;
export const reais = (c: number | null | undefined) => (Number(c || 0) / 100).toFixed(2).replace('.', ',');
export const errorText = (err: unknown) => {
  const text = err instanceof Error ? err.message : String(err);
  const detail = text.split(' — ').slice(1).join(' — ');
  try { return JSON.parse(detail).error || detail || text; } catch { return detail || text; }
};

export const insumosApi = {
  painel: () => vpsClient.get<{ insumos: Insumo[]; config: InsumosConfig; padroesCategoria: PadraoCategoria[] }>('/admin/insumos'),
  criar: (body: Record<string, unknown>) => vpsClient.post<{ ok: boolean; id: number }>('/admin/insumos', body),
  salvar: (id: number, body: Record<string, unknown>) => vpsClient.put<{ ok: boolean }>(`/admin/insumos/${id}`, body),
  entrada: (id: number, quantidade: number) => vpsClient.post<{ ok: boolean }>(`/admin/insumos/${id}/estoque`, { quantidade }),
  config: (body: Record<string, unknown>) => vpsClient.put<{ ok: boolean; config: InsumosConfig }>('/admin/insumos-config', body),
  envio: (productId: string) => vpsClient.get<EnvioProduto>(`/admin/insumos/envio/${encodeURIComponent(productId)}`),
  salvarEnvio: (body: Record<string, unknown>) => vpsClient.put<{ ok: boolean; padraoCategoria: string | null }>('/admin/insumos/envio', body),
  divergentes: (categoriaId: string) => vpsClient.get<{ produtos: { id: string; name: string; sku: string }[] }>(`/admin/insumos/categoria/${encodeURIComponent(categoriaId)}/divergentes`),
  aplicarATodos: (categoriaId: string, produtos: string[]) => vpsClient.post<{ ok: boolean; aplicados: number }>('/admin/insumos/categoria/aplicar', { categoriaId, produtos, confirmar: true }),
};
