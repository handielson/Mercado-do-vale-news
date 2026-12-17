/**
 * VPS API Service — Mercado do Vale
 * Leitura: catálogo público via MySQL na VPS (com timeout e fallback silencioso).
 * Escrita: mutações autenticadas com sessão atual e X-Sync-Key.
 */

import { buildAuthHeaders } from './authSession';
import { isLocalCatalogPreviewRuntime } from './localCatalogPreview';
import { CATALOG_TITLE_UPDATED_EVENT } from './catalogTitle.js';
import { buildVpsUrl, getVpsSyncHeaders } from './vpsProxyBase';
import type { ShippingPriceRange, ShippingPriceRangeInput, ShippingZone, ShippingZoneInput } from '../types/shipping';

const TIMEOUT_MS = 15000; // Increased to 15s to support full catalog downloads
const PUBLIC_STOREFRONT_TIMEOUT_MS = 3500;
// vitrine-lista-timeout-v1 (dono 17/12/2026: "caiu as pesquisas e não encontra mais nada filtrando"): a lista de produtos pesa 1–12 MB e
// levou 3–7 s com a VPS ocupada; com 3,5 s o front desistia e mostrava a loja vazia. Só a lista ganha mais tempo.
const PUBLIC_PRODUCT_LIST_TIMEOUT_MS = 15000;
const WRITE_TIMEOUT_MS = 15000;
const CACHE_DURATION = 60 * 1000; // 1 min (reduzido de 5min para evitar UI stale)
const VIDEO_CHECK_CACHE_DURATION = 5 * 60 * 1000;

function proxyUrl(path: string, method: string = 'GET'): string {
  return buildVpsUrl(path, { method });
}

function forcedProxyUrl(path: string): string {
  const env = (import.meta as any).env ?? {};
  const isProductionMode = env.MODE === 'production';
  const proxyBase = !isProductionMode && env.DEV ? '/vps-proxy' : '/api/vps-proxy';
  return `${proxyBase}?path=${encodeURIComponent(path)}`;
}

function summarizeBody(text: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  return trimmed.length > 500 ? `${trimmed.slice(0, 500)}...` : trimmed;
}

function logReadFailure(path: string, url: string, detail: Record<string, unknown>): void {
  console.error('[vpsApiService.fetchSafe] GET failed', {
    path,
    url,
    ...detail,
  });
}

function isPublicStorefrontRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  return !/^\/(?:admin|pdv|auth|login)(?:\/|$)/.test(window.location.pathname);
}

function isPublicCatalogRead(path: string): boolean {
  return (
    path.startsWith('/products') ||
    path.startsWith('/categories') ||
    path.startsWith('/catalog-settings') ||
    path.startsWith('/catalog/metadata') ||
    path.startsWith('/shipping/') ||
    path.startsWith('/public/')
  );
}

function getReadTimeoutMs(path: string): number {
  if (isPublicStorefrontRuntime() && /^\/products(\?|$)/.test(path)) return PUBLIC_PRODUCT_LIST_TIMEOUT_MS;
  return isPublicStorefrontRuntime() && isPublicCatalogRead(path)
    ? PUBLIC_STOREFRONT_TIMEOUT_MS
    : TIMEOUT_MS;
}

interface CacheEntry<T> {
  data: T;
  timestamp: number;
}

export type VpsMutationResult = {
  ok: boolean;
  id?: string;
  method?: string;
  path?: string;
  status?: number;
  statusText?: string;
  responseText?: string;
  responseJson?: unknown;
  error?: string;
};

export interface FieldPreset {
  id: string;
  name: string;
  description?: string;
  config: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface FieldPresetInput {
  name: string;
  description?: string;
  config: Record<string, string>;
}

export interface PdpSectionHeader {
  id: string;
  phrase: string;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
}

export interface PdpSectionHeaderInput {
  phrase: string;
  sort_order?: number;
}

class VpsApiService {
  private cache = new Map<string, CacheEntry<unknown>>();
  private videoCheckCache = new Map<string, CacheEntry<{ exists: boolean; url?: string } | null>>();
  private videoCheckInFlight = new Map<string, Promise<{ exists: boolean; url?: string } | null>>();

  private async authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    return buildAuthHeaders({
      ...getVpsSyncHeaders(),
      ...extra,
    });
  }

  private isCached<T>(key: string): T | null {
    const entry = this.cache.get(key) as CacheEntry<T> | undefined;
    if (!entry) return null;
    if (Date.now() - entry.timestamp > CACHE_DURATION) {
      this.cache.delete(key);
      return null;
    }
    return entry.data;
  }

  private setCache<T>(key: string, data: T): void {
    this.cache.set(key, { data, timestamp: Date.now() });
  }

