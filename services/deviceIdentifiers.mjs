// Validação de identificadores de aparelho usada nas telas (mesma regra do servidor em
// services/smartphonePhotoIntakeCore.cjs): IMEI com 15 dígitos e dígito de Luhn; EAN/GTIN com 8, 12, 13 ou 14 dígitos.

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

export function isValidLuhn(value) {
  const digits = onlyDigits(value);
  if (!digits) return false;
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
  }
  return sum % 10 === 0;
}

export function isValidImei(value) {
  const digits = onlyDigits(value);
  return digits.length === 15 && /^\d{15}$/.test(String(value ?? '').trim()) && isValidLuhn(digits);
}

export function isValidGtin(value) {
  const digits = String(value ?? '').trim();
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits)) return false;
  let sum = 0;
  for (let index = digits.length - 2, weight = 3; index >= 0; index--, weight = weight === 3 ? 1 : 3) sum += Number(digits[index]) * weight;
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

/** Situação de um campo para mostrar ao usuário enquanto digita ou bipa. */
export function describeIdentifier(kind, value) {
  const text = String(value ?? '').trim();
  if (!text) return { state: 'empty', message: '' };
  if (kind === 'imei') {
    if (/\D/.test(text)) return { state: 'invalid', message: 'IMEI tem só números' };
    if (text.length < 15) return { state: 'incomplete', message: `Faltam ${15 - text.length} dígito(s)` };
    if (text.length > 15) return { state: 'invalid', message: 'IMEI tem 15 dígitos' };
    return isValidLuhn(text) ? { state: 'ok', message: 'IMEI válido' } : { state: 'invalid', message: 'IMEI inválido: confira os dígitos' };
  }
  if (kind === 'ean') {
    if (/\D/.test(text)) return { state: 'invalid', message: 'Código de barras tem só números' };
    if (![8, 12, 13, 14].includes(text.length)) return { state: text.length < 13 ? 'incomplete' : 'invalid', message: 'EAN tem 8, 12, 13 ou 14 dígitos' };
    return isValidGtin(text) ? { state: 'ok', message: 'Código válido' } : { state: 'invalid', message: 'Código inválido: confira os dígitos' };
  }
  if (kind === 'serial') {
    if (text.length < 6) return { state: 'incomplete', message: 'Serial curto: confira' };
    return { state: 'ok', message: '' };
  }
  return { state: 'ok', message: '' };
}

/** Atributos de teclado por tipo de campo (abre o teclado certo no celular). */
export function identifierInputProps(kind) {
  const base = { autoComplete: 'off', autoCorrect: 'off', spellCheck: false };
  if (kind === 'imei' || kind === 'ean') return { ...base, inputMode: 'numeric', pattern: '[0-9]*', autoCapitalize: 'off' };
  if (kind === 'serial') return { ...base, inputMode: 'text', autoCapitalize: 'characters' };
  return { ...base, inputMode: 'text', autoCapitalize: 'sentences' };
}

/**
 * Compara o que está no campo com o que o código de barras da etiqueta leu.
 * @param {{status?: string, barcode?: string|null}|null|undefined} barcodeField resultado salvo pela API
 * @param {string} value valor atual do campo
 * @returns {{ state: 'match' | 'differs', value: string } | null} null quando as barras não leram este campo
 */
