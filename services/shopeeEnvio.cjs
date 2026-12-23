'use strict';
// shopee-envio-v1 (22/12/2026, dono: "colocar uma informação para diferenciar quando uma entrega direta e flex da Shopee das outras",
// "na bancada, na mensagem do grupo e na impressão do comprovante"). O nome vem da própria Shopee (shipping_carrier).
// Em 22/12/2026 as contas tinham só "Correios" (90006/90003) e "Entrega Direta" (90022); Flex e Turbo ficam prontos se ela criar.
/** Nome para destacar, ou '' quando o envio é o comum (Correios, Shopee Xpress...). */
function envioEspecial(...nomes) {
  const t = nomes.map((n) => String(n || '')).join(' ');
  if (/\bflex\b/i.test(t)) return 'SHOPEE FLEX';
  if (/\bturbo\b/i.test(t)) return 'ENTREGA TURBO';
  if (/entrega\s+direta/i.test(t)) return 'ENTREGA DIRETA';
  return '';
}
module.exports = { envioEspecial };
