const fs = require('fs');
const crypto = require('crypto');
const http = require('http');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const {
    createShopeeInterventionReceiptPdf,
    createShopeeSeparationSummaryPdf,
} = require('./shopee-separation-summary.cjs');
const { receiptStockInfo, receiptStockMap } = require('./receipt-stock-location.cjs');
const { expandShopeeLabelForThermalPaper } = require('./shopee-label-core.cjs');
const { createMercadoLivreSummaryPdf, summaryPaperMm } = require('./mercado-livre-print-core.cjs');
const { codigoSeparacao, carimbarEtiqueta } = require('./codigo-separacao.cjs');
const { prepareMercadoLivreSummaryPrinter, keepFirstPdfPages } = require('./mercado-livre-print-agent.cjs');
// comprovante-conferencia-v2: o comprovante (Shopee M/G, ML, TikTok) é uma página só na bobina contínua de 100 mm,
// com altura variável; vai no papel exato da página ("Custom.100xAmm"), sem escala, para o QR sair com o tamanho real.
async function comprovantePrintOptions(printer, pdfBuffer) {
    return prepareMercadoLivreSummaryPrinter(printer, ...(await summaryPaperMm(pdfBuffer)));
}

const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
require('dotenv').config({ path: path.join(__dirname, '.env.local') });
require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('dotenv').config({ path: path.join(__dirname, '../.env.local') });

const POLLING_INTERVAL = 5 * 60 * 1000; // 5 minutos

// PDFs que podem ser consultados e apagados pelo painel. Os marcadores ficam
// separados: limpar etiquetas nunca faz pedidos antigos serem impressos de novo.
const shippingLabelsDir = path.join(__dirname, 'Etiquetas de envio');
const printedMarkersDir = path.join(__dirname, 'shopee_printed');

for (const directory of [shippingLabelsDir, printedMarkersDir]) {
    if (!fs.existsSync(directory)) {
        fs.mkdirSync(directory, { recursive: true });
    }
}

