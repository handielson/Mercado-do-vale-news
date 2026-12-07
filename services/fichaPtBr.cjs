'use strict';

// ficha-ptbr-v1 (07/12/2026, pedido do dono): a ficha técnica do cliente fica 100% em português do Brasil.
// Dicionário determinístico e revisado (sem IA): inglês -> pt-BR, só para os campos de TEXTO da ficha
// (products.specs e models.template_values). Nome, SKU, preço, estoque, EAN, cor (identidade da variação),
// Bling e marketplaces ficam de fora.
// Usado: na gravação (POST/PUT /models, PUT /products/:id, POST /products/batch), na correção dos dados
// (scripts/ficha-ptbr-aplicar.cjs) e nos testes (tmp-tests/ficha-ptbr.test.cjs).

// Termos técnicos que se usam assim em português: nunca são traduzidos.
const TERMOS_TECNICOS = ['NFC', 'Wi-Fi', 'Bluetooth', 'USB-C', 'AMOLED', 'Hz', 'mAh', 'MP', '5G', '4G', 'LTE', 'LED', 'OIS', 'PDAF',
  'Dual SIM', 'Wi-Fi Direct', 'dual band', 'Full HD', 'HyperCharge', 'SUPERVOOC', 'VOOC', 'Quick Charge', 'Power Delivery', 'PD3.0',
  'Octa-core', 'IP68', 'microSD', 'Gorilla Glass', 'Dual LED', 'Quad LED', 'CrystalRes', 'IKS', 'SKS', 'IPTV'];

// Termos que NÃO são traduzidos automaticamente (ambíguos): ficam no relatório para decisão do dono.
const TERMOS_AMBIGUOS = [
  { termo: 'dual standby', motivo: 'jargão de operadora ("dual SIM dual standby"); "espera dupla" não é usado no varejo' },
  { termo: 'Pink', motivo: 'cor: é a identidade da variação (fotos por cor, Shopee/ML/Bling); "Pink" também é usado em pt-BR' },
  { termo: 'Graphite Black', motivo: 'cor: identidade da variação (fotos por cor, marketplaces)' },
  { termo: 'Mirror White', motivo: 'cor: identidade da variação (fotos por cor, marketplaces)' },
  { termo: 'Buffer', motivo: 'nome da peça do AMS Lite (Bambu Lab)' },
];

