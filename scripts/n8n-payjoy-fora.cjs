'use strict';

// payjoy-fora-v1 (14/12/2026) — pedido do dono: "a PAYJOY está fora do ar, substitua todo o fluxo da payjoy por esse aviso,
// depois reativamos assim que voltar, e nas formas de pagamento devemos colocar que boleto está fora do ar".
// Chave única em "Dividir mensagens" (todo texto do robô passa por ele antes do "Enviar WhatsApp"):
//  - qualquer resposta da PayJoy (link, análise, print, aprovação, entrada, parcelas) vira o aviso;
//  - a lista de formas de pagamento fica, com a linha do boleto trocada por "fora do ar";
//  - "PayJoy - Agendar retorno?" não agenda lembrete da PayJoy enquanto estiver fora.
// Para reativar: trocar PAYJOY_FORA_V1 para false (ou reverter este patch) e publicar pelo deploy-n8n-patch.

const MARK = 'payjoy-fora-v1';
const NODE_DIVIDIR = 'Dividir mensagens';
const NODE_AGENDAR = 'PayJoy - Agendar retorno?';
const NODES = [NODE_DIVIDIR, NODE_AGENDAR];

const AVISO = '⚠️ A PayJoy (compra no boleto) está fora do ar no momento.||Assim que voltar, a gente te avisa por aqui! 🙏||Enquanto isso, você pode comprar no Pix com desconto ou no cartão de crédito em até 12x na maquininha. 😊';
const LINHA_BOLETO = '🧾 Boleto: fora do ar no momento (assim que voltar, a gente avisa)';

const ANCHOR_TEXT = "const text = String(rawTextV345)\n  .replace(/(?:eu\\s+)?sou\\s+(?:o|a)\\s+assistente\\s+virtual\\s+(?:da|do)\\s+mercado\\s+do\\s+vale/gi, 'Eu sou a Val, da equipe do Mercado do Vale');\n";

const BLOCO = `// ${MARK}: PayJoy fora do ar (14/12/2026). Quando voltar: PAYJOY_FORA_V1 = false.
const PAYJOY_FORA_V1 = true;
const AVISO_PAYJOY_FORA_V1 = ${JSON.stringify(AVISO)};
const payjoyForaV1 = (entrada) => {
  const s = String(entrada || '');
  if (!PAYJOY_FORA_V1) return s;
  const fala = /payjoy|boleto|financiament|an[aá]lise de cr[eé]dito|credi[aá]rio|valor aprovado|percentual de entrada/i;
  if (!fala.test(s)) return s;
  const linhaBoleto = ${JSON.stringify(LINHA_BOLETO)};
  // trecho da PayJoy dentro de uma mensagem (oferta, link, análise, print, aprovação, entrada, parcelas quinzenais)
  const payjoyTrecho = /payjoy|financiament|an[aá]lise|cr[eé]dito aprovado|envie o link|mande o link|pelo link|link abaixo|valor aprovado|percentual de entrada|tela de aprova|print|quinzena|credi[aá]rio|payjoy\\.com|https?:\\/\\//i;
  let trocouBoleto = false, tirou = false;
  const base = s.replace(/(\\[\\[BR\\]\\]\\s*)*Via Boleto:[^|]*/gi, (m) => { trocouBoleto = true; return '[[BR]][[BR]]' + linhaBoleto; });
  const partes = base.split('|||').map((parte) => parte.split('||').map((peca) => {
    if (/^\\s*🧾/.test(peca) || /^\\s*(?:no\\s+)?boleto\\b/i.test(peca)) { trocouBoleto = true; return linhaBoleto; }
    if (peca.includes(linhaBoleto)) return peca;
    if (payjoyTrecho.test(peca) || fala.test(peca)) { tirou = true; return ''; }
    return peca;
  }).filter((peca) => peca.replace(/\\[\\[BR\\]\\]|\\s/g, '').length).join('||'))
    .filter((parte) => parte.replace(/\\[\\[BR\\]\\]|\\s/g, '').length);
  const util = partes.filter((parte) => !/^\\s*(?:claro|certo|ok|perfeito|beleza|show|sim)[!.,😊🙂\\s]*$/i.test(parte));
  if (!util.length) return AVISO_PAYJOY_FORA_V1;
  if (trocouBoleto) return partes.join('|||');
  return partes.join('|||') + (tirou ? '|||' + AVISO_PAYJOY_FORA_V1 : '');
};
const text = payjoyForaV1(textAntesPayjoyForaV1);
`;

function once(code, before, after, label) {
  const count = code.split(before).length - 1;
  if (count !== 1) throw new Error(`${label}: âncora encontrada ${count} vezes`);
  return code.replace(before, () => after);
}

function patchDividir(code) {
  if (code.includes(MARK)) return code;
  const renamed = ANCHOR_TEXT.replace('const text = ', 'const textAntesPayjoyForaV1 = ');
  return once(code, ANCHOR_TEXT, renamed + BLOCO, 'Dividir mensagens');
}

function patchAgendar(node) {
  const cond = node.parameters?.conditions?.conditions?.[0];
  if (!cond || typeof cond.leftValue !== 'string') throw new Error('Condição do agendamento ausente');
  if (cond.leftValue.includes(MARK)) return;
  if (!cond.leftValue.startsWith('={{')) throw new Error('Condição do agendamento inesperada');
  cond.leftValue = `={{ false /* ${MARK}: PayJoy fora do ar, sem lembrete */ && (` + cond.leftValue.slice(3).replace(/}}\s*$/, '') + ') }}';
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const div = next.nodes.find((item) => item.name === NODE_DIVIDIR);
  if (!div?.parameters?.jsCode) throw new Error(`Code node ausente: ${NODE_DIVIDIR}`);
  div.parameters.jsCode = patchDividir(div.parameters.jsCode);
  const ag = next.nodes.find((item) => item.name === NODE_AGENDAR);
  if (!ag) throw new Error(`Nó ausente: ${NODE_AGENDAR}`);
  patchAgendar(ag);
  return next;
}

module.exports = { MARK, NODES, AVISO, LINHA_BOLETO, patchWorkflow, patchDividir };
