import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Copy, Check, Download, MessageCircle, ShieldAlert, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Company } from '../types/company';
import { companyFiscalService, type FiscalCompany } from '../services/companyFiscalService';
import {
    SHEET_SECTIONS, buildRegistrationSheet, buildRegistrationSheetText, formatSheetDate,
    registrationDataFromCompany, restoreSheetSelection, selectionForStorage, sheetFieldsFor,
    type SheetFieldKey, type SheetSectionId, type SheetSelection,
} from '../utils/companyRegistrationSheet';

const STORAGE_KEY = 'mdv:company-registration-sheet:selection';

const readStoredSelection = (): SheetSelection => {
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        return restoreSheetSelection(raw ? JSON.parse(raw) : null);
    } catch {
        return restoreSheetSelection(null);
    }
};

const storeSelection = (selection: SheetSelection) => {
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(selectionForStorage(selection)));
    } catch {
        // Sem localStorage (aba anônima, bloqueado): só não lembra a escolha.
    }
};

interface CompanyRegistrationSheetModalProps {
    isOpen: boolean;
    onClose: () => void;
    companyData: Company;
}

/** Ficha cadastral para fornecedores: escolhe os dados, vê a prévia e manda em PDF ou texto. */
export const CompanyRegistrationSheetModal: React.FC<CompanyRegistrationSheetModalProps> = ({ isOpen, onClose, companyData }) => {
    const [selection, setSelection] = useState<SheetSelection>(readStoredSelection);
    const [fiscal, setFiscal] = useState<FiscalCompany | null>(null);
    const [previewTab, setPreviewTab] = useState<'sheet' | 'text'>('sheet');
    const [copied, setCopied] = useState(false);
    const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
    const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => () => {
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
    }, []);

    // A cada abertura: volta a última escolha e os dados financeiros desmarcados.
    useEffect(() => {
        if (!isOpen) return;
        setSelection(readStoredSelection());
        setPreviewTab('sheet');
        let active = true;
        companyFiscalService.list()
            .then(result => { if (active) setFiscal(result?.companies?.find(company => company.primary) ?? null); })
            .catch(() => { if (active) setFiscal(null); });
        return () => { active = false; };
    }, [isOpen]);

    const data = useMemo(() => registrationDataFromCompany(companyData, fiscal), [companyData, fiscal]);
    const fieldBoxes = useMemo(() => sheetFieldsFor(data), [data]);
    const sections = useMemo(() => buildRegistrationSheet(data, selection), [data, selection]);
    const text = useMemo(() => buildRegistrationSheetText(data, selection), [data, selection]);
    const headerName = selection.tradeName ? data.tradeName : '';

    if (!isOpen) return null;

    const updateSelection = (next: SheetSelection) => {
        setSelection(next);
        storeSelection(next);
    };
    const toggleField = (key: SheetFieldKey) => updateSelection({ ...selection, [key]: !selection[key] });
    const toggleGroup = (section: SheetSectionId, checked: boolean) => {
        const next = { ...selection };
        for (const field of fieldBoxes) if (field.section === section && field.value) next[field.key] = checked;
        updateSelection(next);
    };

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            if (timeoutRef.current) clearTimeout(timeoutRef.current);
            timeoutRef.current = setTimeout(() => { setCopied(false); timeoutRef.current = null; }, 2000);
        } catch (error) {
            console.error('Erro ao copiar:', error);
            toast.error('Não consegui copiar. Selecione o texto da prévia e copie.');
        }
    };

    const handleWhatsApp = () => {
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    };

    const handlePdf = async () => {
        setIsGeneratingPdf(true);
        try {
            // Carrega o jsPDF só quando precisa, como os outros PDFs do admin.
            const { buildRegistrationSheetPdf, registrationSheetFileName } = await import('../utils/companyRegistrationSheetPdf');
            const issuedAt = new Date();
            const pdf = await buildRegistrationSheetPdf({ sections, companyName: headerName, logo: data.logo, issuedAt });
            pdf.save(registrationSheetFileName(data.tradeName || data.legalName, issuedAt));
        } catch (error) {
            console.error('Erro ao gerar PDF:', error);
            toast.error('Erro ao gerar o PDF da ficha');
        } finally {
            setIsGeneratingPdf(false);
        }
    };

    const nothingSelected = sections.length === 0;

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-labelledby="registration-sheet-title">
            <div className="bg-white rounded-lg shadow-xl max-w-5xl w-full max-h-[92vh] flex flex-col">
                <div className="flex items-center justify-between p-5 border-b">
                    <div>
                        <h2 id="registration-sheet-title" className="text-xl font-semibold text-gray-900">Ficha cadastral da empresa</h2>
                        <p className="text-sm text-gray-500">Escolha o que vai para este fornecedor.</p>
                    </div>
                    <button onClick={onClose} className="text-gray-400 hover:text-gray-600 transition-colors" aria-label="Fechar">
                        <X size={24} />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto">
                    <div className="grid grid-cols-1 md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] gap-0">
                        {/* Escolha dos dados */}
                        <div className="p-5 space-y-4 md:border-r">
                            {SHEET_SECTIONS.map(section => {
                                const fields = fieldBoxes.filter(field => field.section === section.id);
                                const available = fields.filter(field => field.value);
                                const checkedCount = available.filter(field => selection[field.key]).length;
                                const isFinancial = section.id === 'financial';
                                return (
                                    <fieldset key={section.id} className={`rounded-lg border p-3 ${isFinancial ? 'border-amber-300 bg-amber-50' : 'border-slate-200'}`}>
                                        <legend className="px-1">
                                            <label className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                                                <input
                                                    type="checkbox"
                                                    className="h-4 w-4 accent-blue-600"
                                                    checked={available.length > 0 && checkedCount === available.length}
                                                    ref={el => { if (el) el.indeterminate = checkedCount > 0 && checkedCount < available.length; }}
                                                    disabled={available.length === 0}
                                                    onChange={event => toggleGroup(section.id, event.target.checked)}
                                                />
                                                {section.emoji} {section.title}
                                            </label>
                                        </legend>
                                        {isFinancial && (
                                            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-800 mb-2">
                                                <ShieldAlert size={14} /> Só envie para quem precisa.
                                            </p>
                                        )}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1.5">
                                            {fields.map(field => {
                                                const value = field.value;
                                                return (
                                                    <label key={field.key} className={`flex items-start gap-2 text-sm ${value ? 'text-slate-700 cursor-pointer' : 'text-slate-400 cursor-not-allowed'}`} title={value || 'Não cadastrado'}>
                                                        <input
                                                            type="checkbox"
                                                            className="mt-0.5 h-4 w-4 accent-blue-600"
                                                            checked={!!value && selection[field.key]}
                                                            disabled={!value}
                                                            onChange={() => toggleField(field.key)}
                                                        />
                                                        <span>
                                                            {field.label}
                                                            {!value && <span className="block text-xs italic">não cadastrado</span>}
                                                        </span>
                                                    </label>
                                                );
                                            })}
                                        </div>
                                    </fieldset>
                                );
                            })}
                        </div>

                        {/* Prévia ao vivo */}
                        <div className="p-5 bg-slate-50 border-t md:border-t-0">
                            <div className="flex gap-1 mb-3 rounded-lg bg-slate-200 p-1 text-sm font-medium" role="tablist" aria-label="Prévia">
                                <button type="button" role="tab" aria-selected={previewTab === 'sheet'} onClick={() => setPreviewTab('sheet')} className={`flex-1 rounded-md px-3 py-1.5 ${previewTab === 'sheet' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>Ficha (PDF)</button>
                                <button type="button" role="tab" aria-selected={previewTab === 'text'} onClick={() => setPreviewTab('text')} className={`flex-1 rounded-md px-3 py-1.5 ${previewTab === 'text' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>Texto (WhatsApp)</button>
                            </div>

                            {previewTab === 'sheet' ? (
                                <div className="bg-white rounded-md shadow-sm border border-slate-200 px-6 py-6 text-slate-900">
                                    {data.logo && (
                                        <img src={data.logo} alt="Logomarca" className="mx-auto mb-4 max-h-20 max-w-[60%] object-contain" onError={event => { event.currentTarget.style.display = 'none'; }} />
                                    )}
                                    <h3 className="text-center text-xl font-bold">Ficha Cadastral</h3>
                                    {headerName && <p className="text-center text-sm text-slate-500">{headerName}</p>}
                                    <div className="my-4 h-0.5 bg-blue-600" />
                                    {nothingSelected ? (
                                        <p className="text-center text-sm text-slate-400 py-6">Marque ao menos um dado.</p>
                                    ) : sections.map(section => (
                                        <div key={section.id} className="mb-4">
                                            <h4 className="text-xs font-bold uppercase tracking-wide text-blue-600 border-b border-slate-200 pb-1 mb-2">{section.title}</h4>
                                            <dl className="space-y-1">
                                                {section.fields.map(field => (
                                                    <div key={field.key} className="grid grid-cols-[8.5rem_minmax(0,1fr)] gap-2 text-sm">
                                                        <dt className="text-xs font-semibold text-slate-500 pt-0.5">{field.label}</dt>
                                                        <dd className="break-words">{field.value}</dd>
                                                    </div>
                                                ))}
                                            </dl>
                                        </div>
                                    ))}
                                    <div className="mt-6 border-t border-slate-200 pt-2 text-xs text-slate-500">Emitida em {formatSheetDate(new Date())}</div>
                                </div>
                            ) : (
                                <div className="bg-white rounded-md border border-slate-200 p-4 font-mono text-sm whitespace-pre-wrap break-words">{text}</div>
                            )}
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 sm:gap-3 sm:p-4 border-t">
                    <button
                        onClick={handlePdf}
                        disabled={nothingSelected || isGeneratingPdf}
                        className="bg-blue-600 hover:bg-blue-700 text-white px-2 py-2 sm:px-4 sm:py-3 rounded-lg text-xs sm:text-base font-medium transition-colors flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isGeneratingPdf ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                        Baixar PDF
                    </button>
                    <button
                        onClick={handleCopy}
                        disabled={nothingSelected}
                        className="bg-gray-600 hover:bg-gray-700 text-white px-2 py-2 sm:px-4 sm:py-3 rounded-lg text-xs sm:text-base font-medium transition-colors flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {copied ? <Check size={18} /> : <Copy size={18} />}
                        {copied ? 'Copiado!' : 'Copiar texto'}
                    </button>
                    <button
                        onClick={handleWhatsApp}
                        disabled={nothingSelected}
                        className="bg-green-600 hover:bg-green-700 text-white px-2 py-2 sm:px-4 sm:py-3 rounded-lg text-xs sm:text-base font-medium transition-colors flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        <MessageCircle size={18} />
                        Enviar no WhatsApp
                    </button>
                </div>
            </div>
        </div>
    );
};
