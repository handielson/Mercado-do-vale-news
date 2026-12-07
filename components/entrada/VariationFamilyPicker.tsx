import React, { createContext, useContext } from 'react';
import { groupByMemory } from './variationFamily.js';

/** Uma variação da família (entry-family-picker-v1). */
export interface FamilyMember {
    id: string;
    name: string;
    sku: string | null;
    modelId: string | null;
    image: string | null;
    specs: { ram: string; storage: string; color: string };
    colorHex: string | null;
    stock: number;
    costCents: number;
    active: boolean;
}

/** Família da variação fixa, dada pela página às abas Manual e Bipar (o card lê daqui). */
export interface EntryFamily {
    members: FamilyMember[];
    loading: boolean;
    error: string | null;
    currentId: string;
    busy?: boolean;
    onPick: (member: FamilyMember) => void;
    /** Busca geral (código de barras/SKU), mostrada pelo "Trocar" depois da família. */
    search?: React.ReactNode;
}

export const EntryFamilyContext = createContext<EntryFamily | null>(null);
export const useEntryFamily = () => useContext(EntryFamilyContext);

const ColorDot: React.FC<{ hex: string | null }> = ({ hex }) => (
    hex
        ? <span aria-hidden="true" className="h-3.5 w-3.5 flex-none rounded-full border border-slate-300" style={{ backgroundColor: hex }} />
        : null
);

/**
 * Todas as variações da família, agrupadas por memória, com a cor em chips (bolinha da cor quando houver),
 * SKU e estoque atual. Um toque troca a variação sem sair da Entrada. Chips com 44 px de altura e quebra
 * de linha (cabe em 390 px sem rolagem lateral).
 */
export const VariationFamilyPicker: React.FC<{ family: EntryFamily }> = ({ family }) => {
    const groups = groupByMemory(family.members) as { key: string; label: string; members: FamilyMember[] }[];
    return (
        <div role="group" aria-label="Variações da família" className="space-y-2 border-t border-blue-200 pt-3">
            <p className="text-sm font-medium text-slate-700">Variações da família <span className="font-normal text-slate-500">· toque para trocar</span></p>
            {family.loading && family.members.length === 0 && <p role="status" className="text-xs text-slate-600">Carregando variações…</p>}
            {family.error && <p role="alert" className="text-xs text-red-600">{family.error}</p>}
            {groups.map(group => (
                <div key={group.key} className="space-y-1">
                    <p className="text-xs font-semibold text-slate-600">{group.label}</p>
                    <div className="flex flex-wrap gap-2">
                        {group.members.map(m => {
                            const current = m.id === family.currentId;
                            const color = m.specs.color || 'Sem cor';
                            return (
                                <button key={m.id} type="button" aria-pressed={current} disabled={family.busy}
                                    data-variation-id={m.id}
                                    aria-label={`${color} · ${group.label}${m.sku ? ` · SKU ${m.sku}` : ''} · estoque ${m.stock}${current ? ' · escolhida' : ''}`}
                                    onClick={() => { if (!current) family.onPick(m); }}
                                    className={`min-h-[44px] min-w-[44px] max-w-full rounded-lg border px-3 py-1.5 text-left disabled:opacity-60 ${current
                                        ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                                        : 'border-slate-300 bg-white text-slate-800 hover:border-blue-400 hover:bg-blue-50'}`}>
                                    <span className="flex items-center gap-1.5 text-sm font-medium">
                                        <ColorDot hex={m.colorHex} />
                                        <span className="truncate">{color}</span>
                                        {current && <span aria-hidden="true">✓</span>}
                                    </span>
                                    <span className={`block text-[11px] leading-tight ${current ? 'text-blue-100' : 'text-slate-500'}`}>
                                        {m.sku || 'sem SKU'} · est. {m.stock}{!m.active ? ' · inativa' : ''}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </div>
            ))}
        </div>
    );
};

/** Seletor da família quando a página deu uma (Bipar mostra durante a leitura também). */
export const EntryFamilyPicker: React.FC = () => {
    const family = useEntryFamily();
    return family ? <VariationFamilyPicker family={family} /> : null;
};

export default VariationFamilyPicker;
