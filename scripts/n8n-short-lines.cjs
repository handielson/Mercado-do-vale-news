'use strict';

// short-lines-v1 (03/12/2026, regra do dono 13:05/13:06): "evite redações, use quebras de linha… em todas as respostas".
// Antes: o "Dividir mensagens" trocava as quebras de linha da IA por espaço e só quebrava em [[BR]]/||; textos fixos e da IA saíam
// em parágrafo (ex.: PayJoy, execução 79178: "Sim! Temos financiamento… 😊 A aprovação e as condições dependem…" numa linha só).
// Regras:
// 1) "Dividir mensagens" (passo final de TODA resposta do fluxo, fixa ou da IA): linha com mais de uma frase vira uma frase por linha.
//    Não mexe em linhas de produto/orçamento (📱 💰 💳 🎨 🏷️ ⭐ 📅 📲 ✨ ━, "1. …"), em linhas curtas (até 60 caracteres, ex.
//    "Boa tarde, Ana! Tudo bem? 😊"), em números ("R$ 1.829,00", "6.000 mAh"), em links nem em abreviações (Av., Sr., Dr., nº…).
// 2) Prompt do "Agente Geral - Atendimento" e do "Especialista - Vendas": regra explícita de uma ideia por linha com [[BR]].
const MARK = 'short-lines-v1';
const SPLIT = 'Dividir mensagens';
const AGENTS = ['Agente Geral - Atendimento', 'Especialista - Vendas'];
const NODES = [SPLIT, ...AGENTS];

const FN = String.raw`// ${MARK}: uma frase por linha (regra do dono: nada de parágrafo), sem mexer em orçamento, números, links e abreviações.
const shortLinesV1 = (part) => {
  try {
    return String(part || '').split('\n').map((line) => {
      const t = line.trim();
      if (t.length <= 60 || /^(?:📱|💰|💳|🎨|🏷️|⭐|📅|📲|✨|━|📍|🔗|•|-|\d{1,3}[.)]\s)/u.test(t)) return line;
      return line.replace(/(?<!\b(?:[Aa]v|[Ss]r|[Ss]ra|[Dd]r|[Dd]ra|[Pp]rof|[Nn]|[Nn]º|[Aa]prox|[Oo]bs|[Tt]el|[Ee]x|etc))([.!?…]+["”)]?(?:\s*(?:\p{Extended_Pictographic}|️|‍)+)*)\s+(?=["“(¿¡]?\p{Lu})/gu, '$1\n');
    }).join('\n');
  } catch (_) { return part; }
};
`;
const OLD_ARRAY = "if (Array.isArray($json.messages)) {\n  const messages = [...$json.messages.filter((message) => message && (message.text || message.mediaUrl)), ...suffix];";
const NEW_ARRAY = FN + "if (Array.isArray($json.messages)) {\n  const messages = [...$json.messages.filter((message) => message && (message.text || message.mediaUrl))\n    .map((message) => (message.text && !message.mediaUrl ? { ...message, text: shortLinesV1(message.text) } : message)), ...suffix]; // " + MARK;
const OLD_PARTS = "split('|||').map((part) => part.trim().replace(/\\s*\\|\\|\\s*/g, '\\n').trim()).filter(Boolean";
const NEW_PARTS = "split('|||').map((part) => shortLinesV1(part.trim().replace(/\\s*\\|\\|\\s*/g, '\\n').trim())).filter(Boolean";

const RULE = `\n\nFORMATO DAS RESPOSTAS (${MARK}, regra do dono): nada de parágrafo. Uma ideia por linha, frases curtas. Saudação numa linha; a informação principal em outra; produto em bloco (📱 modelo, 💰 à vista no PIX, 💳 cartão, 🎨 cores), uma informação por linha; a pergunta final numa linha só. Use [[BR]] para quebrar linha e [[BR]][[BR]] entre blocos. Nunca junte duas frases na mesma linha.`;

function once(code, oldText, newText, label) {
  const n = code.split(oldText).length - 1;
  if (n !== 1) throw new Error(`${MARK}: trecho "${label}" encontrado ${n} vezes`);
  return code.replace(oldText, () => newText);
}

function patchSplit(code) {
  if (code.includes(MARK)) return code;
  let next = once(code, OLD_ARRAY, NEW_ARRAY, 'mensagens prontas');
  next = once(next, OLD_PARTS, NEW_PARTS, 'partes');
  new Function('$', '$json', '$input', '$getWorkflowStaticData', next);
  return next;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const get = (name) => { const node = next.nodes.find((n) => n.name === name); if (!node) throw new Error(`${MARK}: nó ${name} não encontrado`); return node; };
  get(SPLIT).parameters.jsCode = patchSplit(get(SPLIT).parameters.jsCode);
  for (const name of AGENTS) {
    const opts = get(name).parameters.options;
    if (!opts.systemMessage.includes(MARK)) opts.systemMessage += RULE;
  }
  return next;
}

module.exports = { MARK, NODES, SPLIT, AGENTS, patchWorkflow, shortLinesSource: FN };
