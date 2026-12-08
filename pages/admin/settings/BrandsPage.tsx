
import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Plus, Pencil, Trash2, Search, X } from 'lucide-react';
import { Brand } from '../../../types/brand';
import { brandService } from '../../../services/brands';
import { BrandModal } from '../../../components/settings/BrandModal';
import { NextStepBanner } from '../../../components/ui/NextStepBanner';
import { brandWarrantyLabel, filterBrands } from '../../../utils/brandWarranty.mjs';

/**
 * Brands Management Page
 * CRUD interface for managing brands
 * 
 * ANTIGRAVITY PROTOCOL:
 * - Follows CategorySettings pattern
 * - Table with edit/delete actions
 * - Active/Inactive status badges
 */
export function BrandsPage() {
    const [brands, setBrands] = useState<Brand[]>([]);
    const [loading, setLoading] = useState(true);
    const [modalOpen, setModalOpen] = useState(false);
    const [editingBrand, setEditingBrand] = useState<Brand | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    // brands-search-v1: busca por nome ou slug, sem acento e sem maiúscula, na hora
    const [search, setSearch] = useState('');
    const visibleBrands = useMemo(() => filterBrands(brands, search) as Brand[], [brands, search]);

    const loadBrands = async () => {
        try {
            const data = await brandService.list({ noCache: true });
            setBrands(data);
        } catch (error) {
            console.error('Error loading brands:', error);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        loadBrands();
    }, []);

    const handleAdd = () => {
        setEditingBrand(null);
        setModalOpen(true);
    };

    const handleEdit = (brand: Brand) => {
        setEditingBrand(brand);
        setModalOpen(true);
    };

    const handleDelete = async (brand: Brand) => {
        if (!confirm(`Tem certeza que deseja excluir a marca "${brand.name}"?`)) {
            return;
        }

        setDeleteError(null);
        try {
            await brandService.delete(brand.id);
            await loadBrands();
        } catch (error) {
            console.error('Error deleting brand:', error);
            const msg = error instanceof Error ? error.message : 'Erro desconhecido';
            if (msg.includes('not-null') || msg.includes('foreign key') || msg.includes('violates')) {
                setDeleteError(`Não é possível excluir "${brand.name}" pois ela possui modelos ou produtos vinculados. Remova os vínculos primeiro.`);
            } else {
                setDeleteError(`Erro ao excluir marca: ${msg}`);
            }
        }
    };

    const handleSave = async () => {
        await loadBrands();
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-96">
                <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
            </div>
        );
    }

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-4">
                    <div className="p-3 bg-blue-100 text-blue-600 rounded-xl">
                        <BadgeCheck size={32} />
                    </div>
                    <div>
                        <h1 className="text-2xl font-bold text-slate-800">Gestão de Marcas</h1>
                        <p className="text-slate-500">Gerencie as marcas disponíveis no sistema</p>
                    </div>
                </div>
                <button
                    onClick={handleAdd}
                    className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
                >
                    <Plus size={20} />
                    Nova Marca
                </button>
            </div>

            {/* Error Banner */}
            {deleteError && (
                <div className="flex items-center justify-between p-4 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                    <span>{deleteError}</span>
                    <button onClick={() => setDeleteError(null)} className="ml-4 text-red-500 hover:text-red-700 font-bold">✕</button>
                </div>
            )}

            {/* brands-search-v1: campo de pesquisa */}
            <div className="relative">
                <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Pesquisar marca por nome ou slug..."
                    aria-label="Pesquisar marca"
                    className="w-full pl-10 pr-10 py-2.5 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                {search && (
                    <button
                        type="button"
                        onClick={() => setSearch('')}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        title="Limpar pesquisa"
                    >
                        <X size={16} />
                    </button>
                )}
            </div>
            {search.trim() && (
                <p className="text-sm text-slate-500 -mt-3">
                    {visibleBrands.length} de {brands.length} marcas
                </p>
            )}

            {/* Brands Table */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <table className="w-full">
                    <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                            <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                                Nome
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                                Slug
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                                Garantia
                            </th>
                            <th className="px-6 py-3 text-left text-xs font-medium text-slate-500 uppercase tracking-wider">
                                Status
                            </th>
                            <th className="px-6 py-3 text-right text-xs font-medium text-slate-500 uppercase tracking-wider">
                                Ações
                            </th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {visibleBrands.length === 0 ? (
                            <tr>
                                <td colSpan={5} className="px-6 py-12 text-center text-slate-500">
                                    {brands.length === 0 ? 'Nenhuma marca cadastrada' : `Nenhuma marca encontrada para "${search.trim()}"`}
                                </td>
                            </tr>
                        ) : (
                            visibleBrands.map((brand) => (
                                <tr key={brand.id} className="hover:bg-slate-50 transition-colors">
                                    <td className="px-6 py-4 text-sm font-medium text-slate-800">
                                        {brand.name}
                                    </td>
                                    <td className="px-6 py-4 text-sm text-slate-600">
                                        <code className="px-2 py-1 bg-slate-100 rounded text-xs">
                                            {brand.slug}
                                        </code>
                                    </td>
                                    <td className="px-6 py-4 text-sm text-slate-600">
                                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-blue-100 text-blue-800">
                                            {brandWarrantyLabel(brand)}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-sm">
                                        {brand.active ? (
                                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
                                                ✓ Ativa
                                            </span>
                                        ) : (
                                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-600">
                                                ○ Inativa
                                            </span>
                                        )}
                                    </td>
                                    <td className="px-6 py-4 text-sm text-right">
                                        <div className="flex items-center justify-end gap-2">
                                            <button
                                                onClick={() => handleEdit(brand)}
                                                className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                                                title="Editar"
                                            >
                                                <Pencil size={16} />
                                            </button>
                                            <button
                                                onClick={() => handleDelete(brand)}
                                                className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                                                title="Excluir"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-lg border border-slate-200">
                    <p className="text-sm text-slate-500">Total de Marcas</p>
                    <p className="text-2xl font-bold text-slate-800">{brands.length}</p>
                </div>
                <div className="bg-white p-4 rounded-lg border border-slate-200">
                    <p className="text-sm text-slate-500">Marcas Ativas</p>
                    <p className="text-2xl font-bold text-green-600">
                        {brands.filter(b => b.active).length}
                    </p>
                </div>
                <div className="bg-white p-4 rounded-lg border border-slate-200">
                    <p className="text-sm text-slate-500">Marcas Inativas</p>
                    <p className="text-2xl font-bold text-slate-400">
                        {brands.filter(b => !b.active).length}
                    </p>
                </div>
            </div>

            <NextStepBanner
                steps={[
                    { label: 'Categoria', path: '/admin/settings/categories' },
                    { label: 'Marca', path: '/admin/settings/brands' },
                    { label: 'Modelo', path: '/admin/settings/models' },
                    { label: 'Produto', path: '/admin/products/new' },
                ]}
                currentStep={1}
                message="Marcas cadastradas?"
            />

            {/* Modal */}
            <BrandModal
                isOpen={modalOpen}
                onClose={() => setModalOpen(false)}
                onSave={handleSave}
                brand={editingBrand}
            />
        </div>
    );
}
