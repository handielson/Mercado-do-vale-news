/**
 * PDF da ficha cadastral (A4) com jsPDF, que o admin já usa em outros PDFs.
 * Logo no topo quando existir; se faltar ou não carregar, o PDF sai sem logo e sem erro.
 */
import { jsPDF } from 'jspdf';
import { formatSheetDate, type SheetSection } from './companyRegistrationSheet';

interface LoadedImage { dataUrl: string; format: 'PNG' | 'JPEG' | 'WEBP'; width: number; height: number }

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 18;
const LABEL_W = 46;
const FOOTER_SPACE = 18;
const BLUE: [number, number, number] = [37, 99, 235];
const INK: [number, number, number] = [15, 23, 42];
const MUTED: [number, number, number] = [100, 116, 139];
const RULE: [number, number, number] = [226, 232, 240];

const detectFormat = (dataUrl: string): LoadedImage['format'] =>
    dataUrl.startsWith('data:image/png') ? 'PNG' : dataUrl.startsWith('data:image/webp') ? 'WEBP' : 'JPEG';

const toDataUrl = async (source: string): Promise<string | null> => {
    if (source.startsWith('data:image/')) return source;
    const response = await fetch(source, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) return null;
    const blob = await response.blob();
    return new Promise(resolve => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
    });
};

/** Carrega a logo e mede o tamanho para não distorcer. Qualquer falha devolve null. */
export const loadSheetLogo = async (source: string | null | undefined): Promise<LoadedImage | null> => {
    if (!source) return null;
    try {
        const dataUrl = await toDataUrl(source);
        if (!dataUrl) return null;
        const size = await new Promise<{ width: number; height: number } | null>(resolve => {
            const img = new Image();
            img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? { width: img.naturalWidth, height: img.naturalHeight } : null);
            img.onerror = () => resolve(null);
            img.src = dataUrl;
        });
        return size ? { dataUrl, format: detectFormat(dataUrl), ...size } : null;
    } catch {
        return null;
    }
};

export const registrationSheetFileName = (companyName: string, issuedAt: Date): string => {
    const slug = companyName.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const day = `${issuedAt.getFullYear()}-${String(issuedAt.getMonth() + 1).padStart(2, '0')}-${String(issuedAt.getDate()).padStart(2, '0')}`;
    return `ficha-cadastral${slug ? `-${slug}` : ''}-${day}.pdf`;
};

export const buildRegistrationSheetPdf = async (options: {
    sections: SheetSection[];
    companyName: string;
    logo: string | null | undefined;
    issuedAt?: Date;
}): Promise<jsPDF> => {
    const issuedAt = options.issuedAt ?? new Date();
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    let y = MARGIN;

    const logo = await loadSheetLogo(options.logo);
    if (logo) {
        const maxW = 60;
        const maxH = 28;
        const ratio = Math.min(maxW / logo.width, maxH / logo.height);
        const w = logo.width * ratio;
        const h = logo.height * ratio;
        try {
            doc.addImage(logo.dataUrl, logo.format, (PAGE_W - w) / 2, y, w, h, undefined, 'FAST');
            y += h + 6;
        } catch {
            // Logo com formato que o jsPDF não lê: segue sem logo.
        }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(20);
    doc.setTextColor(...INK);
    doc.text('Ficha Cadastral', PAGE_W / 2, y + 6, { align: 'center' });
    y += 10;
    if (options.companyName) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(11);
        doc.setTextColor(...MUTED);
        doc.text(options.companyName, PAGE_W / 2, y + 4, { align: 'center' });
        y += 7;
    }
    y += 4;
    doc.setDrawColor(...BLUE);
    doc.setLineWidth(0.6);
    doc.line(MARGIN, y, PAGE_W - MARGIN, y);
    y += 8;

    const ensureSpace = (needed: number) => {
        if (y + needed <= PAGE_H - FOOTER_SPACE) return;
        doc.addPage();
        y = MARGIN;
    };

    for (const section of options.sections) {
        ensureSpace(16);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(...BLUE);
        doc.text(section.title.toUpperCase(), MARGIN, y);
        y += 2;
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.3);
        doc.line(MARGIN, y, PAGE_W - MARGIN, y);
        y += 5.5;

        for (const field of section.fields) {
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(10.5);
            const lines: string[] = doc.splitTextToSize(field.value, PAGE_W - MARGIN * 2 - LABEL_W);
            const height = lines.length * 5;
            ensureSpace(height + 1.5);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9);
            doc.setTextColor(...MUTED);
            doc.text(field.label, MARGIN, y);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(10.5);
            doc.setTextColor(...INK);
            doc.text(lines, MARGIN + LABEL_W, y);
            y += height + 1.5;
        }
        y += 5;
    }

    const pages = doc.getNumberOfPages();
    for (let page = 1; page <= pages; page += 1) {
        doc.setPage(page);
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.3);
        doc.line(MARGIN, PAGE_H - 14, PAGE_W - MARGIN, PAGE_H - 14);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(...MUTED);
        doc.text(`Emitida em ${formatSheetDate(issuedAt)}`, MARGIN, PAGE_H - 9);
        if (pages > 1) doc.text(`Página ${page} de ${pages}`, PAGE_W - MARGIN, PAGE_H - 9, { align: 'right' });
    }
    return doc;
};