function getShippingLabelsSummary() {
    const files = fs.readdirSync(shippingLabelsDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.pdf'));
    const totalBytes = files.reduce((total, entry) => total + fs.statSync(path.join(shippingLabelsDir, entry.name)).size, 0);
    return { folder: shippingLabelsDir, files: files.length, total_bytes: totalBytes };
}

function clearShippingLabels() {
    let deleted = 0;
    for (const entry of fs.readdirSync(shippingLabelsDir, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.pdf')) continue;
        fs.unlinkSync(path.join(shippingLabelsDir, entry.name));
        deleted += 1;
    }
    return { ...getShippingLabelsSummary(), deleted };
}

// Para assinar requisições da Shopee Open API v2
function generateSign(partnerId, partnerKey, apiPath, timestamp, accessToken, shopId) {
    const baseStr = partnerId + apiPath + timestamp + accessToken + shopId;
    return crypto.createHmac('sha256', partnerKey).update(baseStr).digest('hex');
}

const VPS_API_URL = (process.env.VITE_VPS_URL || 'https://api.xiaomipetrolina.com.br').replace(/\/+$/, '');
const VPS_SYNC_KEY = process.env.VITE_VPS_SYNC_KEY || process.env.VPS_SYNC_KEY || process.env.SYNC_SECRET || '';
const execFileAsync = promisify(execFile);
const LOCAL_PANEL_ORIGINS = new Set([
    'https://www.mercadodovale.com.br',
    'https://mercadodovale.com.br',
    'http://localhost:5173',
]);

async function getFetch() {
    if (typeof fetch === 'function') return fetch;
    const mod = await import('node-fetch');
    return mod.default;
}

async function callVpsShopeeAction(action, payload = {}, connectionId = 'primary') {
    const requestFetch = await getFetch();
    const response = await requestFetch(`${VPS_API_URL}/api/shopee-actions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-sync-key': VPS_SYNC_KEY,
        },
        body: JSON.stringify({ action, payload: { ...payload, connection_id: connectionId } }),
        signal: AbortSignal.timeout(60000),
    });
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/pdf')) {
        return {
            ok: response.ok,
            status: response.status,
            contentType,
            buffer: Buffer.from(await response.arrayBuffer()),
            data: null,
        };
    }
    const text = await response.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : {};
    } catch {
        data = { error: text || `HTTP ${response.status}` };
    }
    return { ok: response.ok, status: response.status, contentType, buffer: null, data };
}

async function getShopeePrintConnections() {
    const requestFetch = await getFetch();
    const response = await requestFetch(`${VPS_API_URL}/shopee-connections`, {
        headers: { 'x-sync-key': VPS_SYNC_KEY },
        signal: AbortSignal.timeout(60000),
    });
    if (!response.ok) throw new Error(`Falha ao listar contas Shopee: HTTP ${response.status}`);
    const data = await response.json();
    const additional = (Array.isArray(data?.connections) ? data.connections : [])
        .filter(connection => connection?.active && connection?.authorization_status === 'connected')
        .map(connection => ({
            id: String(connection.id),
            displayName: String(connection.display_name || 'Shopee G'),
            sellerType: String(connection.seller_type || 'individual'),
        }));
    return [{ id: 'primary', displayName: 'Mercado do Vale', sellerType: 'business' }, ...additional];
}

function tiktokPrintStatePaths(orderId) {
    const safeId = String(orderId || '').replace(/[^a-zA-Z0-9_-]/g, '_');
    return {
        printed: path.join(printedMarkersDir, `tiktok-${safeId}.label.txt`),
        failed: path.join(printedMarkersDir, `tiktok-${safeId}.failed.txt`),
    };
}

async function runTikTokPrintFlow(orderId) {
    const safeOrderId = String(orderId || '').trim();
    if (!/^\d{8,32}$/.test(safeOrderId)) throw new Error('Pedido TikTok inválido.');
    const state = tiktokPrintStatePaths(safeOrderId);
    if (fs.existsSync(state.printed)) return { success: true, already_printed: true, order_id: safeOrderId };

    const settings = await getCompanySettings();
    const printer = String(settings?.shopee_printer_thermal || '').trim();
    if (!printer) throw new Error('Impressora térmica não configurada no sistema.');

    const requestFetch = await getFetch();
    const apiRequest = require('./tiktok-shop-print-agent.cjs').requestFactory(VPS_API_URL, VPS_SYNC_KEY, requestFetch);
    try {
        await apiRequest(`/orders/${encodeURIComponent(safeOrderId)}/fulfill`, { body: { handover_method: 'DROP_OFF' } });
    } catch (error) {
        // A retry is safe when TikTok already accepted the NF-e; the automation
        // queue remains the source of truth for the next stages.
        if (!/não precisa de novo upload|nao precisa de novo upload/i.test(String(error.message || ''))) throw error;
        console.warn(`[TIKTOK PRINT] Fulfillment já estava iniciado para ${safeOrderId}: ${error.message}`);
    }

    const deadline = Date.now() + 8 * 60 * 1000;
    while (Date.now() < deadline) {
        await apiRequest('/print-jobs/sync', { body: { order_id: safeOrderId } }).catch(error => {
            if (!/order_not_ready|não apto|nao apto/i.test(String(error.message || ''))) throw error;
        });
        const status = await apiRequest(`/print-jobs/order/${encodeURIComponent(safeOrderId)}`);
        const printed = (status?.jobs || []).find(job => job.status === 'printed');
        if (printed) {
            markPrintStep(state.printed);
            if (fs.existsSync(state.failed)) fs.unlinkSync(state.failed);
            console.log(`[TIKTOK PRINT] Pedido ${safeOrderId}: impressão confirmada pelo sistema.`);
            return { success: true, order_id: safeOrderId, package_id: printed.package_id, tracking_number: printed.tracking_number || null, printer };
        }
        const intervention = (status?.jobs || []).find(job => job.status === 'intervention');
        if (intervention) throw new Error(intervention.last_error || 'Fila TikTok exige intervenção.');
        await new Promise(resolve => setTimeout(resolve, 5000));
    }
    throw new Error('Tempo excedido aguardando a fila TikTok concluir a impressão.');
}

function orderPrintStatePaths(orderSn, connectionId = 'primary') {
    const safeConnectionId = String(connectionId || 'primary').replace(/[^a-zA-Z0-9_-]/g, '_');
    const prefix = safeConnectionId === 'primary' ? orderSn : `${safeConnectionId}.${orderSn}`;
    return {
        legacy: path.join(printedMarkersDir, `${prefix}.txt`),
        label: path.join(printedMarkersDir, `${prefix}.label.txt`),
        summary: path.join(printedMarkersDir, `${prefix}.summary.txt`),
        // shopee-retry-until-printed-v1: envio já preparado; etiqueta/resumo seguem sendo tentados mesmo após PROCESSED.
        shipped: path.join(printedMarkersDir, `${prefix}.shipped.txt`),
    };
}

function markPrintStep(markerPath) {
    fs.writeFileSync(markerPath, new Date().toISOString());
}

// marketplace-sales-group-v1: resultado da etiqueta no grupo "Vendas Marketplaces MdV" do WhatsApp.
// O servidor não repete o mesmo aviso; falha aqui nunca atrapalha a impressão.
const STAGE_LABELS = {
    invoice: 'Nota fiscal',
    personal_document: 'Documento da conta PF',
    ship_order: 'Preparar envio',
    shipping_document: 'Gerar etiqueta',
    label_print: 'Imprimir etiqueta',
    summary: 'Imprimir resumo',
};
async function notifySalesGroup(event) {
    try {
        const requestFetch = await getFetch();
        await requestFetch(`${VPS_API_URL}/api/marketplace-group/print-event`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-sync-key': VPS_SYNC_KEY },
            // codigo-no-aviso-v1: o MESMO código já registrado para a etiqueta/comprovante (sem base = só o que já existe; nunca cria outro)
            body: JSON.stringify({ channel: 'shopee', ...event, codigo: event.codigo || shopeeCodigoRegistrado(event.connection, event.order) }),
            signal: AbortSignal.timeout(30000),
        });
    } catch (error) {
        console.warn(`[GRUPO VENDAS] Aviso não enviado (${event.order}): ${error.message || error}`);
    }
}

function normalizeInterventionIssue(stage, resultOrError) {
    const data = resultOrError?.data || {};
    const errorCode = String(
        data.error
        || resultOrError?.code
        || (resultOrError?.status ? `http_${resultOrError.status}` : '')
        || 'erro_nao_identificado',
    ).trim();
    const message = String(
        data.message
        || resultOrError?.message
        || data.error
        || `Falha na etapa ${stage}.`,
    ).trim();
    return { stage, errorCode, message };
}

function requiresHumanIntervention(stage, resultOrError) {
    const issue = normalizeInterventionIssue(stage, resultOrError);
    const normalized = `${issue.errorCode} ${issue.message}`.toLowerCase();
    if (resultOrError?.data?.requires_human_intervention === true) return true;
    if (stage === 'shipping_document') return true;
    if (stage === 'label_print' || stage === 'summary') return true;
    if (stage === 'invoice') {
        if (resultOrError?.data?.pending === true || resultOrError?.status === 202) return false;
        return !/invoice_not_found|authorization_pending|ainda nao apareceu|ainda não apareceu|ainda nao retornou autorizada|ainda não retornou autorizada/.test(normalized);
    }
    if (stage === 'ship_order') {
        return !/invoice|nota fiscal|lack_of_invoice_data|pending|not_ready|not ready|precheck_failed/.test(normalized);
    }
    return true;
}

// bling-disconnected-instructions-v1: falha de conexão/renovação do Bling não é erro fiscal da nota.
const BLING_CONNECTION_PROBLEM = /renova[cç][aã]o do bling|conex[aã]o do bling|reconecte/i;

function interventionInstructions(stage, message = '') {
    if (BLING_CONNECTION_PROBLEM.test(String(message || ''))) {
        return 'Bling desconectado: entre em Admin > Configuracoes > Bling (mercadodovale.com.br/admin/settings/bling) e clique em "Reconectar Bling". Depois imprima o pedido de novo pelo painel.';
    }
    return {
        invoice: 'Abra a NF-e no Bling, corrija NCM, CEST ou tributacao, autorize a nota e confirme o envio para a Shopee.',
        personal_document: 'Abra o pedido da conta G na Shopee e confira qual documento de pessoa física foi solicitado. Não emita NF-e pelo Bling para esta conta.',
        ship_order: 'Abra o pedido na Shopee e no Bling, resolva o bloqueio informado e prepare o envio manualmente se necessario.',
        shipping_document: 'Confira se o pedido esta preparado para envio e gere a etiqueta manualmente na Shopee antes de despachar.',
        label_print: 'Verifique a impressora de etiquetas, papel, conexao e fila do Windows. Depois imprima a etiqueta manualmente.',
        summary: 'Verifique a impressora de comprovante, papel, conexao e fila do Windows. Depois imprima o resumo manualmente.',
    }[stage] || 'Abra o pedido, corrija o problema informado e retome o fluxo antes de despachar.';
}

function isVpsActionSuccess(result) {
    return Boolean(result?.ok && !result?.data?.error && result?.data?.success !== false);
}

function buildShopeeGetUrl(settings, shopeeApiUrl, apiPath, extraParams = {}) {
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = generateSign(
        settings.shopee_partner_id,
        settings.shopee_partner_key,
        apiPath,
        timestamp,
        settings.shopee_access_token,
        settings.shopee_shop_id,
    );
    const params = new URLSearchParams({
        partner_id: String(settings.shopee_partner_id),
        timestamp: String(timestamp),
        access_token: String(settings.shopee_access_token),
        shop_id: String(settings.shopee_shop_id),
        sign,
        ...extraParams,
    });
    return `${shopeeApiUrl}${apiPath}?${params.toString()}`;
}

async function getShopeeOrderSummaryData(settings, shopeeApiUrl, orderSn) {
    const requestFetch = await getFetch();
    const detailUrl = buildShopeeGetUrl(settings, shopeeApiUrl, '/api/v2/order/get_order_detail', {
        order_sn_list: orderSn,
        response_optional_fields: [
            'buyer_username',
            'recipient_address',
            'item_list',
            'shipping_carrier',
            'checkout_shipping_carrier',
            'note',
            'create_time',
            'package_list',
            'payment_method',
            'total_amount',
        ].join(','),
    });
    const detailResponse = await requestFetch(detailUrl);
    const detailData = await detailResponse.json();
    if (!detailResponse.ok || detailData?.error) {
        throw new Error(detailData?.message || detailData?.error || `Falha ao consultar o pedido ${orderSn}.`);
    }
    const order = detailData?.response?.order_list?.[0];
    if (!order) throw new Error(`Pedido ${orderSn} não retornou detalhes para o resumo.`);

    const packageInfo = Array.isArray(order.package_list) ? order.package_list[0] || {} : {};
    const packageNumber = String(packageInfo.package_number || '').trim();
    let trackingNumber = String(
        packageInfo.tracking_number
        || packageInfo.logistics_tracking_number
        || order.tracking_number
        || '',
    ).trim();
    try {
        const trackingUrl = buildShopeeGetUrl(settings, shopeeApiUrl, '/api/v2/logistics/get_tracking_number', {
            order_sn: orderSn,
            ...(packageNumber ? { package_number: packageNumber } : {}),
        });
        const trackingResponse = await requestFetch(trackingUrl);
        const trackingData = await trackingResponse.json();
        if (trackingResponse.ok && !trackingData?.error) {
            trackingNumber = String(
                trackingData?.response?.tracking_number
                || trackingData?.response?.first_mile_tracking_number
                || trackingData?.response?.logistics_tracking_no
                || trackingNumber,
            ).trim();
        }
    } catch (trackingError) {
        console.warn(`[SUMMARY] Rastreio ainda indisponível para ${orderSn}: ${trackingError.message}`);
    }

    const items = (Array.isArray(order.item_list) ? order.item_list : []).map((item) => ({
        name: item?.item_name || item?.product_name || 'Item Shopee',
        modelName: item?.model_name || '',
        sku: item?.model_sku || item?.item_sku || item?.seller_sku || '',
        quantity: item?.model_quantity_purchased || item?.quantity || 1,
    }));
    const itemSkus = Array.from(new Set(items.map((item) => String(item.sku || '').trim()).filter(Boolean)));
    const stockLocationsBySku = new Map();
    if (itemSkus.length) {
        try {
            const locationResult = await callVpsShopeeAction('get_stock_locations', { skus: itemSkus });
            if (isVpsActionSuccess(locationResult)) {
                for (const entry of locationResult.data?.items || []) {
                    stockLocationsBySku.set(String(entry?.sku || '').trim().toUpperCase(), receiptStockInfo(entry));
                }
            } else {
                console.warn(`[SUMMARY] Localização indisponível para ${orderSn}: ${locationResult.data?.message || locationResult.data?.error || `HTTP ${locationResult.status}`}`);
            }
        } catch (locationError) {
            console.warn(`[SUMMARY] Falha ao consultar localização para ${orderSn}: ${locationError.message}`);
        }
    }

    return {
        orderSn,
        separationCode: shopeeSeparationCode(null, orderSn),
        trackingNumber,
        buyerName: order?.recipient_address?.name || order?.buyer_username || 'Cliente Shopee',
        shippingCarrier: order?.shipping_carrier || order?.checkout_shipping_carrier || 'Shopee',
        envioEspecial: require('../services/shopeeEnvio.cjs').envioEspecial(order?.shipping_carrier, order?.checkout_shipping_carrier), // shopee-envio-v1
        createdAt: order?.create_time,
        note: order?.note || '',
        paymentMethod: order?.payment_method || '',
        totalAmount: Number(order?.total_amount || 0),
        items: items.map((item) => {
            const info = stockLocationsBySku.get(String(item.sku || '').trim().toUpperCase()) || receiptStockInfo(null);
            return { ...item, stockLocation: info.stockLocation || 'Não cadastrada', stockTotal: info.stockTotal, productUrl: info.productUrl || '' };
        }),
    };
}

async function getShopeeOrderSummaryDataFromVps(connection, orderSn) {
    const detailResult = await callVpsShopeeAction('get_order_detail', { order_sn_list: orderSn }, connection.id);
    if (!isVpsActionSuccess(detailResult)) {
        throw new Error(detailResult.data?.message || detailResult.data?.error || `Falha ao consultar o pedido ${orderSn}.`);
    }
    const order = detailResult.data?.response?.order_list?.[0];
    if (!order) throw new Error(`Pedido ${orderSn} não retornou detalhes para o comprovante.`);

    const packageInfo = Array.isArray(order.package_list) ? order.package_list[0] || {} : {};
    let trackingNumber = String(
        packageInfo.tracking_number
        || packageInfo.logistics_tracking_number
        || order.tracking_number
        || '',
    ).trim();
    try {
        const trackingResult = await callVpsShopeeAction('get_tracking_info', { order_sn: orderSn }, connection.id);
        if (isVpsActionSuccess(trackingResult)) {
            trackingNumber = String(
                trackingResult.data?.response?.tracking_number_explicit
                || trackingResult.data?.response?.tracking_number
                || trackingResult.data?.response?.first_mile_tracking_number
                || trackingNumber,
            ).trim();
        }
    } catch (trackingError) {
        console.warn(`[SUMMARY ${connection.displayName}] Rastreio ainda indisponível para ${orderSn}: ${trackingError.message}`);
    }

    const items = (Array.isArray(order.item_list) ? order.item_list : []).map(item => ({
        name: item?.item_name || item?.product_name || 'Item Shopee',
        modelName: item?.model_name || '',
        sku: item?.model_sku || item?.item_sku || item?.seller_sku || '',
        quantity: item?.model_quantity_purchased || item?.quantity || 1,
    }));
    const itemSkus = Array.from(new Set(items.map(item => String(item.sku || '').trim()).filter(Boolean)));
    const stockLocationsBySku = new Map();
    if (itemSkus.length) {
        const locationResult = await callVpsShopeeAction('get_stock_locations', { skus: itemSkus }, connection.id);
        if (isVpsActionSuccess(locationResult)) {
            for (const entry of locationResult.data?.items || []) {
                stockLocationsBySku.set(String(entry?.sku || '').trim().toUpperCase(), receiptStockInfo(entry));
            }
        }
    }

    return {
        marketplaceName: connection.id === 'primary' ? 'SHOPEE M' : 'SHOPEE G',
        separationCode: shopeeSeparationCode(connection, orderSn),
        orderSn,
        trackingNumber,
        buyerName: order?.recipient_address?.name || order?.buyer_username || 'Cliente Shopee',
        shippingCarrier: order?.shipping_carrier || order?.checkout_shipping_carrier || 'Shopee',
        envioEspecial: require('../services/shopeeEnvio.cjs').envioEspecial(order?.shipping_carrier, order?.checkout_shipping_carrier), // shopee-envio-v1
        createdAt: order?.create_time,
        note: order?.note || '',
        paymentMethod: order?.payment_method || '',
        totalAmount: Number(order?.total_amount || 0),
        items: items.map(item => {
            const info = stockLocationsBySku.get(String(item.sku || '').trim().toUpperCase()) || receiptStockInfo(null);
            return { ...item, stockLocation: info.stockLocation || 'Não cadastrada', stockTotal: info.stockTotal, productUrl: info.productUrl || '' };
        }),
    };
}

// zj-avisos-v1 (20/12/2026, dono): o mesmo aviso de intervenção sai também na ZJ-9200 do CCE. Aqui só grava o aviso
// em ~/impressoras/zj-avisos/<ref>.json (item "aviso-intervencao" ligado no ~/impressoras/config.json); quem imprime
// é o serviço zj-comprovantes. Melhor esforço: nunca atrapalha a Comprovante. Mesmo ref = mesmo aviso (não repete na ZJ).
function gravarAvisoZj({ ref, connection, orderSn, stage, issue, orderData, env = process.env, agora = Date.now() }) {
    try {
        const cfgMod = require('./impressao-config.cjs');
        const cfg = cfgMod.carregar(env);
        if (!cfgMod.copiasLigadas(cfg).some((c) => c.feed === 'intervencao')) return false;
        const dir = env.MDV_ZJ_AVISOS_DIR || path.join(require('os').homedir(), 'impressoras', 'zj-avisos');
        fs.mkdirSync(dir, { recursive: true });
        const aviso = {
            ref, canal: 'shopee', conexao: connection?.id || 'primary', pedido: orderSn,
            etapa: STAGE_LABELS[stage] || stage, codigoErro: issue.errorCode, mensagem: issue.message,
            instrucoes: interventionInstructions(stage, issue.message), detectadoEm: new Date(agora).toISOString(),
            cliente: orderData?.buyerName || '',
            itens: (orderData?.items || []).map((i) => ({ qtd: Math.max(1, Number(i?.quantity) || 1), nome: i?.name || '', sku: i?.sku || '', local: i?.stockLocation || '' })),
        };
        const arq = path.join(dir, `${String(ref).replace(/[^\w.-]+/g, '_').slice(0, 120)}.json`);
        fs.writeFileSync(`${arq}.tmp`, JSON.stringify(aviso));
        fs.renameSync(`${arq}.tmp`, arq);
        return true;
    } catch (err) {
        console.warn(`[INTERVENTION] não gravou o aviso para a ZJ (${orderSn}): ${err.message}`);
        return false;
    }
}

async function printHumanInterventionReceipt({ settings, shopeeApiUrl, connection, orderSn, stage, resultOrError }) {
    {
        const notice = normalizeInterventionIssue(stage, resultOrError);
        await notifySalesGroup({
            ok: false, order: orderSn, connection: connection?.id || 'primary',
            stage: STAGE_LABELS[stage] || stage, reason: notice.message, instructions: interventionInstructions(stage, notice.message),
        });
    }
    const summaryPrinter = String(settings?.shopee_printer_a4 || '').trim();
    if (!summaryPrinter) {
        console.error(`[INTERVENTION] Impressora de comprovante não configurada para ${orderSn}.`);
        return { printed: false, reason: 'summary_printer_missing' };
    }

    const issue = normalizeInterventionIssue(stage, resultOrError);
    const issueHash = crypto.createHash('sha1')
        .update(`${stage}|${issue.errorCode}`)
        .digest('hex')
        .slice(0, 12);
    const safeConnectionId = String(connection?.id || 'primary').replace(/[^a-zA-Z0-9_-]/g, '_');
    const interventionPrefix = safeConnectionId === 'primary' ? orderSn : `${safeConnectionId}.${orderSn}`;
    const markerPath = path.join(printedMarkersDir, `${interventionPrefix}.intervention-${issueHash}.txt`);
    if (fs.existsSync(markerPath)) {
        console.log(`[INTERVENTION] Aviso ${issue.errorCode} já impresso para ${orderSn}.`);
        return { printed: false, reason: 'already_printed' };
    }

    let orderData = {
        orderSn,
        buyerName: 'Não foi possível consultar',
        paymentMethod: '',
        totalAmount: 0,
        items: [],
    };
    try {
        orderData = connection
            ? await getShopeeOrderSummaryDataFromVps(connection, orderSn)
            : await getShopeeOrderSummaryData(settings, shopeeApiUrl, orderSn);
    } catch (summaryError) {
        console.warn(`[INTERVENTION] Dados parciais para ${orderSn}: ${summaryError.message}`);
    }
    gravarAvisoZj({ ref: `${interventionPrefix}.intervention-${issueHash}`, connection, orderSn, stage, issue, orderData });

    try {
        const receiptPath = path.join(
            shippingLabelsDir,
            `${safeConnectionId === 'primary' ? '' : 'G_'}${orderSn}_intervencao-${stage}-${issueHash}-10x15.pdf`,
        );
        const receipt = await createShopeeInterventionReceiptPdf({
            order: orderData,
            stage,
            stageLabel: STAGE_LABELS[stage] || stage,
            errorCode: issue.errorCode,
            message: issue.message,
            instructions: interventionInstructions(stage, issue.message),
            occurredAt: Date.now(),
        });
        fs.writeFileSync(receiptPath, receipt);
        const ptp = require('./printer-driver.cjs');
        await ptp.print(receiptPath, {
            printer: summaryPrinter,
            scale: 'shrink',
        });
        markPrintStep(markerPath);
        console.log(`[INTERVENTION] Comprovante ${issue.errorCode} impresso para ${orderSn}.`);
        return { printed: true, file: receiptPath };
    } catch (printError) {
        console.error(`[INTERVENTION] Falha ao imprimir aviso de ${orderSn}:`, printError.message || printError);
        return { printed: false, reason: 'print_failed', error: printError.message };
    }
}

async function createThermalTestPdf({ title, subtitle, lines }) {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([288, 432]); // 4 x 6 polegadas (10 x 15 cm)
    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const black = rgb(0, 0, 0);
    page.drawRectangle({ x: 0, y: 0, width: 288, height: 432, color: rgb(1, 1, 1) });
    page.drawRectangle({ x: 18, y: 374, width: 252, height: 40, borderColor: black, borderWidth: 1, color: rgb(1, 1, 1) });
    page.drawText(title, { x: 30, y: 390, size: 15, font: bold, color: black });
    page.drawText(subtitle, { x: 30, y: 354, size: 9, font: regular, color: black });
    let y = 320;
    for (const line of lines) {
        page.drawText(line, { x: 30, y, size: 12, font: regular, color: black });
        y -= 28;
    }
    page.drawRectangle({ x: 30, y: 62, width: 228, height: 2, color: black });
    page.drawText('TESTE - nenhum pedido real foi alterado', {
        x: 30, y: 38, size: 9, font: bold, color: black,
    });
    return Buffer.from(await pdf.save());
}

async function runPrintFlowTest() {
    const settings = await getCompanySettings();
    const labelPrinter = String(settings.shopee_printer_thermal || '').trim();
    const summaryPrinter = String(settings.shopee_printer_a4 || '').trim();
    if (!labelPrinter || !summaryPrinter) {
        throw new Error('Selecione e salve as duas impressoras térmicas antes de executar o teste.');
    }

    const ptp = require('./printer-driver.cjs');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const labelPath = path.join(shippingLabelsDir, `TESTE_${stamp}_etiqueta-10x15.pdf`);
    const summaryPath = path.join(shippingLabelsDir, `TESTE_${stamp}_resumo-separacao-80mm.pdf`);
    fs.writeFileSync(labelPath, await createThermalTestPdf({
        title: 'ETIQUETA DE ENVIO',
        subtitle: 'Fluxo Shopee - teste local',
        lines: ['1. Nota fiscal: simulada', '2. Preparar envio: simulado', '3. Etiqueta 10x15: pronta', 'Impressora 1: OK'],
    }));
    const summaryBuffer = await createShopeeSeparationSummaryPdf({
        orderSn: 'TESTE-80MM',
        trackingNumber: 'TESTE123456BR',
        buyerName: 'Cliente de teste',
        shippingCarrier: 'Shopee - teste local',
        createdAt: Date.now(),
        note: 'Nenhum pedido real foi alterado.',
        items: [{
            name: 'Produto de conferencia com nome longo e quebra automatica de linha',
            sku: 'TESTE-80MM',
            modelName: 'Teste',
            quantity: 1,
            stockLocation: 'Loja Principal / Estoque Geral',
        }],
    });
    fs.writeFileSync(summaryPath, summaryBuffer);

    const results = {};
    try {
        await ptp.print(labelPath, { printer: labelPrinter, paperSize: '4x6', scale: 'fit' });
        results.label_printed = true;
    } catch (e) {
        console.error(`[TEST FLOW] Falha ao imprimir etiqueta na impressora ${labelPrinter}:`, e.message);
        results.label_error = e.message;
    }

    try {
        await ptp.print(summaryPath, await comprovantePrintOptions(summaryPrinter, summaryBuffer));
        results.summary_printed = true;
    } catch (e) {
        console.error(`[TEST FLOW] Falha ao imprimir comprovante na impressora ${summaryPrinter}:`, e.message);
        results.summary_error = e.message;
    }

    return { label_file: path.basename(labelPath), summary_file: path.basename(summaryPath), results };
}

async function pullPrinterServiceUpdate() {
    const projectRoot = path.resolve(__dirname, '..');
    const { stdout: pullStdout, stderr: pullStderr } = await execFileAsync(
        'git',
        ['pull', '--ff-only', 'origin', 'main'],
        { cwd: projectRoot, windowsHide: true, timeout: 120000 },
    );
    const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const { stdout: installStdout, stderr: installStderr } = await execFileAsync(
        npmCommand,
        ['install', '--omit=dev', '--no-audit', '--no-fund'],
        // Node >= 18.20.2/20.12.2 no Windows recusa executar .cmd sem shell (spawn EINVAL).
        { cwd: projectRoot, windowsHide: true, timeout: 180000, shell: process.platform === 'win32' },
    );
    return [pullStdout, pullStderr, installStdout, installStderr]
        .filter(Boolean)
        .join('\n')
        .trim();
}

function normalizePrinterNames(printers) {
    return Array.from(new Set(
        printers
            .map(printer => String(printer?.name || printer?.deviceId || printer || '').trim())
            .filter(Boolean),
    )).sort((left, right) => left.localeCompare(right, 'pt-BR'));
}

async function getLocalPrinterNames() {
    try {
        const ptp = require('./printer-driver.cjs');
        return normalizePrinterNames(await ptp.getPrinters());
    } catch (pdfToPrinterError) {
        if (process.platform !== 'win32') throw pdfToPrinterError;

        // Algumas instalações retornam propriedades incompletas para pdf-to-printer.
        const { stdout } = await execFileAsync(
            'powershell.exe',
            ['-NoProfile', '-Command', 'Get-CimInstance Win32_Printer | Select-Object -ExpandProperty Name'],
            { windowsHide: true, timeout: 30000 },
        );
        return normalizePrinterNames(stdout.split(/\r?\n/));
    }
}

async function restartPrinterServiceAfterUpdate() {
    const pm2Command = process.platform === 'win32' ? 'pm2.cmd' : 'pm2';
    const projectRoot = path.resolve(__dirname, '..');
    await execFileAsync(pm2Command, ['restart', 'shopee-auto-print'], {
        cwd: projectRoot,
        windowsHide: true,
        timeout: 60000,
        shell: process.platform === 'win32', // pm2.cmd: mesmo caso do npm.cmd (spawn EINVAL)
    });
    await execFileAsync(pm2Command, ['save'], {
        cwd: projectRoot,
        windowsHide: true,
        timeout: 60000,
        shell: process.platform === 'win32', // pm2.cmd: mesmo caso do npm.cmd (spawn EINVAL)
    });
}

async function getCompanySettings() {
    console.log("-> Lendo configuracoes Shopee e impressoras da VPS...");
    if (!VPS_SYNC_KEY) {
        throw new Error('VITE_VPS_SYNC_KEY, VPS_SYNC_KEY ou SYNC_SECRET precisa estar configurado para ler /company-settings.');
    }
    let vpsData = {};
    try {
        const requestFetch = await getFetch();
        const res = await requestFetch(`${VPS_API_URL}/company-settings`, {
            headers: { 'x-sync-key': VPS_SYNC_KEY },
        });
        if (res.ok) {
            vpsData = await res.json();
        } else {
            const text = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}${text ? ` - ${text}` : ''}`);
        }
    } catch (e) {
        console.error('Falha não-critica ao ler impressoras da VPS:', e.message);
    }

    // A fonte de verdade dos TOKENS da Shopee e do Partner Key é o banco legado original!
    const vpsSettings = vpsData;
    const error = !vpsSettings || typeof vpsSettings !== 'object' || !vpsSettings.shopee_partner_id
        ? new Error('Resposta vazia ou incompleta ao ler /company-settings na VPS.')
        : null;
    
    if (error) throw error;

    return {
        ...vpsSettings,
        shopee_printer_thermal: vpsData.shopee_printer_thermal || vpsSettings.shopee_printer_thermal,
        shopee_printer_a4: vpsData.shopee_printer_a4 || vpsSettings.shopee_printer_a4
    };
}

