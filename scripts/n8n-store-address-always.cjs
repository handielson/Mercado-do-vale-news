'use strict';

// store-address-always-v1 (01/12/2026, nó "Dividir mensagens"): defeito do endereço da loja.
// Caso real (Vanusa, execução 78848): rajada "Precisa de que" / "Onde fica essa lojo" / "Loja", junto com dúvida da PayJoy.
// O classificador viu "localizacao_loja", mas a dúvida da PayJoy ganhou a rota e a IA geral (sem o endereço no contexto)
// respondeu "Sobre a localização da loja, vou confirmar essa informação para você."
// Regra: se o cliente perguntou onde fica a loja / o endereço (mesmo misturado com outra pergunta) e a resposta não traz o
// endereço, o robô tira a frase de "vou confirmar/posso confirmar" sobre localização e manda o endereço real (company_settings)
// e o link do Maps, no mesmo formato da retirada ("📍 Nosso endereço: …" / "📍 Localização da loja: …").
// Respostas que já trazem o endereço (especialista de localização, retirada) não mudam; sem endereço cadastrado, nada muda.
const MARK = 'store-address-always-v1';
const NODE = 'Dividir mensagens';
const NODES = [NODE];

const ANCHOR = 'const parts = String(text)\n';
const BLOCK = String.raw`// ${MARK}: pergunta de endereço/localização da loja sempre leva o endereço real e o link do Maps.
const storeAddressFixV1 = (raw) => {
  try {
    const out = String(raw || '');
    if (!out.trim()) return out;
    let settings = {};
    try { settings = $('Vendas - Buscar Configuracoes Loja').first().json || {}; } catch (_) {}
    if (!settings.address_street) { try { settings = { ...settings, ...($('Loja - Buscar Dados Empresa').first().json || {}) }; } catch (_) {} }
    let conv = '';
    try { conv = String($('Controle Bot - Aplicar Controle').first().json.conversation || ''); } catch (_) {}
    if (!conv) conv = String(source.conversation || '');
    let classified = false;
    try { classified = String($('Parse Classificacao').first().json.intencao || '') === 'localizacao_loja'; } catch (_) {}
    const plain = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const asks = conv.split(/\n+/).map(plain).some((line) => {
      if (/\b(?:entreg\w*|frete|cep|motoboy|meu endereco|minha casa|meu bairro|compartilhad\w*)\b/.test(line) || /^\[[^\]]*\]$/.test(line.trim())) return false;
      if (/\b(?:endereco|localizacao)\b/.test(line) && !/\b(?:meu|minha)\b/.test(line)) return true;
      if (/\bcomo (?:chego|chegar|faco pra chegar)\b/.test(line)) return true;
      const where = line.match(/\bonde (?:fica|e|eh|esta|ficam|estao|voces ficam|vcs ficam)\b(.*)$/);
      return Boolean(where && (/\b(?:loja|lojo|lojinha|voces|vcs|empresa|ai)\b/.test(where[1]) || !/[a-z]{3,}/.test(where[1])));
    });
    if (!asks && !classified) return out;
    const word = (value) => String(value || '').replace(/\s+/g, ' ').trim().toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, s, c) => s + c.toUpperCase());
    const street = String(settings.address_street || '').trim();
    const address = street ? [
      [word(street), String(settings.address_number || '').trim()].filter(Boolean).join(', '),
      word(settings.address_complement), word(settings.address_neighborhood),
      [word(settings.address_city), String(settings.address_state || '').trim().toUpperCase()].filter(Boolean).join('/'),
      settings.address_zip_code ? 'CEP ' + String(settings.address_zip_code).trim() : '',
    ].filter(Boolean).join(' - ') : String(settings.address || '').trim();
    if (!address) return out;
    const rawAddress = street ? [[settings.address_street, settings.address_number].filter(Boolean).join(', '), settings.address_complement || '',
      settings.address_neighborhood || '', [settings.address_city, settings.address_state].filter(Boolean).join('/')].filter(Boolean).join(' - ') : address;
    const maps = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(rawAddress);
    const outPlain = plain(out);
    if (/nosso endereco|maps\.google|google\.com\/maps/.test(outPlain) || (street && outPlain.includes(plain(street)))) return out;
    // tira a frase que adia a localização ("vou confirmar", "posso confirmar", "vou verificar"…)
    const delays = /\b(?:confirm\w*|verific\w*|chec\w*|consult\w*|retorn\w*|equipe)\b/;
    const about = /\b(?:localiza\w*|endereco|onde fica|mapa|rota)\b/;
    const cleaned = out.split('|||').map((part) => part.split(/((?<=[.!?…])\s+|\n|\|\||\[\[BR\]\])/)
      .filter((piece) => !(about.test(plain(piece)) && delays.test(plain(piece)))).join('')
      .replace(/(?:\s*(?:\|\||\[\[BR\]\]|\n))+\s*$/, '').replace(/^\s*(?:\|\||\[\[BR\]\]|\n)+/, '').trim()).filter(Boolean);
    return [...cleaned, '📍 Nosso endereço: ' + address, '📍 Localização da loja: ' + maps].join('|||');
  } catch (_) { return raw; }
};
const parts = String(storeAddressFixV1(text))
`;

function patchCode(code) {
  if (code.includes(MARK)) return code;
  const n = code.split(ANCHOR).length - 1;
  if (n !== 1) throw new Error(`${MARK}: âncora encontrada ${n} vezes`);
  const next = code.replace(ANCHOR, () => BLOCK);
  new Function('$json', '$', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const node = next.nodes.find((n) => n.name === NODE);
  if (!node) throw new Error(`${MARK}: nó ${NODE} não encontrado`);
  node.parameters.jsCode = patchCode(node.parameters.jsCode);
  return next;
}

module.exports = { MARK, NODE, NODES, patchWorkflow, patchCode };
