// brand-warranty-phone-v1 (08/12/2026): um lugar só no front para a garantia do produto.
// Garantia da marca: celulares/tablets usam brands.warranty_days_phone quando preenchida; o resto usa warranty_days.
// A regra pura (sem rede) fica em utils/brandWarranty.mjs, igual à do servidor (services/brandWarranty.cjs).
import { brandWarrantyDays } from '../utils/brandWarranty.mjs';
import { brandService } from './brands';
import { categoryService } from './categories';
import { warrantyTemplateService } from './warrantyTemplates';

type BrandLike = { id?: string; name?: string; warranty_days?: number | null; warranty_days_phone?: number | null };

/** Marca do produto pelo nome (sem diferença de maiúscula) ou pelo id. */
export function findBrand<T extends BrandLike>(brands: T[] | null | undefined, brandRef: unknown): T | null {
    const ref = String(brandRef || '').trim();
    if (!ref || !Array.isArray(brands)) return null;
    const lower = ref.toLowerCase();
    return brands.find(b => String(b.name || '').toLowerCase() === lower) || brands.find(b => String(b.id) === ref) || null;
}

async function categoryOf(categoryId: unknown) {
    const id = String(categoryId || '').trim();
    if (!id) return null;
    try { return await categoryService.getById(id); } catch { return null; }
}

/** Dias da garantia da marca para um produto (a categoria decide celular/tablet x padrão). */
export async function brandWarrantyDaysForProduct(brand: BrandLike | null | undefined, categoryId: unknown): Promise<number | null> {
    if (!brand) return null;
    const category = brand.warranty_days_phone ? await categoryOf(categoryId) : null;
    return brandWarrantyDays(brand, category?.name);
}

/**
 * Termo de garantia (PDV, detalhes da venda, ficha do cliente): mesma ordem de antes
 * (modelo de garantia diferenciada → marca → categoria → 90), agora com a garantia de celular da marca.
 */
export async function resolveSaleItemWarrantyDays(
    item: { warrantyType?: string | null; warrantyTemplateId?: string | null; brand?: unknown; categoryId?: unknown },
    brands: BrandLike[],
): Promise<number> {
    if (item.warrantyType === 'custom' && item.warrantyTemplateId) {
        const template = await warrantyTemplateService.getById(item.warrantyTemplateId);
        if (template?.duration_days) return template.duration_days;
    }
    const days = await brandWarrantyDaysForProduct(findBrand(brands, item.brand), item.categoryId);
    if (days) return days;
    const category = await categoryOf(item.categoryId);
    if (category?.warranty_days) return category.warranty_days;
    return 90;
}

/**
 * Garantia mostrada ao cliente (site, carrinho, detalhes do produto): segue o warranty_type do produto.
 * Sem tipo = marca (padrão do cadastro). Devolve null se não achar.
 */
export async function resolveProductWarrantyDays(
    product: { warranty_type?: string | null; warranty_template_id?: string | null; brand?: unknown; category_id?: unknown } | null | undefined,
    options: { brands?: BrandLike[] } = {},
): Promise<number | null> {
    if (!product) return null;
    const type = product.warranty_type || 'brand';
    if (type === 'custom') {
        if (!product.warranty_template_id) return null;
        const template = await warrantyTemplateService.getById(product.warranty_template_id);
        return template?.duration_days || null;
    }
    if (type === 'category') {
        const category = await categoryOf(product.category_id);
        return category?.warranty_days || null;
    }
    const brands = options.brands || await brandService.list();
    return (await brandWarrantyDaysForProduct(findBrand(brands, product.brand), product.category_id)) || null;
}