// Função para iniciar servidor web local para escolher a impressora
function startLocalServer() {
    const server = http.createServer(async (req, res) => {
        // CORS headers - needed because browser HTTPS calls localhost HTTP
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

        // Handle preflight OPTIONS request
        if (req.method === 'OPTIONS') {
            res.writeHead(204);
            return res.end();
        }

        if (req.url === '/test-flow' && req.method === 'POST') {
            runPrintFlowTest().then((result) => {
                console.log('[TEST FLOW] Etiqueta e resumo enviados para impressão:', result);
            }).catch((err) => {
                console.error('[TEST FLOW] Falhou:', err.message);
            });
            res.writeHead(202, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(JSON.stringify({ ok: true, message: 'Fluxo de teste iniciado. Verifique as duas impressoras.' }));
        }

        if (req.url === '/update-service' && req.method === 'POST') {
            const origin = String(req.headers.origin || '').replace(/\/+$/, '');
            if (!LOCAL_PANEL_ORIGINS.has(origin)) {
                res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify({ error: 'Atualização permitida somente pelo painel Mercado do Vale.' }));
            }
            try {
                const output = await pullPrinterServiceUpdate();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ ok: true, message: 'Atualização concluída. Reiniciando o serviço local...', output }));
                setTimeout(() => {
                    restartPrinterServiceAfterUpdate()
                        .then(() => console.log('[LOCAL UPDATE] Serviço de impressão reiniciado.'))
                        .catch((err) => console.error('[LOCAL UPDATE] Falha ao reiniciar o serviço:', err.message));
                }, 300);
            } catch (err) {
                console.error('[LOCAL UPDATE] Falha ao atualizar:', err.message);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: `Não foi possível atualizar o serviço local: ${err.message}` }));
            }
            return;
        }

        if (req.url === '/shipping-labels') {
            try {
                const summary = req.method === 'DELETE'
                    ? clearShippingLabels()
                    : getShippingLabelsSummary();
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify(summary));
            } catch (err) {
                console.error('[LOCAL LABELS] Falha ao limpar etiquetas:', err.message);
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify({ error: 'Não foi possível administrar a pasta de etiquetas.' }));
            }
        }

        if (req.url === '/printers') {
            getLocalPrinterNames().then(names => {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ printers: names }));
            }).catch(err => {
                console.error('[LOCAL PRINTERS] Falha ao listar impressoras:', err.message);
                res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ error: 'Não foi possível listar as impressoras do Windows.' }));
            });
        } else if (req.url === '/') {
            const ptp = require('./printer-driver.cjs');
            ptp.getPrinters().then(printers => {
                const list = printers.map(p => `<li>${p.deviceId || p.name || p}</li>`).join('');
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
                res.end(`
                    <html>
                        <head><title>Impressoras Shopee</title></head>
                        <body style="font-family: sans-serif; padding: 2rem;">
                            <h2>Servidor de Impressão Ativo.</h2>
                            <p><strong>Status:</strong> Pronto para receber solicitações da nuvem.</p>
                            <h3>Impressoras detectadas nesta máquina:</h3>
                            <ul>${list}</ul>
                        </body>
                    </html>
                `);
            }).catch(err => {
                res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
                res.end(`
                    <html>
                        <head><title>Impressoras Shopee</title></head>
                        <body style="font-family: sans-serif; padding: 2rem;">
                            <h2>Servidor de Impressão Ativo.</h2>
                            <p>A listagem automática foi desativada temporariamente por uma incompatibilidade do Windows com os drivers locais.</p>
                            <p><strong>Não se preocupe:</strong> Os comandos de impressão direta definidos no painel continuarão operando normalmente.</p>
                        </body>
                    </html>
                `);
            });
        } else if (req.url.startsWith('/print-tiktok-order')) {
            const urlParams = new URLSearchParams(req.url.split('?')[1]);
            const orderId = urlParams.get('order_id');
            if (!orderId) {
                res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify({ error: 'order_id ausente' }));
            }
            try {
                const result = await runTikTokPrintFlow(orderId);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify(result));
            } catch (error) {
                console.error(`[TIKTOK PRINT] Falha no pedido ${orderId}:`, error.message || error);
                res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify({ error: error.message || String(error) }));
            }
        } else if (req.url.startsWith('/print-order')) {
            const urlParams = new URLSearchParams(req.url.split('?')[1]);
            const orderSn = urlParams.get('order_sn');
            const docType = urlParams.get('type') || 'both'; // 'awb', 'summary', or 'both'
            const requestedConnectionId = urlParams.get('connection_id') || 'primary';
            
            if (!orderSn) {
                res.writeHead(400);
                return res.end('order_sn ausente');
            }
            
            // Execute as a detached background promise to not block HTTP response
            // We tell the UI it has started
            res.writeHead(200);
            res.end(`Comando de impressao enviado para o pedido ${orderSn}`);
            
            // Process print in background
            setTimeout(async () => {
                try {
                    const connections = await getShopeePrintConnections();
                    const connection = connections.find(item => item.id === requestedConnectionId);
                    if (!connection) throw new Error('Conta Shopee não conectada ou inválida.');
                    const isIndividual = connection.sellerType === 'individual';
                    console.log(`[MANUAL PRINT ${connection.displayName}] Disparado para ${orderSn} (tipo: ${docType})`);
                    const ptp = require('./printer-driver.cjs');
                    const settings = await getCompanySettings();

                    if ((docType === 'both' || docType === 'awb') && settings.shopee_printer_thermal) {
                        try {
                            const document = await callVpsShopeeAction('get_shipping_document', {
                                order_sn: orderSn,
                                shipping_document_type: 'NORMAL_AIR_WAYBILL',
                            }, connection.id);
                            if (document.ok && document.buffer?.length && document.contentType.includes('pdf')) {
                                const tempPdfPath = path.join(shippingLabelsDir, `MANUAL_${connection.id === 'primary' ? '' : 'G_'}${orderSn}_etiqueta-10x15.pdf`);
                                await writeShopeeThermalLabel({ pdfBuffer: document.buffer, connection, labelPath: tempPdfPath, orderSn });
                                await ptp.print(tempPdfPath, {
                                    printer: settings.shopee_printer_thermal,
                                    paperSize: '4x6',
                                    scale: 'fit'
                                });
                                console.log(`[MANUAL PRINT] Etiqueta Térmica enviada!`);
                            } else {
                                console.log(`[MANUAL PRINT AWB REJECTED]:`, document.data);
                            }
                        } catch(e) { console.error("Erro manual AWB:", e); }
                    }
                    const targetSummaryPrinter = settings.shopee_printer_a4 || settings.shopee_printer_thermal;

                    if ((docType === 'both' || docType === 'summary') && targetSummaryPrinter) {
                        try {
                            const summaryData = await getShopeeOrderSummaryDataFromVps(connection, orderSn);
                            const tempPkgPath = path.join(shippingLabelsDir, isIndividual
                                ? `MANUAL_G_${orderSn}_comprovante-90x100.pdf`
                                : `MANUAL_${orderSn}_resumo-separacao-80mm.pdf`);
                            const summaryBuffer = isIndividual
                                ? await createMercadoLivreSummaryPdf(summaryData)
                                : await createShopeeSeparationSummaryPdf(summaryData);
                            fs.writeFileSync(tempPkgPath, summaryBuffer);
                            await ptp.print(tempPkgPath, await comprovantePrintOptions(targetSummaryPrinter, summaryBuffer));
                            console.log(`[MANUAL PRINT] ${isIndividual ? 'Comprovante PF' : 'Resumo'} com rastreio enviado!`);
                        } catch(e) { console.error("Erro manual Resumo:", e); }
                    }
                } catch(err) {
                    console.error("[MANUAL PRINT] Erro geral:", err);
                }
            }, 100);
        } else if (req.url.startsWith('/test-print')) {
            // Permitir requests do painel admin na web
            res.setHeader('Access-Control-Allow-Origin', '*');
            const urlParams = new URLSearchParams(req.url.split('?')[1]);
            const printerName = urlParams.get('printer');
            if (!printerName) {
                res.writeHead(400);
                return res.end('Nome da impressora ausente');
            }
            // Disparar a página de teste nativa do Windows
            const { exec } = require('child_process');
            exec(`RUNDLL32 PRINTUI.DLL,PrintUIEntry /k /n "${printerName}"`, (err) => {
                if (err) {
                    res.writeHead(500);
                    return res.end('Erro ao imprimir: ' + err.message);
                }
                res.writeHead(200);
                res.end('Página de teste enviada para ' + printerName);
            });
        }
    });
    server.listen(8081, '127.0.0.1', () => {
        console.log("Servidor local ativo! Escutando na porta 8081.");
    });
}