  private async fetchJsonWithDiagnostics<T>(
    path: string,
    url: string,
    headers: Record<string, string>,
    signal: AbortSignal,
    cache: RequestCache,
  ): Promise<{ ok: true; data: T } | { ok: false; status?: number; statusText?: string; body?: string; error?: string }> {
    try {
      const res = await fetch(url, {
        signal,
        headers,
        cache,
      });

      if (!res.ok) {
        const body = summarizeBody(await res.text().catch(() => ''));
        return {
          ok: false,
          status: res.status,
          statusText: res.statusText,
          body,
        };
      }

      return {
        ok: true,
        data: await res.json() as T,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error || 'Erro desconhecido'),
      };
    }
  }

  private async fetchSafe<T>(path: string, noCache = false, options: { preferProxy?: boolean; proxyOnly?: boolean } = {}): Promise<T | null> {
    const headers = await this.authHeaders({ Accept: 'application/json' });
    // A private response must never enter the anonymous in-memory cache.
    const authenticated = Boolean(headers.Authorization || headers['x-sync-key'] || headers['X-Sync-Key']);
    noCache = noCache || (authenticated && (path.startsWith('/products') || path.startsWith('/storefronts/')));
    if (!noCache) {
      const cached = this.isCached<T>(path);
      if (cached !== null) return cached;
    }

    const separator = path.includes('?') ? '&' : '?';
    const fullPath = noCache ? `${path}${separator}_t=${Date.now()}` : path;
    const cacheMode: RequestCache = noCache ? 'no-store' : 'default';
    const timeoutMs = getReadTimeoutMs(path);
    const primaryUrl = proxyUrl(fullPath, 'GET');
    const fallbackUrl = forcedProxyUrl(fullPath);
    const preferProxy = Boolean(options.preferProxy);
    const proxyOnly = Boolean(options.proxyOnly);
    const urls = proxyOnly
      ? [fallbackUrl]
      : preferProxy
      ? (primaryUrl === fallbackUrl ? [primaryUrl] : [fallbackUrl, primaryUrl])
      : (primaryUrl === fallbackUrl ? [primaryUrl] : [primaryUrl, fallbackUrl]);
    const failures: Array<Record<string, unknown>> = [];

    for (const url of urls) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const result = await this.fetchJsonWithDiagnostics<T>(
        path,
        url,
        headers,
        controller.signal,
        cacheMode,
      ).finally(() => {
        clearTimeout(timer);
      });

      if (result.ok) {
        const data = result.data;
        if (!noCache) {
          this.setCache<T>(path, data);
        }
        return data;
      }

      const failure = {
        url,
        ...result,
        ok: undefined,
      };
      failures.push(failure);
      logReadFailure(path, url, failure);
    }

    return null;
  }

  private async writeSafe(method: 'POST' | 'PUT' | 'DELETE' | 'PATCH', path: string, body?: unknown): Promise<boolean> {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), WRITE_TIMEOUT_MS);
      const hasBody = body != null;
      const res = await fetch(proxyUrl(path, method), {
        method,
        signal: controller.signal,
        headers: await this.authHeaders({
          ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
          Accept: 'application/json',
        }),
        body: hasBody ? JSON.stringify(body) : undefined,
      });
      clearTimeout(timer);
      if (!res.ok) {
        const errorText = await res.text().catch(() => '');
        throw new Error(`[VPS ${method} ${path}] ${res.status} ${errorText}`.trim());
      }
      if (path === '/products/batch') {
        const result = await res.json();
        if (result.errors?.length || result.ok === false) return false;
      }
      return true;
    } catch (error) {
      console.error('[vpsApiService.writeSafe] erro:', error);
      return false;
    }
  }

  invalidateProductCache() {
    [...this.cache.keys()].filter(k => k.startsWith('/products')).forEach(k => this.cache.delete(k));
  }

  private async parseMutationResponse(res: Response, method: string, path: string): Promise<VpsMutationResult> {
    const responseText = await res.text().catch(() => '');
    let responseJson: unknown;
    if (responseText) {
      try {
        responseJson = JSON.parse(responseText);
      } catch {
        responseJson = undefined;
      }
    }

    const jsonObject = responseJson && typeof responseJson === 'object' && !Array.isArray(responseJson)
      ? responseJson as Record<string, any>
      : null;

    return {
      ...(jsonObject || {}),
      ok: res.ok && jsonObject?.ok !== false,
      method,
      path,
      status: res.status,
      statusText: res.statusText,
      responseText,
      responseJson,
      error: jsonObject?.error || jsonObject?.message || (!res.ok ? `HTTP ${res.status} ${res.statusText}`.trim() : undefined),
    };
  }

  private mutationExceptionResult(method: string, path: string, error: unknown): VpsMutationResult {
    const message = error instanceof Error ? error.message : String(error || 'Erro desconhecido');
    return {
      ok: false,
      method,
      path,
      error: message,
    };
  }

  // ── Categories ─────────────────────────────────────────────────────────



  // ── brand-order-v1: ordem única das marcas nas listas para clientes ───
  async getBrandOrder(): Promise<{ marcas: string[]; padrao: string[] } | null> {
    try {
      const res = await fetch(proxyUrl('/public/brand-order'), { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(WRITE_TIMEOUT_MS) });
      return res.ok ? await res.json() : null;
    } catch { return null; }
  }

  async saveBrandOrder(marcas: string[]): Promise<{ ok: boolean; marcas?: string[]; error?: string }> {
    try {
      const res = await fetch(proxyUrl('/admin/brand-order', 'PUT'), {
        method: 'PUT',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify({ marcas }),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      const j = await res.json().catch(() => ({}));
      return res.ok ? { ok: true, marcas: j.marcas } : { ok: false, error: j.error || `erro ${res.status}` };
    } catch (e: any) { return { ok: false, error: e?.message || 'falha de rede' }; }
  }

  // ── Field Presets ──────────────────────────────────────────────────────

  async getFieldPresets(): Promise<FieldPreset[] | null> {
    return this.fetchSafe<FieldPreset[]>('/field-presets');
  }

  async createFieldPreset(data: FieldPresetInput): Promise<FieldPreset | null> {
    try {
      const res = await fetch(proxyUrl('/field-presets', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch { return null; }
  }

  async updateFieldPreset(id: string, data: FieldPresetInput): Promise<boolean> {
    try {
      const res = await fetch(proxyUrl(`/field-presets/${id}`, 'PUT'), {
        method: 'PUT',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      return res.ok;
    } catch { return false; }
  }

  async deleteFieldPreset(id: string): Promise<boolean> {
    try {
      const res = await fetch(proxyUrl(`/field-presets/${id}`, 'DELETE'), {
        method: 'DELETE',
        headers: await this.authHeaders(),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      return res.ok;
    } catch { return false; }
  }

  // ── PDP Section Headers ────────────────────────────────────────────────

  async getPdpSectionHeaders(): Promise<PdpSectionHeader[] | null> {
    return this.fetchSafe<PdpSectionHeader[]>('/pdp-section-headers');
  }

  async createPdpSectionHeader(data: PdpSectionHeaderInput): Promise<PdpSectionHeader | { error: string } | null> {
    try {
      const res = await fetch(proxyUrl('/pdp-section-headers', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { error: json.error || `Erro ${res.status}` };
      return json;
    } catch (err: any) { return { error: err?.message || 'Erro de rede' }; }
  }

  async updatePdpSectionHeader(id: string, data: Partial<PdpSectionHeaderInput>): Promise<{ ok: true } | { error: string }> {
    try {
      const res = await fetch(proxyUrl(`/pdp-section-headers/${id}`, 'PUT'), {
        method: 'PUT',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { error: json.error || `Erro ${res.status}` };
      return { ok: true };
    } catch (err: any) { return { error: err?.message || 'Erro de rede' }; }
  }

  async deletePdpSectionHeader(id: string): Promise<boolean> {
    try {
      const res = await fetch(proxyUrl(`/pdp-section-headers/${id}`, 'DELETE'), {
        method: 'DELETE',
        headers: await this.authHeaders(),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      return res.ok;
    } catch { return false; }
  }

  // ── READ ──────────────────────────────────────────────────────────────

  async getCategories(noCache = false): Promise<any[] | null> {
    return this.fetchSafe<any[]>('/categories', noCache);
  }

  async getCategoryCounts(): Promise<{ category_id: string; count: number; in_stock_count: number }[] | null> {
    return this.fetchSafe<{ category_id: string; count: number; in_stock_count: number }[]>('/products/category-counts');
  }


  async getProducts(params?: { category?: string; status?: string; limit?: number; offset?: number; search?: string; compact?: boolean; vitrine?: boolean; includeModelSpecs?: boolean; noCache?: boolean; preferProxy?: boolean; proxyOnly?: boolean; parent_id?: string; sku?: string; ean?: string; model_id?: string; bling_id?: string; favoritesOnly?: boolean; customerId?: string }): Promise<any[] | null> {
    const qs = new URLSearchParams();
    if (params?.category)  qs.set('category',  params.category);
    if (params?.status)    qs.set('status',     params.status);
    if (params?.limit)     qs.set('limit',      String(params.limit));
    if (params?.offset)    qs.set('offset',     String(params.offset));
    if (params?.search)    qs.set('search',     params.search);
    if (params?.compact)   qs.set('compact',    'true');
    if (params?.vitrine)   qs.set('vitrine',    '1'); // vitrine-leve-v1: a loja não usa catalog_description na lista
    if (params?.includeModelSpecs) qs.set('include_model_specs', 'true');
    if (params?.parent_id) qs.set('parent_id',  params.parent_id);
    if (params?.sku)       qs.set('sku',         params.sku);
    if (params?.ean)       qs.set('ean',         params.ean);
    if (params?.model_id)  qs.set('model_id',    params.model_id);
    if (params?.bling_id)  qs.set('bling_id',    params.bling_id);
    if (params?.favoritesOnly) qs.set('favoritesOnly', 'true');
    if (params?.customerId) qs.set('customerId', params.customerId);
    if (params?.noCache)   qs.set('_t',          String(Date.now()));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    // [DEBUG] Explicit log for search requests
    if (params?.search) {
      console.log(`[vpsApiService] getProducts sending search query: "${query}"`);
    }

    const result = await this.fetchSafe<any[]>(`/products${query}`, params?.noCache, {
      preferProxy: params?.preferProxy,
      proxyOnly: params?.proxyOnly,
    });
    
    if (params?.search) {
      console.log(`[vpsApiService] getProducts returned ${result ? result.length : 0} items for search: "${params.search}"`);
    }

    return result;
  }

  async searchPdvProducts(search: string, limit: number = 50): Promise<Array<{ product: any; available_units: any[]; has_unit_history?: boolean }> | null> {
    const qs = new URLSearchParams();
    qs.set('search', search);
    qs.set('limit', String(limit));
    return this.fetchSafe<Array<{ product: any; available_units: any[]; has_unit_history?: boolean }>>(`/pdv/product-search?${qs.toString()}`, true);
  }

  /** Atualiza o array de imagens de um produto pelo SKU (image bank sync).
   * Retorna o número de linhas afetadas. 0 = produto ainda não existe no MySQL VPS. */
  async updateProductImagesBySku(sku: string, images: string[]): Promise<number> {
    try {
      const res = await fetch(proxyUrl('/products/images', 'PATCH'), {
        method: 'PATCH',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ sku, images }),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      this.invalidateProductCache();
      if (!res.ok) return 0;
      const json = await res.json() as { ok: boolean; affectedRows?: number };
      return json.affectedRows ?? 0;
    } catch (err) {
      console.warn('[vpsApiService] updateProductImagesBySku error:', err);
      return 0;
    }
  }


  async getProductById(id: string, noCache = false): Promise<any | null> {
    return this.fetchSafe<any>(`/products/${id}`, noCache);
  }

  async getProductBySlug(slug: string): Promise<any | null> {
    return this.fetchSafe<any>(`/products/by-slug/${encodeURIComponent(slug)}`, true);
  }

  async getProductByEan(ean: string): Promise<any[] | null> {
    return this.fetchSafe<any[]>(`/products/by-ean/${encodeURIComponent(ean)}`, true);
  }

  /** Busca múltiplos produtos por id em 1 round-trip (até 100 ids). */
  async getProductsByIds(ids: string[]): Promise<any[] | null> {
    if (!ids.length) return [];
    const idsParam = encodeURIComponent(ids.slice(0, 100).join(','));
    return this.fetchSafe<any[]>(`/products/by-ids?ids=${idsParam}`);
  }

  async getProductsByParentId(parentId: string): Promise<any[] | null> {
    return this.fetchSafe<any[]>(`/products?parent_id=${encodeURIComponent(parentId)}&status=all&limit=500`, true);
  }

  async updateProductVariationGroup(parentId: string, childIds: string[]): Promise<{ ok: boolean; updated: number }> {
    const uniqueChildIds = Array.from(new Set(childIds.filter(Boolean)));
    if (!parentId || uniqueChildIds.length < 2) return { ok: false, updated: 0 };
    this.invalidateProductCache();
    this.cache.delete(`/products/${parentId}`);
    try {
      const res = await fetch(proxyUrl('/products/variation-group', 'PATCH'), {
        method: 'PATCH',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ parent_id: parentId, child_ids: uniqueChildIds }),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return { ok: false, updated: 0 };
      return await res.json();
    } catch (err) {
      console.warn('[vpsApiService] updateProductVariationGroup error:', err);
      return { ok: false, updated: 0 };
    }
  }

  /** Cria ou upserta um produto na VPS MySQL */
  async createProduct(data: any): Promise<{ upserted: number; errors: any[]; resolved?: Array<{ requested_id: string | null; id: string; bling_id: number | null; matched_existing: boolean }> }> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl('/products/batch', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify([data]),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return { upserted: 0, errors: [{ error: res.statusText }] };
      return await res.json();
    } catch (err: any) {
      console.error('[vpsApiService] createProduct error:', err);
      return { upserted: 0, errors: [{ error: err.message }] };
    }
  }

  async getBrands(noCache = false): Promise<any[] | null> {
    return this.fetchSafe<any[]>('/brands', noCache);
  }

  async getCatalogSettings(): Promise<any | null> {
    return this.fetchSafe<any>('/catalog-settings');
  }

  async syncCatalogSettings(settings: any): Promise<boolean> {
    this.cache.delete('/catalog-settings');
    return this.writeSafe('PATCH', '/catalog-settings', settings);
  }

  async getCompanySettings(): Promise<any | null> {
    return this.fetchSafe<any>('/company-settings');
  }

  async getShippingSettings(): Promise<any | null> {
    return this.fetchSafe<any>('/shipping/settings');
  }

  async getShippingZones(): Promise<ShippingZone[] | null> {
    return this.fetchSafe<ShippingZone[]>('/shipping/zones', true);
  }

  async getShippingPriceRanges(zoneId: string): Promise<ShippingPriceRange[] | null> {
    return this.fetchSafe<ShippingPriceRange[]>(`/shipping/price-ranges?zone_id=${encodeURIComponent(zoneId)}`, true);
  }

  async checkVideoBySku(sku: string, options: { noCache?: boolean } = {}): Promise<{ exists: boolean; url?: string } | null> {
    if (!sku?.trim()) return null;
    const normalizedSku = sku.trim();
    const cached = options.noCache ? null : this.videoCheckCache.get(normalizedSku);
    if (cached && Date.now() - cached.timestamp <= VIDEO_CHECK_CACHE_DURATION) {
      return cached.data;
    }

    const inFlight = options.noCache ? null : this.videoCheckInFlight.get(normalizedSku);
    if (inFlight) return inFlight;

    const request = this.fetchSafe<{ exists: boolean; url?: string }>(
      `/check-video?sku=${encodeURIComponent(normalizedSku)}`,
      Boolean(options.noCache),
    ).then((result) => {
      this.videoCheckCache.set(normalizedSku, { data: result, timestamp: Date.now() });
      return result;
    }).finally(() => {
      this.videoCheckInFlight.delete(normalizedSku);
    });

    if (!options.noCache) {
      this.videoCheckInFlight.set(normalizedSku, request);
    }
    return request;
  }

  /** product-video-exists-v1: confere se um link do CDN de vídeos existe (HEAD com cache na API e aqui). */
  async checkVideoUrl(url: string): Promise<{ exists: boolean; url?: string } | null> {
    const clean = String(url || '').trim();
    if (!clean) return null;
    const key = `url:${clean}`;
    const cached = this.videoCheckCache.get(key);
    if (cached && Date.now() - cached.timestamp <= VIDEO_CHECK_CACHE_DURATION) return cached.data;
    const inFlight = this.videoCheckInFlight.get(key);
    if (inFlight) return inFlight;
    const request = this.fetchSafe<{ exists: boolean; url?: string }>(`/check-video-url?url=${encodeURIComponent(clean)}`)
      .then((result) => {
        if (result) this.videoCheckCache.set(key, { data: result, timestamp: Date.now() });
        return result;
      })
      .finally(() => { this.videoCheckInFlight.delete(key); });
    this.videoCheckInFlight.set(key, request);
    return request;
  }

  // ── Units (inventário serializado) ────────────────────────────────────

  async getUnits(filters: {
    product_id?: string;
    order_id?: string;
    sale_id?: string;
    status?: string;
    company_id?: string;
    ids?: string[];
  }): Promise<any[] | null> {
    const qs = new URLSearchParams();
    if (filters.product_id) qs.set('product_id', filters.product_id);
    if (filters.order_id) qs.set('order_id', filters.order_id);
    if (filters.sale_id) qs.set('sale_id', filters.sale_id);
    if (filters.company_id) qs.set('company_id', filters.company_id);
    if (filters.status) qs.set('status', filters.status);
    if (filters.ids?.length) qs.set('ids', filters.ids.join(','));
    return this.fetchSafe<any[]>(`/units?${qs.toString()}`, true);
  }

  async getUnitsByProduct(productId: string, status?: string): Promise<any[] | null> {
    const qs = new URLSearchParams({ product_id: productId });
    if (status) qs.set('status', status);
    return this.fetchSafe<any[]>(`/units?${qs.toString()}`, true);
  }

  async getUnitsByOrder(orderId: string): Promise<any[] | null> {
    return this.fetchSafe<any[]>(`/units?order_id=${encodeURIComponent(orderId)}`, true);
  }

  async getUnitsBySale(saleId: string): Promise<any[] | null> {
    return this.fetchSafe<any[]>(`/units?sale_id=${encodeURIComponent(saleId)}`, true);
  }

  async getUnitByIdentifier(identifier: string): Promise<any[] | null> {
    return this.fetchSafe<any[]>(`/units/by-identifier/${encodeURIComponent(identifier)}`, true);
  }

  async createUnit(data: any): Promise<any | null> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl('/units', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.error('[vpsApiService] createUnit error:', err);
      return null;
    }
  }

  async createUnitsBatch(items: any[]): Promise<{ inserted: number; errors: any[] }> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl('/units/batch', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(items),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return { inserted: 0, errors: [{ error: res.statusText }] };
      return await res.json();
    } catch (err: any) {
      console.error('[vpsApiService] createUnitsBatch error:', err);
      return { inserted: 0, errors: [{ error: err.message }] };
    }
  }

  async updateUnit(id: string, data: any): Promise<any | null> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl(`/units/${id}`, 'PUT'), {
        method: 'PUT',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.error('[vpsApiService] updateUnit error:', err);
      return null;
    }
  }

  async deleteUnit(id: string): Promise<boolean> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl(`/units/${id}`, 'DELETE'), {
        method: 'DELETE',
        headers: await this.authHeaders(),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      return res.ok;
    } catch { return false; }
  }

  // ── WRITE ─────────────────────────────────────────────────────────────

  async createCombo(payload: unknown): Promise<VpsMutationResult> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl('/combos', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(payload)
      });
      return this.parseMutationResponse(res, 'POST', '/combos');
    } catch (error) { return this.mutationExceptionResult('POST', '/combos', error); }
  }

  async updateCombo(id: string, payload: unknown): Promise<VpsMutationResult> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl(`/combos/${id}`, 'PUT'), {
        method: 'PUT',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(payload)
      });
      return this.parseMutationResponse(res, 'PUT', `/combos/${id}`);
    } catch (error) { return this.mutationExceptionResult('PUT', `/combos/${id}`, error); }
  }

  async getComboChildren(id: string): Promise<any[] | null> {
    return this.fetchSafe<any[]>(`/products/${id}/combo`, true);
  }

  async getOffers(): Promise<any[]> {
    return this.fetchSafe<any[]>('/offers', true) || [];
  }

  async createOffer(payload: unknown): Promise<VpsMutationResult> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl('/offers', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(payload)
      });
      return this.parseMutationResponse(res, 'POST', '/offers');
    } catch (error) { return this.mutationExceptionResult('POST', '/offers', error); }
  }

  async updateOffer(id: string, payload: unknown): Promise<VpsMutationResult> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl(`/offers/${id}`, 'PUT'), {
        method: 'PUT',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(payload)
      });
      return this.parseMutationResponse(res, 'PUT', `/offers/${id}`);
    } catch (error) { return this.mutationExceptionResult('PUT', `/offers/${id}`, error); }
  }

  async getFavoritesRanking(limit: number = 100): Promise<any[]> {
    const res = await this.fetchSafe<any[]>(`/admin/reports/favorites-ranking?limit=${limit}`, false);
    return res || [];
  }

  async getCartsRanking(limit: number = 100): Promise<any[]> {
    const res = await this.fetchSafe<any[]>(`/admin/reports/carts-ranking?limit=${limit}`, false);
    return res || [];
  }

  async syncCart(customerId: string, items: {product_id: string, quantity: number}[]): Promise<{ok: boolean, synced?: number}> {
    try {
      const response = await fetch(proxyUrl('/cart/sync', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ customerId, items }),
      });
      if (!response.ok) return { ok: false };
      return await response.json();
    } catch {
      return { ok: false };
    }
  }

  async syncProducts(products: any[]): Promise<boolean> {
    if (!products?.length) return true;
    this.invalidateProductCache();

    const chunkSize = 1; // Limit back to 1 to prevent Fastify 413 Payload Too Large from base64 images
    let allOk = true;

    for (let i = 0; i < products.length; i += chunkSize) {
      const chunk = products.slice(i, i + chunkSize);
      const ok = await this.writeSafe('POST', '/products/batch', chunk);
      if (!ok) {
        allOk = false;
        console.warn(`[vpsApiService] Batch sync failed at chunk ${i / chunkSize}`);
      }
    }

    console.log(`[vpsApiService] syncProducts(${products.length}) → ${allOk ? 'OK' : 'FAIL (Partial)'}`);
    return allOk;
  }

  /** Envia apenas preço + estoque (sem imagens) em lotes de 50 — evita 413 e é muito mais rápido */
  async bulkSyncPricesStock(products: any[]): Promise<{ ok: boolean; sent: number }> {
    if (!products?.length) return { ok: true, sent: 0 };
    this.invalidateProductCache();

    const CHUNK = 50;
    let sent = 0;
    let allOk = true;

    for (let i = 0; i < products.length; i += CHUNK) {
      const chunk = products.slice(i, i + CHUNK);
      try {
        const res = await fetch(proxyUrl('/products/prices-stock', 'PATCH'), {
          method: 'PATCH',
          headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(chunk),
          signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
        });
        if (res.ok) {
          const result = await res.json();
          const failed = result.ok === false || result.errors?.length > 0 || result.skipped > 0
            || result.locationSync?.some((sync: { ok: boolean }) => !sync.ok);
          if (failed) {
            allOk = false;
            console.warn('[vpsApiService] Sincronização parcial de preços/estoque:', result.errors);
          } else {
            sent += chunk.length;
          }
        } else {
          allOk = false;
          console.warn(`[vpsApiService] bulkSyncPricesStock chunk ${i / CHUNK} → HTTP ${res.status}`);
        }
      } catch (err) {
        allOk = false;
        console.warn('[vpsApiService] bulkSyncPricesStock error:', err);
      }
    }

    return { ok: allOk, sent };
  }

  async bulkUpdateCategory(ids: string[], category_id: string, specs?: Record<string, any>): Promise<{ ok: boolean; updated: number }> {
    this.invalidateProductCache();
    try {
      const res = await fetch(proxyUrl('/products/bulk-category', 'PATCH'), {
        method: 'PATCH',
        headers: await this.authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ ids, category_id, specs }),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return { ok: false, updated: 0 };
      return await res.json();
    } catch (err) {
      console.warn('[vpsApiService] bulkUpdateCategory error:', err);
      return { ok: false, updated: 0 };
    }
  }

  async updateProduct(id: string, data: any): Promise<boolean> {
    this.cache.delete(`/products/${id}`);
    this.invalidateProductCache();
    return this.writeSafe('PUT', `/products/${id}`, data);
  }

  async updateProductMedia(id: string, media: { images: string[]; video_url: string | null }): Promise<boolean> {
    this.cache.delete(`/products/${id}`);
    this.invalidateProductCache();
    const local = isLocalCatalogPreviewRuntime();
    // The production PUT is a full product replacement. Media must use the existing partial PATCH.
    return this.writeSafe(local ? 'PUT' : 'PATCH', local ? `/products/${id}` : `/table-data/products/${encodeURIComponent(id)}?pk=id`, {
      ...media, image_url: media.images[0] || null,
    });
  }

  async updateProductSeo(id: string, exclude_from_seo: boolean): Promise<boolean> {
    this.cache.delete(`/products/${id}`);
    this.invalidateProductCache();
    return this.writeSafe('PATCH', `/products/${id}/seo`, { exclude_from_seo });
  }

  async updateProductCatalogTitle(id: string, complement: string): Promise<boolean> {
    const ok = await this.writeSafe('PATCH', `/products/${id}/catalog-title`, { complement });
    if (ok) {
      this.invalidateProductCache();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CATALOG_TITLE_UPDATED_EVENT, { detail: { id, complement: complement.trim() } }));
      }
    }
    return ok;
  }

  async updateProductCatalogVisibility(id: string, hide_from_catalog: boolean): Promise<boolean> {
    this.cache.delete(`/products/${id}`);
    this.invalidateProductCache();
    return this.writeSafe('PATCH', `/products/${id}/catalog-visibility`, { hide_from_catalog });
  }

  /**
   * Atualiza campos fiscais do produto na VPS (fonte primária).
   * ncm: código NCM (8 dígitos, ex: "85176262")
   * cest: código CEST (7 dígitos, ex: "2100300")
   * origin: origem da mercadoria (ex: "0" = Nacional)
   * inmetro_certificate: número do certificado Inmetro (ex: "011/2024")
   *   → salvo em specs.inmetro_certificate (JSON flexível, sem schema migration)
   */
  async updateProductFiscal(
    id: string,
    data: { ncm?: string; cest?: string; origin?: string; inmetro_certificate?: string; specs?: Record<string, any> }
  ): Promise<boolean> {
    this.cache.delete(`/products/${id}`);
    this.invalidateProductCache();
    // Build payload
    const payload: Record<string, any> = {};
    if (data.ncm !== undefined)                   payload.ncm = data.ncm;
    if (data.cest !== undefined)                  payload.cest = data.cest;
    if (data.origin !== undefined)                payload.origin = data.origin;
    if (data.inmetro_certificate !== undefined)   payload.specs = { ...(data.specs ?? {}), inmetro_certificate: data.inmetro_certificate };
    return this.writeSafe('PATCH', `/products/${id}/fiscal`, payload);
  }


  async deleteProduct(id: string): Promise<boolean> {
    this.invalidateProductCache();
    return this.writeSafe('DELETE', `/products/${id}`);
  }

  async syncBrand(brand: any): Promise<boolean> {
    this.cache.delete('/brands');
    return this.writeSafe('POST', '/brands', brand);
  }

  async updateBrand(id: string, data: any): Promise<boolean> {
    this.cache.delete('/brands');
    return this.writeSafe('PUT', `/brands/${id}`, data);
  }

  async deleteBrand(id: string): Promise<boolean> {
    this.cache.delete('/brands');
    return this.writeSafe('DELETE', `/brands/${id}`);
  }

  // --- CATEGORIES SYNC ---

  async syncCategory(category: any): Promise<boolean> {
    this.cache.delete('/categories');
    return this.writeSafe('POST', '/categories', category);
  }

  async updateCategory(id: string, data: any): Promise<boolean> {
    this.cache.delete('/categories');
    return this.writeSafe('PUT', `/categories/${id}`, data);
  }

  async deleteCategory(id: string): Promise<boolean> {
    this.cache.delete('/categories');
    return this.writeSafe('DELETE', `/categories/${id}`);
  }

  async syncShippingSettings(settings: any): Promise<boolean> {
    this.cache.delete('/shipping/settings');
    return this.writeSafe('PATCH', '/shipping/settings', settings);
  }

  async createShippingZone(data: ShippingZoneInput): Promise<ShippingZone | null> {
    this.cache.delete('/shipping/zones');
    try {
      const res = await fetch(proxyUrl('/shipping/zones', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const json = await res.json() as { id?: string };
      return { ...data, id: json.id || '', created_at: new Date().toISOString() } as ShippingZone;
    } catch {
      return null;
    }
  }

  async updateShippingZone(id: string, data: ShippingZoneInput): Promise<ShippingZone | null> {
    this.cache.delete('/shipping/zones');
    const ok = await this.writeSafe('PATCH', `/shipping/zones/${id}`, data);
    return ok ? { ...data, id } as ShippingZone : null;
  }

  async deleteShippingZone(id: string): Promise<boolean> {
    this.cache.delete('/shipping/zones');
    return this.writeSafe('DELETE', `/shipping/zones/${id}`);
  }

  async createShippingPriceRange(data: ShippingPriceRangeInput): Promise<ShippingPriceRange | null> {
    this.cache.delete('/shipping/zones');
    this.cache.delete(`/shipping/price-ranges?zone_id=${encodeURIComponent(data.zone_id)}`);
    try {
      const res = await fetch(proxyUrl('/shipping/price-ranges', 'POST'), {
        method: 'POST',
        headers: await this.authHeaders({ 'Content-Type': 'application/json', Accept: 'application/json' }),
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(WRITE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const json = await res.json() as { id?: string };
      return { ...data, id: json.id || '' } as ShippingPriceRange;
    } catch {
      return null;
    }
  }

  async updateShippingPriceRange(id: string, data: ShippingPriceRangeInput): Promise<ShippingPriceRange | null> {
    this.cache.delete('/shipping/zones');
    this.cache.delete(`/shipping/price-ranges?zone_id=${encodeURIComponent(data.zone_id)}`);
    const ok = await this.writeSafe('PATCH', `/shipping/price-ranges/${id}`, data);
    return ok ? { ...data, id } as ShippingPriceRange : null;
  }

  async deleteShippingPriceRange(id: string): Promise<boolean> {
    this.cache.delete('/shipping/zones');
    return this.writeSafe('DELETE', `/shipping/price-ranges/${id}`);
  }

  clearCache(): void {
    this.cache.clear();
  }

  // --- PRODUCT CATEGORIES (multi-categoria) ---

  async getProductsByCategory(categoryId: string, page = 1, limit = 20): Promise<{
    items: Array<{
      id: string; name: string; sku: string; brand: string;
      category_id: string; status: string; price_retail: number;
      stock_quantity: number; thumbnail: string | null; is_primary_category: boolean;
    }>;
    total: number; page: number; limit: number; hasMore: boolean;
  }> {
    const path = `/products/by-category/${categoryId}?page=${page}&limit=${limit}`;
    const result = await this.fetchSafe<{
      items: any[]; total: number; page: number; limit: number; hasMore: boolean;
    }>(path, true); // noCache=true para dados administrativos
    if (!result) throw new Error('Falha ao carregar produtos da categoria');
    return result;
  }

  async addProductCategory(productId: string, categoryId: string): Promise<boolean> {
    return this.writeSafe('POST', '/product-categories', { product_id: productId, category_id: categoryId });
  }

  async removeProductCategory(productId: string, categoryId: string): Promise<boolean> {
    return this.writeSafe('DELETE', `/product-categories/${productId}/${categoryId}`);
  }

  async moveProductCategory(productId: string, categoryId: string): Promise<boolean> {
    // Atualiza categoria principal e remove da tabela extra automaticamente
    return this.writeSafe('PATCH', `/products/${productId}/category`, { category_id: categoryId });
  }
}

export const vpsApiService = new VpsApiService();