export function barcodeHint(barcodeField, value) {
  const barcode = String(barcodeField?.barcode ?? '').trim();
  if (!barcode) return null;
  const normalize = (text) => String(text ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
  return normalize(value) === normalize(barcode) ? { state: 'match', value: barcode } : { state: 'differs', value: barcode };
}

/** Link para achar a unidade já cadastrada pelo IMEI/serial que bateu. */
export function registeredUnitLink(issue) {
  if (!issue || issue.code !== 'already_registered') return null;
  const search = String(issue.matched_value ?? '').trim();
  return search ? `/admin/serializados?search=${encodeURIComponent(search)}` : null;
}

/**
 * Filtra o que a câmera leu para o tipo de campo.
 * imei: toda sequência de 15 dígitos válida (Luhn) — DataMatrix pode trazer várias;
 * ean: GTIN válido; serial: texto lido que não é IMEI nem EAN.
 * @param {'imei' | 'ean' | 'serial'} kind
 * @param {Array<{ text: string, y?: number }>} reads leituras (y = posição vertical, para ordenar de cima para baixo)
 * @returns {string[]} valores únicos, na ordem da etiqueta
 */
export function pickScannedValues(kind, reads) {
  const ordered = [...(Array.isArray(reads) ? reads : [])]
    .filter(read => read && String(read.text ?? '').trim())
    .sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0));
  const out = [];
  const push = value => { if (value && !out.includes(value)) out.push(value); };
  for (const read of ordered) {
    const text = String(read.text).trim();
    const digits = onlyDigits(text);
    if (kind === 'imei') {
      for (const match of text.matchAll(/\d{15,}/g)) {
        for (let start = 0; start + 15 <= match[0].length; start += 15) {
          const candidate = match[0].slice(start, start + 15);
          if (isValidImei(candidate)) push(candidate);
        }
      }
    } else if (kind === 'ean') {
      if (/^\d+$/.test(text) && isValidGtin(digits)) push(digits);
    } else if (kind === 'serial') {
      const isImei = /^\d{15}$/.test(text) && isValidImei(text);
      const isEan = /^\d+$/.test(text) && isValidGtin(text);
      const clean = text.replace(/\s+/g, '').toUpperCase();
      // Só números com 15 dígitos (IMEI lido errado) ou curtos (sufixos de DataMatrix) não são serial.
      const digitsOnlyNoise = /^\d+$/.test(clean) && (clean.length === 15 || clean.length <= 8);
      if (!isImei && !isEan && !digitsOnlyNoise && clean.length >= 8 && clean.length <= 40 && /^[0-9A-Z/\-_.]+$/.test(clean)) push(clean);
    }
  }
  return out;
}

const UNIT_STATUS_LABEL = Object.freeze({
  available: 'disponível',
  reserved: 'reservado',
  sold: 'vendido',
  scrapped: 'descartado',
  rma: 'em RMA',
  hidden: 'oculto',
});

/**
 * Aviso curto de aparelho já cadastrado: "Já cadastrado em 05/08/2026 — vendido (Realme C71)".
 * @param {{ status?: string, created_at?: string | Date, product_name?: string }} unit
 */
export function describeRegisteredUnitShort(unit) {
  const raw = unit?.created_at;
  const date = raw ? (raw instanceof Date ? raw : new Date(String(raw).replace(' ', 'T'))) : null;
  const when = date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Recife' }).format(date)
    : '';
  const status = UNIT_STATUS_LABEL[String(unit?.status || '')] || String(unit?.status || '').trim();
  const product = String(unit?.product_name || '').trim();
  return `Já cadastrado${when ? ` em ${when}` : ''}${status ? ` — ${status}` : ''}${product ? ` (${product})` : ''}`;
}

/** Quando vale consultar o cadastro: IMEI completo (15 dígitos) ou serial com tamanho de serial. */
export function shouldLookupIdentifier(kind, value) {
  const text = String(value ?? '').trim();
  if (kind === 'imei') return /^\d{15}$/.test(text);
  if (kind === 'serial') return text.replace(/\s+/g, '').length >= 6;
  return false;
}

// ---------- etiqueta-texto-v1 (11/12/2026) ----------
// Dono: "alguns celulares não vem o código, vem o texto" + "ele pode ler toda a etiqueta e eu somente escolher o que é o que, ele deve
// identificar os imei 1 e 2, mas em alguns casos pode falhar ou trocar, assim eu posso só escolher". O celular lê o texto da etiqueta
// (OCR no próprio navegador) e esta função acha os números que passam na conferência e sugere o papel de cada um.