// shopee-pf-label-v1: um pedido de vendedor PF (Shopee G) vem com a etiqueta na
// 1a pagina e a declaracao de conteudo (DACE) em pagina inteira anexa. So a 1a
// pagina passa pelo recorte de quadrante; o original fica salvo ao lado.
// codigo-separacao-v1: Shopee M/G = "SM"/"SG" + fim do "ID pedido" (impresso na etiqueta da Shopee).
const shopeeCanal = (connection) => (connection?.id && connection.id !== 'primary' ? 'shopee-g' : 'shopee-m');
function shopeeCodigoRegistrado(connectionId, orderSn) {
    try { return codigoSeparacao({ canal: shopeeCanal({ id: connectionId || 'primary' }), pedido: orderSn }) || undefined; }
    catch { return undefined; }
}
function shopeeSeparationCode(connection, orderSn) {
    return codigoSeparacao({ canal: shopeeCanal(connection), pedido: orderSn, base: orderSn });
}

// shopee-entrega-direta-v1 (18/12/2026, dono: "para entrega direta na shopee não precisa incluir a declaração dos correios"):
// pedido da Entrega Direta (a Shopee busca na loja) imprime só a 1ª página (a etiqueta), com o cabeçalho de sempre.
function ehEntregaDireta(order) {
    return /entrega\s+direta/i.test(`${order?.shipping_carrier || ''} ${order?.checkout_shipping_carrier || ''}`);
}
async function shopeeOrderEhEntregaDireta(connection, orderSn, callAction = callVpsShopeeAction) {
    try {
        const detail = await callAction('get_order_detail', { order_sn_list: orderSn }, connection.id);
        return isVpsActionSuccess(detail) && ehEntregaDireta(detail.data?.response?.order_list?.[0]);
    } catch { return false; }
}