// Regras na ordem de aplicação (frases longas primeiro). `en` é o termo como aparece; `re` acha o termo.
const R = (id, en, re, pt) => ({ id, en, re, pt });
const REGRAS = [
  // Itens que acompanham
  R('quick-start-and-warranty', 'Quick Start Guide and Warranty Card', /\bQuick Start Guide and Warranty Card\b/gi, 'Guia de início rápido e cartão de garantia'),
  R('mobile-phone', 'Mobile Phone', /\bMobile Phone\b/gi, 'Celular'),
  R('usb-type-c-cable', 'USB Type-C Cable', /\bUSB Type-C Cable\b/gi, 'Cabo USB Tipo-C'),
  R('usb-data-cable', 'USB data cable', /\bUSB data cable\b/gi, 'Cabo de dados USB'),
  R('sim-eject-tool', 'SIM Eject Tool', /\bSIM Eject(?:or)? Tool\b/gi, 'Ferramenta para retirar o chip'),
  R('safety-information', 'Safety Information', /\bSafety Information\b/gi, 'Informações de segurança'),
  R('safety-guide', 'Safety Guide', /\bSafety Guide\b/gi, 'Guia de segurança'),
  R('quick-start-guide', 'Quick Start Guide', /\bQuick Start Guide\b/gi, 'Guia de início rápido'),
  R('quick-guide', 'Quick Guide', /\bQuick Guide\b/gi, 'Guia rápido'),
  R('warranty-card', 'Warranty Card', /\bWarranty Card\b/gi, 'Cartão de garantia'),
  R('user-manual', 'User Manual', /\bUser Manual\b/gi, 'Manual do usuário'),
  R('protective-case', 'Protective Case', /\bProtective Case\b/gi, 'Capa protetora'),
  R('soft-case', 'soft case', /\bsoft case\b/gi, 'capa flexível'),
  R('screen-protector-pre-applied', 'Screen Protector (pre-applied)', /\b(?:pre-applied|pré-aplicad[ao]) Screen Protector\b|\bScreen Protector\s*\(?\s*pre-applied\s*\)?/gi, 'Película (pré-instalada)'),
  R('screen-protector', 'Screen Protector', /\bScreen Protector\b/gi, 'Película'),
  R('supervooc-adapter', 'SUPERVOOC Adapter', /\b(\d+\s?W) SUPERVOOC Adapter\b/gi, 'Adaptador SUPERVOOC $1'),
  R('power-adapter', 'Power Adapter', /\bPower Adapter\b/gi, 'Adaptador de tomada'),
  R('in-box-charger', 'in-box charger', /\b(\d+\s?W) in-box charger\b/gi, 'carregador de $1 na caixa'),
  R('adapter', 'Adapter', /\bAdapter\b/gi, 'Adaptador'),
  R('charger', 'Charger', /\bCharger\b/gi, 'Carregador'),
  R('phone', 'Phone', /(^|\n|\/\s?|,\s?)(\d+\s+)?Phone(?=\s*(?:$|\n|\/|,))/gi, '$1$2Celular'),
  R('type-c', 'Type-C', /\bType-C\b/g, 'Tipo-C'),
  // Carregamento
  R('turbo-charging', 'Turbo Charging', /\b(\d+(?:[.,]\d+)?\s?W) turbo charging\b/gi, 'carregamento turbo de $1'),
  R('turbo-charging-solto', 'turbo charging', /\bturbo charging\b/gi, 'carregamento turbo'),
  R('fast-charge', 'Fast Charge', /\b(\d+(?:[.,]\d+)?\s?W) Fast Charg(?:e|ing)\b/gi, 'carregamento rápido de $1'),
  R('reverse-charging-num', 'reverse charging', /\b(\d+(?:[.,]\d+)?\s?W) reverse charging\b/gi, 'carregamento reverso de $1'),
  R('reverse-charging', 'reverse charging', /\breverse charging\b/gi, 'carregamento reverso'),
  R('reverse-wired', 'reverse wired', /\breverse wired\b/gi, 'reverso com fio'),
  R('wired', 'wired', /\b(\d+(?:[.,]\d+)?\s?W(?:\s\([^)]*\))?) wired\b/gi, '$1 com fio'),
  // Câmera e vídeo
  R('4-in-1-binning', '4-in-1 binning', /\b4-in-1 binning\b/gi, 'agrupamento de pixels 4 em 1'),
  R('ultra-wide', '(ultra-wide)', /\(ultra-wide\)/gi, '(ultra-angular)'),
  R('wide', '(wide)', /\(wide\)/gi, '(grande-angular)'),
  R('slow-motion', 'slow motion', /\bslow motion\b/gi, 'câmera lenta'),
  R('rear-front', '(rear/front)', /\(rear\/front\)/gi, '(traseira/frontal)'),
  R('rear-par', '(rear)', /\(rear\)/gi, '(traseira)'),
  R('rear-label', 'Rear:', /\bRear:/g, 'Traseira:'),
  R('front-label', 'Front:', /\bFront:/g, 'Frontal:'),
  R('video-at', '1080p at', /\b(\d{3,4}p) at (?=\d)/gi, '$1 a '),
  R('led-flash', 'LED flash', /\bLED flash\b/gi, 'Flash LED'),
  // Tela
  R('68b-colors', '68B colors', /\b68B colors\b/gi, '68 bilhões de cores'),
  // Biometria
  R('rosto-ai-face-unlock', 'desbloqueio por rosto (AI Face Unlock)', /desbloqueio por rosto \(AI Face Unlock\)/gi, 'desbloqueio facial por IA'),
  R('ai-face-unlock', 'AI Face Unlock', /\bAI Face Unlock\b/gi, 'desbloqueio facial por IA'),
  R('in-display', 'em tela (in-display)', /\bem tela \(in-display\)/gi, 'na tela'),
  R('side-mounted', 'lateral (side-mounted)', /\blateral \(side-mounted\)/gi, 'lateral'),
  R('botao-power', 'botão power', /\bbotão power\b/gi, 'botão liga/desliga'),
  R('ecra', 'em ecrã (pt-PT)', /\bem ecrã/gi, 'na tela'),
  // Resistência
  R('splash-dust', 'splash and dust resistant', /\bsplash and dust resistant\b/gi, 'resistente a respingos e poeira'),
  // Chip / cartão
  R('3-in-2-hybrid', '3 in 2 Hybrid SIM + microSD', /\b3 in 2 Hybrid SIM \+ microSD\b/gi, 'Híbrido 3 em 2: chip + microSD'),
  R('hybrid-sim-or-microsd', 'Hybrid (SIM or microSD)', /\bHybrid \(SIM or microSD\)/gi, 'Híbrido (SIM ou microSD)'),
  R('uses-shared-sim-slot', 'uses shared SIM slot', /\buses shared SIM slot\b/gi, 'usa o slot compartilhado com o chip'),
  R('hybrid', 'Hybrid', /\bHybrid\b/g, 'Híbrido'),
  // Memória
  R('up-to-dynamic-ram', 'Up to … Dynamic RAM', /\bUp to (\d+\s?GB) Dynamic RAM\b/gi, 'Até $1 de RAM dinâmica'),
  R('realme-dynamic-ram', 'Realme dynamic RAM expansion', /\bRealme dynamic RAM expansion\b/gi, 'expansão de RAM dinâmica da realme'),
  R('memory-extension', 'Memory extension', /\bMemory extension\b/gi, 'extensão de memória'),
  R('up-to', 'up to', /\bup to\b/gi, 'até'),
  // Glosas em inglês entre parênteses
  R('inline', '(inline)', /\s*\(inline\)/gi, ''),
  R('switching', '(switching)', /\s*\(switching\)/gi, ''),
];

