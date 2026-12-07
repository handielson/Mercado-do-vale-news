// product-archive-v1: Arquivar/Desarquivar produto (rotas de admin na API).
import { vpsClient } from './vpsClient';

export interface ProductArchiveHistoryRow { from_status: string | null; to_status: string; reason: string | null; actor_name: string | null; created_at: string }
export interface ProductArchiveState { status: string; archived: boolean; can_archive: boolean; blockers: string[]; history: ProductArchiveHistoryRow[] }

export function getProductArchiveState(productId: string) {
    return vpsClient.get<ProductArchiveState>(`/admin/products/${encodeURIComponent(productId)}/archive`);
}

export function archiveProduct(productId: string, reason: string) {
    return vpsClient.post<{ id: string; status: string }>(`/admin/products/${encodeURIComponent(productId)}/archive`, { reason });
}

export function unarchiveProduct(productId: string, reason: string) {
    return vpsClient.post<{ id: string; status: string }>(`/admin/products/${encodeURIComponent(productId)}/unarchive`, { reason });
}