async function writeShopeeThermalLabel({ pdfBuffer, connection, labelPath, orderSn = '', soEtiqueta = false }) {
    let labelSource = pdfBuffer;
    if (soEtiqueta && connection?.sellerType !== 'individual') {
        labelSource = await keepFirstPdfPages(pdfBuffer, 1);
    }
    if (connection?.sellerType === 'individual') {
        const originalPath = labelPath.replace(/_etiqueta-10x15\.pdf$/, '_documento-shopee-original.pdf');
        if (originalPath === labelPath) throw new Error('Nome do arquivo de etiqueta inválido.');
        fs.writeFileSync(originalPath, pdfBuffer);
        labelSource = await keepFirstPdfPages(pdfBuffer, 1);
    }
    const etiqueta = await expandShopeeLabelForThermalPaper(labelSource);
    // codigo-separacao-v1: carimba o código numa área branca da etiqueta (sem área segura, sai como veio)
    fs.writeFileSync(labelPath, orderSn ? (await carimbarEtiqueta(etiqueta, shopeeSeparationCode(connection, orderSn), { canal: shopeeCanal(connection), pedido: orderSn })).buffer : etiqueta);
}

function delay(ms) { return new Promise(res => setTimeout(res, ms)); }

async function prepareShopeeOrderShipment({
    connection,
    orderSn,
    callAction = callVpsShopeeAction,
    wait = delay,
    maxAttempts = 6,
}) {
    const isIndividual = connection.sellerType === 'individual';
    if (!isIndividual) {
        const invoice = await callAction('upload_invoice', { order_sn: orderSn }, connection.id);
        if (!isVpsActionSuccess(invoice)) {
            return { success: false, stage: 'invoice', result: invoice };
        }
    }

    let shipment = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        shipment = await callAction('ship_order', { order_sn: orderSn }, connection.id);
        if (isVpsActionSuccess(shipment)) break;
        const shipmentError = `${shipment?.data?.error || ''} ${shipment?.data?.message || ''}`;
        if (!/invoice|nota fiscal|lack_of_invoice_data|pending/i.test(shipmentError)) break;
        if (attempt < maxAttempts) await wait(2500);
    }

    if (!isVpsActionSuccess(shipment)) {
        const shipmentMessage = `${shipment?.data?.error || ''} ${shipment?.data?.message || ''}`;
        return {
            success: false,
            stage: isIndividual && /invoice|nota fiscal|lack_of_invoice_data/i.test(shipmentMessage)
                ? 'personal_document'
                : 'ship_order',
            result: shipment,
        };
    }

    return { success: true, stage: 'ship_order', result: shipment };
}