// Letras que a leitura de texto confunde com números, só dentro de pedaços que são quase todos números.
const TROCA_OCR = { O: '0', o: '0', D: '0', Q: '0', I: '1', l: '1', '|': '1', '!': '1', i: '1', Z: '2', z: '2', S: '5', s: '5', B: '8', G: '6', b: '6', g: '9', T: '7' };
function digitosOcr(token) {
  const t = String(token);
  const nums = (t.match(/\d/g) || []).length;
  const letras = (t.match(/[A-Za-z|!]/g) || []).length;
  if (!nums || letras > Math.max(1, Math.floor(nums * 0.25))) return null; // pedaço de texto, não de número
  return [...t].map((c) => (/\d/.test(c) ? c : TROCA_OCR[c] ?? '')).join('');
}

const ROTULO_IMEI2 = /\b(?:imei|meid)\s*[-_.]?\s*(?:2|ii)\b|\bimei\s*\(?\s*sim\s*2\)?/i;
const ROTULO_IMEI = /\b(?:imei|meid)\b/i;
const ROTULO_SERIAL = /\b(?:s\s*\/\s*n|sn|serial(?:\s*(?:no|n[ºo°]|number))?|n[ºo°]?\s*de\s*s[ée]rie|s[ée]rie)\b\s*[:.#-]?\s*/i;
const ROTULO_EAN = /\b(?:ean|gtin|upc|c[óo]d(?:igo)?\.?\s*(?:de\s*)?barras)\b/i;
const TIRA_ROTULOS = /\b(?:imei|meid)\s*[-_.]?\s*(?:1|2|ii|i)?\b|\(?\s*sim\s*[12]\s*\)?|\b(?:ean|gtin|upc)\b|c[óo]d(?:igo)?\.?\s*(?:de\s*)?barras/gi;

/** Sequências de dígitos da linha: grupos de números vizinhos ("865643 073183 569") viram uma sequência só. */
function sequencias(linha) {
  const tokens = linha.replace(TIRA_ROTULOS, ' ').split(/[\s:;,#=]+/).filter(Boolean);
  const out = [];
  let atual = '';
  for (const tok of tokens) {
    const d = digitosOcr(tok);
    if (d) { atual += d; out.push(d); } else { if (atual) out.push(atual); atual = ''; }
  }
  if (atual) out.push(atual);
  return [...new Set(out)];
}

/**
 * Texto da etiqueta → sugestão {imei1, imei2, serial, ean} + todos os candidatos, para o usuário trocar o que sair errado.
 * @param {string} texto texto lido da etiqueta (linhas)
 */
export function lerEtiqueta(texto) {
  // linha com mais de um rótulo de IMEI ("IMEI(SIM1) … IMEI(SIM2) …") vira um pedaço por rótulo
  const linhas = String(texto ?? '').replace(/\r/g, '').split('\n').flatMap((l) => l.split(/(?=\b(?:imei|meid)\b)/i)).map((l) => l.trim()).filter(Boolean);
  const imeis = []; // {valor, papel: 'imei1'|'imei2'|null}
  const eans = [];
  const seriais = [];
  const add = (lista, item) => { if (!lista.some((x) => x.valor === item.valor)) lista.push(item); };
  for (const linha of linhas) {
    const papel = ROTULO_IMEI2.test(linha) ? 'imei2' : ROTULO_IMEI.test(linha) ? 'imei1' : null;
    const serialLinha = ROTULO_SERIAL.exec(linha);
    if (!serialLinha) for (const d of sequencias(linha)) {
      if (d.length % 15 === 0) for (let i = 0; i < d.length; i += 15) { const c = d.slice(i, i + 15); if (isValidImei(c)) add(imeis, { valor: c, papel: d.length === 15 ? papel : null }); }
      else if ([8, 12, 13, 14].includes(d.length) && isValidGtin(d) && (d.length >= 12 || ROTULO_EAN.test(linha))) add(eans, { valor: d });
    }
    if (serialLinha) {
      const resto = linha.slice(serialLinha.index + serialLinha[0].length).replace(/^[:.#\s-]+/, '');
      const tok = (resto.match(/[0-9A-Za-z/\-_.]{6,40}/) || [''])[0].toUpperCase();
      if (tok && !isValidImei(tok) && !isValidGtin(tok)) add(seriais, { valor: tok });
    }
  }
  // papel: o rótulo da linha vale; sem rótulo, a ordem da etiqueta (de cima para baixo)
  const imei2r = imeis.find((x) => x.papel === 'imei2') || null;
  const imei1 = imeis.find((x) => x.papel === 'imei1' && x !== imei2r) || imeis.find((x) => !x.papel && x !== imei2r) || imeis.find((x) => x !== imei2r) || null;
  const imei2 = imei2r && imei2r !== imei1 ? imei2r : (imeis.find((x) => x !== imei1) || null);
  return {
    sugestao: { imei1: imei1?.valor || '', imei2: imei2?.valor || '', serial: seriais[0]?.valor || '', ean: eans[0]?.valor || '' },
    candidatos: [
      ...imeis.map((x) => ({ valor: x.valor, tipo: 'imei' })),
      ...seriais.map((x) => ({ valor: x.valor, tipo: 'serial' })),
      ...eans.map((x) => ({ valor: x.valor, tipo: 'ean' })),
    ],
  };
}

/** Papéis que cada tipo pode ocupar (para o usuário trocar). */
export const PAPEIS_ETIQUETA = Object.freeze({ imei1: ['imei'], imei2: ['imei'], serial: ['serial'], ean: ['ean'] });

// foto-etiqueta-v1 (11/12/2026, dono: "quase 50 cm da imagem e fica borrado e não lê"): a foto do app de câmera (foco de perto,
// resolução cheia) passa pelos DOIS leitores: códigos de barras (valem mais: não erram dígito) e texto (para o que só vem escrito).
/**
 * @param {Array<{ text: string, y?: number }>} codigos leituras de código de barras da foto
 * @param {string} texto texto lido da foto (OCR)
 */
export function juntarLeituras(codigos, texto) {
  const porTexto = lerEtiqueta(texto);
  const ordenados = [...(Array.isArray(codigos) ? codigos : [])].filter((c) => c && String(c.text ?? '').trim()).sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0));
  const imeis = [], eans = [], seriais = [];
  const add = (l, v) => { if (v && !l.includes(v)) l.push(v); };
  for (const c of ordenados) {
    const t = String(c.text).trim();
    const d = onlyDigits(t);
    if (/^\d+$/.test(t) && d.length % 15 === 0) { for (let i = 0; i < d.length; i += 15) if (isValidImei(d.slice(i, i + 15))) add(imeis, d.slice(i, i + 15)); continue; }
    if (/^\d+$/.test(t) && isValidGtin(t)) { add(eans, t); continue; }
    const limpo = t.replace(/\s+/g, '').toUpperCase();
    if (/^[0-9A-Z/\-_.]{8,30}$/.test(limpo) && /[A-Z]/.test(limpo) && /\d/.test(limpo)) add(seriais, limpo);
  }
  const s = porTexto.sugestao;
  // IMEI: rótulo do texto decide a ordem quando bate com o código de barras; senão, a ordem dos códigos na foto
  const imeiTexto = [s.imei1, s.imei2].filter(Boolean);
  const todosImeis = [...imeis, ...imeiTexto.filter((v) => !imeis.includes(v))];
  let imei1 = s.imei1 && todosImeis.includes(s.imei1) ? s.imei1 : todosImeis[0] || '';
  let imei2 = s.imei2 && s.imei2 !== imei1 ? s.imei2 : todosImeis.find((v) => v !== imei1) || '';
  const serialTexto = porTexto.candidatos.filter((c) => c.tipo === 'serial').map((c) => c.valor);
  const todosSeriais = [...serialTexto, ...seriais.filter((v) => !serialTexto.includes(v))];
  const todosEans = [...eans, ...porTexto.candidatos.filter((c) => c.tipo === 'ean' && !eans.includes(c.valor)).map((c) => c.valor)];
  return {
    sugestao: { imei1, imei2, serial: s.serial || todosSeriais[0] || '', ean: todosEans[0] || '' },
    candidatos: [
      ...todosImeis.map((valor) => ({ valor, tipo: 'imei' })),
      ...todosSeriais.map((valor) => ({ valor, tipo: 'serial' })),
      ...todosEans.map((valor) => ({ valor, tipo: 'ean' })),
    ],
  };
}