// Chaves que nunca são tocadas (identidade, integração, SEO, controles internos).
const CHAVES_FORA = new Set(['color', 'cor', 'colour', 'color_id', 'color_name', 'version', 'versao', 'model', 'modelo', 'modelo_fabricante',
  'brand', 'marca', 'sku', 'ean', 'gtin', 'slug', 'meta_title', 'meta_description', 'keywords', 'serial', 'serial_number', 'imei', 'imei1', 'imei2',
  'unit', 'production', 'condition', 'tags', 'tags_venda', 'cross_sell_tags', 'shopee_category_name', 'name', 'nome', 'ram', 'storage']);
const PREFIXOS_FORA = ['_', 'shopee_', 'mercado_livre', 'mercadolivre', 'ml_', 'bling_', 'tiktok_', 'price_group', 'internal_', 'admin_', 'meta_'];

function chaveTraduzivel(key) {
  const k = String(key ?? '').trim().toLowerCase();
  if (!k || CHAVES_FORA.has(k)) return false;
  return !PREFIXOS_FORA.some((prefix) => k.startsWith(prefix));
}

/** Traduz um texto da ficha. Devolve { texto, regras } (regras = ids aplicados). Idempotente. */
function traduzirTextoFicha(value) {
  if (typeof value !== 'string' || !value.trim()) return { texto: value, regras: [] };
  let texto = value;
  const regras = [];
  for (const regra of REGRAS) {
    regra.re.lastIndex = 0;
    if (!regra.re.test(texto)) continue;
    regra.re.lastIndex = 0;
    texto = texto.replace(regra.re, regra.pt);
    regras.push(regra.id);
  }
  return { texto, regras };
}

/** Ficha inteira (objeto ou JSON): só valores de texto de chaves públicas. Devolve o mesmo objeto se nada mudar. */
function traduzirFichaPtBr(specs) {
  let parsed = specs;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { return specs; }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return specs;
  let out = null;
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value !== 'string' || !chaveTraduzivel(key)) continue;
    const { texto } = traduzirTextoFicha(value);
    if (texto !== value) {
      if (!out) out = { ...parsed };
      out[key] = texto;
    }
  }
  return out || parsed;
}

// ficha-ptbr-descricao-v1 (07/12/2026, decisão do dono): na descrição longa (HTML) só o conector:
// "Type-C", "Type C", "type-c", "TypeC" (e "USB Type-C") -> "Tipo-C". O resto do dicionário NÃO vale para a descrição.
// Não troca dentro de tag/atributo HTML, link, nem quando faz parte de um código de modelo (ex.: "SJX09-3 Type-c").
const RE_TYPE_C = /Type[\s-]?C(?:\s*\(Tipo[\s-]?c\))?/gi;
const RE_CODIGO_ANTES = /(?:^|\s)[A-Za-z]*\d[\w./]*-[\w./]+\s*$/;

/** Descrição longa: só Type-C -> Tipo-C. Devolve { texto, trocas, pulados } (pulados = trechos mantidos de propósito). */
function traduzirDescricaoDetalhe(html) {
  if (typeof html !== 'string' || !html) return { texto: html, trocas: 0, pulados: [] };
  let trocas = 0;
  const pulados = [];
  // Partes: tags HTML ficam como estão; só o texto entre as tags é olhado.
  const partes = html.split(/(<[^>]*>)/);
  for (let i = 0; i < partes.length; i += 2) {
    const texto = partes[i];
    if (!texto) continue;
    // Links no texto também ficam como estão.
    const pedacos = texto.split(/(https?:\/\/\S+|www\.\S+)/i);
    for (let j = 0; j < pedacos.length; j += 2) {
      pedacos[j] = pedacos[j].replace(RE_TYPE_C, (m, offset, whole) => {
        const antes = whole.slice(0, offset);
        const depois = whole.slice(offset + m.length);
        const contexto = (antes.slice(-30) + m + depois.slice(0, 20)).replace(/\s+/g, ' ').trim();
        if (/[A-Za-z0-9]$/.test(antes) || /^[A-Za-z0-9]/.test(depois) || RE_CODIGO_ANTES.test(antes)) {
          pulados.push(contexto);
          return m;
        }
        trocas += 1;
        return 'Tipo-C';
      });
    }
    partes[i] = pedacos.join('');
  }
  return { texto: partes.join(''), trocas, pulados };
}
function traduzirDescricaoPtBr(html) {
  if (typeof html !== 'string') return html;
  return traduzirDescricaoDetalhe(html).texto;
}

module.exports = { REGRAS, TERMOS_TECNICOS, TERMOS_AMBIGUOS, chaveTraduzivel, traduzirTextoFicha, traduzirFichaPtBr, traduzirDescricaoDetalhe, traduzirDescricaoPtBr };