async function legacyRunLoop() {
    console.log(`[${new Date().toISOString()}] Iniciando ciclo do Shopee Auto Print...`);
    
    try {
        const settings = await getCompanySettings();
        const { shopee_partner_id, shopee_partner_key, shopee_shop_id, shopee_access_token, shopee_printer_thermal } = settings;

        if (!shopee_access_token) {
            console.log("Shopee não conectada. Aguardando...");
            return;
        }

        if (!shopee_printer_thermal) {
            console.log("Nenhuma impressora térmica configurada. Pulando impressão...");
            return;
        }

        // Descobrir a API host correta (Sandbox começa com partner ID 10xxxxx -> test)
        const shopeeApiUrl = String(shopee_partner_id).startsWith('10') ? 'https://partner.test-stable.shopeemobile.com' : 'https://partner.shopeemobile.com';

        // 1. Buscar READY_TO_SHIP
        const pathList = '/api/v2/order/get_order_list';
        const tsList = Math.floor(Date.now() / 1000);
        const signList = generateSign(shopee_partner_id, shopee_partner_key, pathList, tsList, shopee_access_token, shopee_shop_id);

        const timeTo = tsList;
        const timeFrom = timeTo - (14 * 24 * 60 * 60);

        const urlList = `${shopeeApiUrl}${pathList}?partner_id=${shopee_partner_id}&timestamp=${tsList}&access_token=${shopee_access_token}&shop_id=${shopee_shop_id}&sign=${signList}&time_range_field=create_time&time_from=${timeFrom}&time_to=${timeTo}&page_size=30&order_status=READY_TO_SHIP`;

        const rList = await fetch(urlList);
        const dataList = await rList.json();

        if (dataList.error) {
            console.error("Shopee API Error:", dataList.message);
            return;
        }

        const orders = dataList.response?.order_list || [];
        if (orders.length === 0) {
            console.log("Nenhum pedido READY_TO_SHIP no momento.");
            return;
        }

        const ptp = require('./printer-driver.cjs');
        
        for (const order of orders) {
            const { order_sn } = order;
            // Check if already printed today / this run
            const markerFile = path.join(printedMarkersDir, `${order_sn}.txt`);
            if (fs.existsSync(markerFile)) {
                continue;
            }

            console.log(`Processando impressão de ${order_sn}...`);
            // Reuse the API's job/Filelink flow for the legacy loop as well.
            const document = await callVpsShopeeAction('get_shipping_document', {
                order_sn,
                shipping_document_type: 'NORMAL_AIR_WAYBILL',
            });
            if (document.ok && document.buffer?.length && document.contentType.includes('pdf')) {
                const pdfBuffer = document.buffer;
                const tempPdfPath = path.join(shippingLabelsDir, `${order_sn}_etiqueta-10x15.pdf`);
                fs.writeFileSync(tempPdfPath, await expandShopeeLabelForThermalPaper(Buffer.from(pdfBuffer)));
                
                console.log(`Enviando para impressora: ${shopee_printer_thermal}`);
                try {
                    await ptp.print(tempPdfPath, {
                        printer: shopee_printer_thermal,
                        paperSize: '4x6',
                        scale: 'fit'
                    });
                    console.log(`Sucesso ao imprimir ETIQUETA ${order_sn}!`);
                    
                    // --- IMPRIMIR RESUMO / PACKING LIST na A4 ---
                    if (settings.shopee_printer_a4) {
                        try {
                            console.log(`Gerando resumo de separação com rastreio para ${order_sn}...`);
                            const summaryData = await getShopeeOrderSummaryData(settings, shopeeApiUrl, order_sn);
                            const tempPkgPath = path.join(shippingLabelsDir, `${order_sn}_resumo-separacao-80mm.pdf`);
                            const legacySummary = await createShopeeSeparationSummaryPdf(summaryData);
                            fs.writeFileSync(tempPkgPath, legacySummary);
                            console.log(`Enviando Resumo para impressora: ${settings.shopee_printer_a4}`);
                            await ptp.print(tempPkgPath, await comprovantePrintOptions(settings.shopee_printer_a4, legacySummary));
                            console.log(`Sucesso ao imprimir RESUMO ${order_sn}!`);
                        } catch (pkgErr) {
                            console.error(`Falha ao imprimir Resumo do pedido ${order_sn}:`, pkgErr);
                        }
                    }

                    // Marcar como totalmente impresso
                    fs.writeFileSync(markerFile, new Date().toISOString());
                } catch (e) {
                    console.error(`Falha na fila de impressão da etiqueta ${order_sn}: `, e);
                }
            } else {
                const jsonDoc = document.data || {};
                console.log(`Shopee document skip: ${jsonDoc.message || jsonDoc.error} (Pode não estar pronto na Shopee ainda)`);
            }
            
            await delay(3000); // 3 seconds between actions to respect API rate limits
        }
        
    } catch (e) {
        console.error("Erro Fatal no Ciclo:", e);
    }
}

