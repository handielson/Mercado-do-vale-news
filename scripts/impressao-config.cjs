'use strict';
// impressao-config-v1: impressoras com driver próprio (TSPL), perfis de papel e a lista "o que sai em cada impressora".
// Fica num JSON editado pela página de impressoras do painel do servidor (MDV_IMPRESSORAS_CONFIG,
// padrão ~/impressoras/config.json). Sem o arquivo, nada muda: cada trabalho vai para a impressora pedida.
//
// {
//   "impressoras": { "ZJ-9200": { "fila": "ZJ9200", "driver": "tspl", "papelAtivo": "bobina-58" } },
//   "papeis": { "bobina-58": { "nome": "Bobina 58 mm", "tipo": "continuo", "largura": 58, "areaUtil": 48, "altura": 0, ... } },
//   "rotas": { "comprovante-marketplace": { "titulo": "...", "nomeSistema": "Comprovante", "para": "ZJ-9200", "ligado": true, "papel": "" } }
// }
// Rota ligada: o trabalho que o sistema manda para "nomeSistema" sai em "para" (papel da rota, ou o papel ativo dela).
// Rota desligada: segue para "nomeSistema" como antes (CUPS, Lenovo ou guardado).
const fs = require('fs');
const os = require('os');
const path = require('path');

const PAPEIS_PADRAO = {
    'bobina-58': { nome: 'Bobina 58 mm (contínua)', tipo: 'continuo', largura: 58, areaUtil: 48, altura: 0, margemFim: 12, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
    'bobina-80': { nome: 'Bobina 80 mm (contínua)', tipo: 'continuo', largura: 80, areaUtil: 72, altura: 0, margemFim: 12, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
    'etiqueta-100x150': { nome: 'Etiqueta 100 x 150 mm', tipo: 'gap', gap: 3, largura: 100, altura: 150, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
    'etiqueta-100x100': { nome: 'Etiqueta 100 x 100 mm', tipo: 'gap', gap: 3, largura: 100, altura: 100, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
    'etiqueta-60x40': { nome: 'Etiqueta 60 x 40 mm', tipo: 'gap', gap: 2, largura: 60, altura: 40, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
    'etiqueta-50x30': { nome: 'Etiqueta 50 x 30 mm', tipo: 'gap', gap: 2, largura: 50, altura: 30, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
    'etiqueta-40x30': { nome: 'Etiqueta 40 x 30 mm', tipo: 'gap', gap: 2, largura: 40, altura: 30, densidade: 8, velocidade: 4, offsetX: 0, offsetY: 0 },
};

const ROTAS_PADRAO = {
    'comprovante-marketplace': { titulo: 'Comprovantes dos marketplaces (resumo Shopee / Mercado Livre / TikTok)', nomeSistema: 'Comprovante', para: 'ZJ-9200', ligado: true, papel: '' },
    'comprovante-venda': { titulo: 'Comprovante de venda (PDV e site)', nomeSistema: 'Comprovante Venda', para: 'ZJ-9200', ligado: true, papel: '', emBreve: true },
    'caixa': { titulo: 'Abertura e fechamento de caixa', nomeSistema: 'Comprovante Caixa', para: 'ZJ-9200', ligado: true, papel: '', emBreve: true },
    'etiqueta-produto': { titulo: 'Etiquetas de produto (no lugar da P50)', nomeSistema: 'P50 Printer', para: 'ZJ-9200', ligado: false, papel: '' },
    'etiqueta-envio': { titulo: 'Etiquetas de envio (no lugar da Zebra)', nomeSistema: 'ZDesigner ZD220-203dpi ZPL', para: 'ZJ-9200', ligado: false, papel: 'etiqueta-100x150' },
};

function caminho(env = process.env) {
    return env.MDV_IMPRESSORAS_CONFIG || path.join(os.homedir(), 'impressoras', 'config.json');
}

/** Lê o arquivo (sem ele: null). Papéis e rotas padrão entram por baixo do que estiver salvo. */
function carregar(env = process.env) {
    const arquivo = caminho(env);
    if (!fs.existsSync(arquivo)) return null;
    const salvo = JSON.parse(fs.readFileSync(arquivo, 'utf8'));
    const rotas = {};
    for (const [id, r] of Object.entries({ ...ROTAS_PADRAO, ...(salvo.rotas || {}) })) rotas[id] = { ...(ROTAS_PADRAO[id] || {}), ...r };
    return { impressoras: salvo.impressoras || {}, papeis: { ...PAPEIS_PADRAO, ...(salvo.papeis || {}) }, rotas };
}

/**
 * Para onde vai um trabalho mandado para `nome` (nome da impressora no sistema).
 * Retorna { impressora, papel, rota } ou null (sem mudança).
 */
function resolver(cfg, nome) {
    if (!cfg || !nome) return null;
    for (const [id, r] of Object.entries(cfg.rotas)) {
        if (r.ligado && r.nomeSistema === nome && r.para && cfg.impressoras[r.para]) return { impressora: r.para, papel: r.papel || '', rota: id };
    }
    return null;
}

/** Perfil de papel para uma impressora com driver próprio (papel pedido > papel ativo > bobina-58). */
function papelDe(cfg, impressora, pedido) {
    const imp = cfg.impressoras[impressora] || {};
    const id = [pedido, imp.papelAtivo, 'bobina-58'].find((k) => k && cfg.papeis[k]);
    return { id, ...cfg.papeis[id] };
}

module.exports = { carregar, resolver, papelDe, caminho, PAPEIS_PADRAO, ROTAS_PADRAO };
