
/**
 * BRAND TYPES
 * Interface definitions for Brand entity
 * 
 * ANTIGRAVITY PROTOCOL:
 * - Follows same pattern as Category types
 * - Includes active flag for soft delete
 * - Prepared for future logo upload
 */

export interface Brand {
    id: string;
    name: string;
    slug: string;
    active: boolean;
    logo_url?: string;
    warranty_days: number;
    /** brand-warranty-phone-v1: garantia para celulares e tablets (null = usa warranty_days). */
    warranty_days_phone?: number | null;
    created: string;
    updated: string;
}

export interface BrandInput {
    name: string;
    active?: boolean;
    logo_url?: string;
    warranty_days?: number;
    /** brand-warranty-phone-v1: vazio/null = celulares e tablets usam a garantia padrão. */
    warranty_days_phone?: number | null;
}