let loopRunning = false;

const SHOPEE_RETRY_MESSAGE = 'nova tentativa automática em 5 minutos, até imprimir';
const SHOPEE_ORDER_LIST_MAX_PAGES = 10;

// shopee-retry-until-printed-v1: lista todas as páginas, não só os 30 primeiros pedidos.
async function listShopeeOrdersByStatus(connection, orderStatus, callAction = callVpsShopeeAction) {
    const orders = [];
    let cursor = '';
    for (let page = 0; page < SHOPEE_ORDER_LIST_MAX_PAGES; page += 1) {
        const listResult = await callAction('get_order_list', {
            page_size: 50,
            order_status: orderStatus,
            time_range_field: 'create_time',
            ...(cursor ? { cursor } : {}),
        }, connection.id);
        if (!isVpsActionSuccess(listResult)) {
            throw new Error(listResult.data?.message || listResult.data?.error || `Falha ao consultar ${connection.displayName}.`);
        }
        const response = listResult.data?.response || {};
        orders.push(...(response.order_list || []));
        if (!response.more || !response.next_cursor || response.next_cursor === cursor) break;
        cursor = String(response.next_cursor);
    }
    return orders;
}

// Pedidos READY_TO_SHIP + pedidos que o agente já preparou (PROCESSED) e ainda não terminaram de imprimir.
async function listShopeeOrdersToPrint(connection, callAction = callVpsShopeeAction, exists = fs.existsSync) {
    const ready = await listShopeeOrdersByStatus(connection, 'READY_TO_SHIP', callAction);
    let processed = [];
    try {
        processed = (await listShopeeOrdersByStatus(connection, 'PROCESSED', callAction)).filter(order => {
            const orderSn = String(order?.order_sn || '').trim();
            if (!orderSn) return false;
            const markers = orderPrintStatePaths(orderSn, connection.id);
            return exists(markers.shipped) && !exists(markers.legacy);
        });
    } catch (error) {
        console.error(`[${connection.displayName}] Falha ao listar pedidos PROCESSED pendentes de impressão:`, error.message || error);
    }
    const seen = new Set();
    return [...ready, ...processed].filter(order => {
        const orderSn = String(order?.order_sn || '').trim();
        if (!orderSn || seen.has(orderSn)) return false;
        seen.add(orderSn);
        return true;
    });
}
async function processShopeePrintConnection(settings, connection, ptp) {
    const orders = await listShopeeOrdersToPrint(connection);
    if (!orders.length) {
        console.log(`[${connection.displayName}] Nenhum pedido READY_TO_SHIP.`);
        return;
    }

    const isIndividual = connection.sellerType === 'individual';
    const filePrefix = connection.id === 'primary' ? '' : 'G_';
    for (const order of orders) {
        const orderSn = String(order.order_sn || '').trim();
        if (!orderSn) continue;
        const markers = orderPrintStatePaths(orderSn, connection.id);
        if (fs.existsSync(markers.legacy)) continue;

        console.log(`[${connection.displayName}] Processando impressão de ${orderSn} (${isIndividual ? 'PF/comprovante' : 'PJ/NF-e'})...`);
        let currentStage = isIndividual ? 'ship_order' : 'invoice';
        try {
            if (!fs.existsSync(markers.label)) {
                if (isIndividual) {
                    console.log(`[${connection.displayName}] ${orderSn}: conta PF, etapa de NF-e/Bling não executada.`);
                }

                currentStage = 'ship_order';
                const preparation = fs.existsSync(markers.shipped)
                    ? { success: true, stage: 'ship_order', already_shipped: true }
                    : await prepareShopeeOrderShipment({ connection, orderSn });
                if (preparation.success && !preparation.already_shipped) markPrintStep(markers.shipped);
                if (!preparation.success) {
                    const preparationResult = preparation.result;
                    const pendingLabel = preparation.stage === 'invoice' ? 'Nota ainda não pronta' : 'Preparar envio pendente';
                    console.log(`[${orderSn}] ${pendingLabel}: ${preparationResult?.data?.message || preparationResult?.data?.error || `HTTP ${preparationResult?.status}`} (${SHOPEE_RETRY_MESSAGE})`);
                    if (requiresHumanIntervention(preparation.stage, preparationResult)) {
                        await printHumanInterventionReceipt({
                            settings,
                            connection,
                            orderSn,
                            stage: preparation.stage,
                            resultOrError: preparationResult,
                        });
                    }
                    continue;
                }

                currentStage = 'shipping_document';
                await delay(2000);
                const document = await callVpsShopeeAction('get_shipping_document', {
                    order_sn: orderSn,
                    shipping_document_type: 'NORMAL_AIR_WAYBILL',
                }, connection.id);
                if (!document.ok || !document.buffer?.length || !document.contentType.includes('pdf')) {
                    console.log(`[${orderSn}] Etiqueta ainda não pronta: ${document.data?.message || document.data?.error || `HTTP ${document.status}`} (${SHOPEE_RETRY_MESSAGE})`);
                    if (requiresHumanIntervention('shipping_document', document)) {
                        await printHumanInterventionReceipt({ settings, connection, orderSn, stage: 'shipping_document', resultOrError: document });
                    }
                    continue;
                }

                currentStage = 'label_print';
                const labelPath = path.join(shippingLabelsDir, `${filePrefix}${orderSn}_etiqueta-10x15.pdf`);
                const soEtiqueta = await shopeeOrderEhEntregaDireta(connection, orderSn); // shopee-entrega-direta-v1
                if (soEtiqueta) console.log(`[${connection.displayName}] ${orderSn}: Entrega Direta, imprime só a etiqueta (sem declaração).`);
                await writeShopeeThermalLabel({ pdfBuffer: document.buffer, connection, labelPath, orderSn, soEtiqueta });
                await ptp.print(labelPath, {
                    printer: settings.shopee_printer_thermal,
                    paperSize: '4x6',
                    scale: 'fit',
                });
                markPrintStep(markers.label);
                console.log(`[${connection.displayName}] Etiqueta ${orderSn} impressa e marcada.`);
                // marketplace-sales-group-v2: rastreio da Shopee no aviso de etiqueta impressa.
                let groupTracking = '';
                try {
                    const trackingResult = await callVpsShopeeAction('get_tracking_info', { order_sn: orderSn }, connection.id);
                    if (isVpsActionSuccess(trackingResult)) {
                        const r = trackingResult.data?.response || {};
                        groupTracking = String(r.tracking_number_explicit || r.tracking_number || r.first_mile_tracking_number || '').trim();
                    }
                } catch (trackingError) {
                    console.warn(`[GRUPO VENDAS] Rastreio de ${orderSn} indisponível: ${trackingError.message || trackingError}`);
                }
                await notifySalesGroup({ ok: true, order: orderSn, connection: connection.id, tracking: groupTracking, envio: soEtiqueta ? 'Entrega Direta' : '' }); // shopee-envio-v1
            }

            if (settings.shopee_printer_a4 && !fs.existsSync(markers.summary)) {
                currentStage = 'summary';
                const summaryData = await getShopeeOrderSummaryDataFromVps(connection, orderSn);
                const summaryPath = path.join(
                    shippingLabelsDir,
                    isIndividual
                        ? `${filePrefix}${orderSn}_comprovante-90x100.pdf`
                        : `${filePrefix}${orderSn}_resumo-separacao-80mm.pdf`,
                );
                const summaryBuffer = isIndividual
                    ? await createMercadoLivreSummaryPdf(summaryData)
                    : await createShopeeSeparationSummaryPdf(summaryData);
                if (!summaryBuffer?.length) throw new Error('Comprovante de separação vazio.');
                fs.writeFileSync(summaryPath, summaryBuffer);
                const printOptions = await comprovantePrintOptions(settings.shopee_printer_a4, summaryBuffer);
                await ptp.print(summaryPath, printOptions);
                markPrintStep(markers.summary);
                console.log(`[${connection.displayName}] ${isIndividual ? 'Comprovante' : 'Resumo'} ${orderSn} impresso e marcado.`);
            }

            if (fs.existsSync(markers.label) && (!settings.shopee_printer_a4 || fs.existsSync(markers.summary))) {
                markPrintStep(markers.legacy);
                console.log(`[${connection.displayName}] Fluxo ${orderSn} concluído sem repetição.`);
            }
        } catch (orderError) {
            console.error(`[${connection.displayName}] Falha no pedido ${orderSn} (${SHOPEE_RETRY_MESSAGE}):`, orderError.message || orderError);
            if (requiresHumanIntervention(currentStage, orderError)) {
                await printHumanInterventionReceipt({
                    settings,
                    connection,
                    orderSn,
                    stage: currentStage,
                    resultOrError: orderError,
                });
            }
        }
        await delay(3000);
    }
}

