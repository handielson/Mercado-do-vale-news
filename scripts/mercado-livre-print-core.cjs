const bwipjs = require('bwip-js');

const MM_TO_PT = 72 / 25.4;
// Largura da bobina da Comprovante; a altura de 100 mm só vale como padrão antigo (o comprovante tem altura variável).
const ML_SUMMARY_WIDTH_MM = 100;
const ML_SUMMARY_HEIGHT_MM = 100;
const ML_SUMMARY_HORIZONTAL_MARGIN_MM = 10;
const ML_SUMMARY_VERTICAL_MARGIN_MM = 5;

function parseJobPayload(value) {
    if (!value) return {};
    if (typeof value === 'object') return value;
    try {
        const parsed = JSON.parse(String(value));
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function variationName(attributes) {
    return (Array.isArray(attributes) ? attributes : [])
        .map((attribute) => String(attribute?.value_name || attribute?.value || '').trim())
        .filter(Boolean)
        .join(' / ');
}

function buildMercadoLivreSummaryData(job = {}) {
    const payload = parseJobPayload(job.payload);
    const order = payload.order || {};
    const shipment = payload.shipment || {};
    const receiver = shipment.receiver_address || shipment.destination?.shipping_address || {};
    return {
        marketplaceName: 'MERCADO LIVRE',
        orderSn: String(job.orderId || order.id || ''),
        trackingNumber: String(job.trackingNumber || shipment.tracking_number || shipment.tracking_id || ''),
        buyerName: receiver.receiver_name || receiver.name || order.buyer?.nickname || 'Cliente Mercado Livre',
        shippingCarrier: shipment.shipping_option?.name || shipment.lead_time?.shipping_method?.name || 'Mercado Envios',
        createdAt: Date.parse(order.date_created || order.date_closed || '') || Date.now(),
        note: order.comment || '',
        paymentMethod: 'Mercado Livre',
        totalAmount: Number(order.total_amount || order.paid_amount || 0),
        items: (order.order_items || []).map((orderItem) => ({
            name: orderItem.item?.title || 'Item Mercado Livre',
            sku: orderItem.item?.seller_sku || orderItem.item?.seller_custom_field || orderItem.seller_sku || '',
            modelName: variationName(orderItem.item?.variation_attributes),
            quantity: Math.max(1, Number(orderItem.quantity) || 1),
            stockLocation: 'Nao cadastrada',
        })),
    };
}

// receipt-product-qr-v1: QR com o link curto do produto (só do próprio site); correção L = menos módulos, legível em térmica.
async function productQrPng(url) {
    if (!/^https:\/\/(www\.)?mercadodovale\.com\.br\/produto\//.test(String(url || ''))) return null;
    try {
        return await bwipjs.toBuffer({ bcid: 'qrcode', text: String(url), scale: 4, eclevel: 'L', padding: 0, backgroundcolor: 'FFFFFF' });
    } catch { return null; }
}

// comprovante-conferencia-v2: letras maiores, QR grande embaixo e "Embalado por" (scripts/comprovante-conferencia.cjs).
// Mercado Livre, Shopee M/G e TikTok: o mesmo comprovante, numa página só na bobina contínua de 100 mm da Comprovante
// (altura acompanha o conteúdo). Imprimir com prepareMercadoLivreSummaryPrinter(impressora, ...summaryPaperMm(pdf)).
async function createMercadoLivreSummaryPdf(job = {}) {
    const data = job.marketplaceName ? job : buildMercadoLivreSummaryData(job);
    const { createConferenciaPdf, FORMATS } = require('./comprovante-conferencia.cjs');
    return createConferenciaPdf(data, FORMATS.comprovante);
}

/** [larguraMm, alturaMm] da 1ª página (mm inteiros, como o papel "Custom.LxAmm" do Lenovo pede). */
async function summaryPaperMm(pdfBuffer) {
    const { PDFDocument } = require('pdf-lib');
    const page = (await PDFDocument.load(pdfBuffer)).getPage(0);
    return [Math.round(page.getWidth() / MM_TO_PT), Math.round(page.getHeight() / MM_TO_PT)];
}

module.exports = { buildMercadoLivreSummaryData, createMercadoLivreSummaryPdf, summaryPaperMm, productQrPng, parseJobPayload, variationName,
    ML_SUMMARY_WIDTH_MM, ML_SUMMARY_HEIGHT_MM, ML_SUMMARY_HORIZONTAL_MARGIN_MM, ML_SUMMARY_VERTICAL_MARGIN_MM };