async function runLoop() {
    if (loopRunning) {
        console.log('Ciclo anterior ainda está em execução; nova rodada ignorada.');
        return;
    }
    loopRunning = true;
    console.log(`[${new Date().toISOString()}] Iniciando ciclo seguro do Shopee Auto Print M/G...`);
    try {
        const settings = await getCompanySettings();
        if (!settings.shopee_access_token) console.log('Shopee M não conectada; demais conexões continuarão sendo verificadas.');
        if (!settings.shopee_printer_thermal) {
            console.log('Impressora térmica não configurada. Aguardando configuração no painel...');
            return;
        }
        const connections = await getShopeePrintConnections();
        const ptp = require('./printer-driver.cjs');
        for (const connection of connections) {
            if (connection.id === 'primary' && !settings.shopee_access_token) continue;
            try {
                await processShopeePrintConnection(settings, connection, ptp);
            } catch (connectionError) {
                console.error(`[${connection.displayName}] Falha no ciclo:`, connectionError.message || connectionError);
            }
        }
    } catch (error) {
        console.error('Erro Fatal no Ciclo:', error);
    } finally {
        loopRunning = false;
    }
}

function startShopeeAutoPrintService() {
    if (process.env.MDV_PRINT_DEVICE_TOKEN && process.env.MDV_PRINT_API_URL) {
        try {
            require('./central-print-agent.cjs').startCentralPrintAgent();
        } catch (error) {
            console.error('[Impressão central] Inicialização falhou:', error.message);
        }
    }
    startLocalServer();
    void runLoop();
    setInterval(() => void runLoop(), POLLING_INTERVAL);

    try {
        require('./mercado-livre-print-agent.cjs').startMercadoLivrePrintAgent({
            apiUrl: VPS_API_URL, syncKey: VPS_SYNC_KEY, getSettings: getCompanySettings,
            getStockLocations: async (skus) => {
                if (!skus.length) return {};
                const result = await callVpsShopeeAction('get_stock_locations', { skus });
                return receiptStockMap(result.data?.items); // receipt-stock-location-v1
            },
        });
    } catch (error) {
        console.error('Mercado Livre Auto Print: inicializacao falhou:', error.message);
    }

    // cancel-after-print-v1: pedido cancelado depois da etiqueta impressa → aviso "CANCELADO — NÃO ENVIAR" na Comprovante.
    try {
        require('./aviso-cancelamento.cjs').startCancelamentoPrintAgent({
            apiUrl: VPS_API_URL, syncKey: VPS_SYNC_KEY, getSettings: getCompanySettings,
            getStockLocations: async (skus) => {
                if (!skus.length) return {};
                const result = await callVpsShopeeAction('get_stock_locations', { skus });
                return receiptStockMap(result.data?.items); // receipt-stock-location-v1
            },
        });
    } catch (error) {
        console.error('[CANCELAMENTO] inicializacao falhou:', error.message);
    }

    try {
        require('./tiktok-shop-print-agent.cjs').startTikTokPrintAgent({
            apiUrl: VPS_API_URL, syncKey: VPS_SYNC_KEY, getSettings: getCompanySettings,
            getStockLocations: async (skus) => {
                if (!skus.length) return {};
                const result = await callVpsShopeeAction('get_stock_locations', { skus });
                return receiptStockMap(result.data?.items); // receipt-stock-location-v1
            },
        });
    } catch (error) {
        console.error('TikTok Shop Auto Print: inicializacao falhou:', error.message);
    }
}

if (require.main === module) startShopeeAutoPrintService();

module.exports = {
    interventionInstructions,
    gravarAvisoZj,
    writeShopeeThermalLabel,
    ehEntregaDireta,
    shopeeOrderEhEntregaDireta,
    prepareShopeeOrderShipment,
    listShopeeOrdersToPrint,
    orderPrintStatePaths,
    startShopeeAutoPrintService,
};
