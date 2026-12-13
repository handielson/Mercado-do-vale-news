'use strict';

// llm-loop-guard-v1 (13/12/2026, dono "Sim" às 4 propostas do caso Naiara, 74 8129-2353, execução 80458 de 12/12):
// o "OpenAI Vendas" (gpt-6-luna) entrou em loop: 128 mil tokens de "</|assistant|>" em 489 s; o cliente recebeu o texto com o lixo
// e a promessa "vou te mostrar as disponíveis" sem a lista (a lista tinha ido na noite anterior e foi suprimida como repetida).
//  1) Os 3 modelos (Vendas, Classificador, Chat Model): no máximo 800 tokens de resposta (loop para em segundos).
//  2) "Vendas - Compor Resposta IA": tira marcas de modelo (</|assistant|>, <|im_end|>…) e linhas repetidas antes de enviar;
//     sem texto aproveitável → a lista (ou o erro de antes, que vai para a equipe).
//  3) A IA prometeu a lista e o catálogo não foi junto (suprimido por repetição) → a lista vai junto ("Vendas - Contexto Produtos"
//     guarda a lista suprimida em suppressedCatalogOutputV1).

const MARK = 'llm-loop-guard-v1';
const NODE_COMPOR = 'Vendas - Compor Resposta IA';
const NODE_CONTEXTO = 'Vendas - Contexto Produtos';
const MODEL_NODES = ['OpenAI Vendas', 'OpenAI Classificador', 'OpenAI Chat Model'];
const NODES = [NODE_CONTEXTO, NODE_COMPOR, ...MODEL_NODES];
const MAX_TOKENS = 800;

function once(code, before, after, label) {
  const count = code.split(before).length - 1;
  if (count !== 1) throw new Error(`${label}: âncora encontrada ${count} vezes`);
  return code.replace(before, () => after);
}

const CONTEXTO_BEFORE = '    structuredFilterNeedsHandoffV288,\n';
const CONTEXTO_AFTER = CONTEXTO_BEFORE
  + "    suppressedCatalogOutputV1: suppressRepeatedCatalogV342 ? [...quoteMessages].filter(Boolean).join('[[MSG]]') : '', // " + MARK + ': a lista suprimida por repetição, para quando a IA prometer a lista\n';

const COMPOR_BEFORE = "const aiOutput = String($json.output || '').trim();\nif (!aiOutput) throw new Error('Especialista de vendas retornou resposta vazia');\n";
const COMPOR_AFTER = [
  '// ' + MARK + ': tira marcas de modelo e linhas repetidas (loop da IA) antes de mandar ao cliente',
  'const cleanAiOutputV1 = (value) => {',
  "  let text = String(value || '')",
  "    .replace(/<\\/?\\s*\\|?\\s*(?:assistant|user|system|im_start|im_end|endoftext|eot_id|end_of_turn|start_of_turn)\\s*\\|?\\s*>/gi, '')",
  "    .replace(/<\\|[^|<>\\n]{1,30}\\|>/g, '');",
  '  const seen = new Map(); const out = [];',
  "  for (const line of text.split('\\n')) {",
  '    const key = line.trim();',
  "    if (!key) { if (out.length && out[out.length - 1].trim() !== '') out.push(''); continue; }",
  '    const n = (seen.get(key) || 0) + 1; seen.set(key, n);',
  '    if (n > 2) continue;',
  '    out.push(line);',
  '  }',
  "  text = out.join('\\n').trim();",
  "  if (text.length > 1800) text = text.slice(0, 1800).replace(/\\s+\\S*$/, '') + '…';",
  '  return text;',
  '};',
  "const aiOutput = cleanAiOutputV1($json.output);",
  "const suppressedCatalogV1 = String(source.suppressedCatalogOutputV1 || '').trim();",
  "// a IA prometeu a lista ('vou te mostrar as disponíveis'), mas o catálogo não foi junto",
  "const promisedListV1 = /\\b(?:vou (?:te |lhe )?(?:mostrar|mandar|enviar|passar|encaminhar)|seguem? (?:a |as )?(?:lista|op[cç][oõ]es)|confira (?:a lista|as op[cç][oõ]es))/i.test(aiOutput);",
  "if (!aiOutput && !String(source.deterministicCatalogOutput || '').trim() && !suppressedCatalogV1) throw new Error('Especialista de vendas retornou resposta vazia');",
  '',
].join('\n');

const OUTPUT_BEFORE = "      : aiOutput,\n    requiresSpecialistHandoff:";
const OUTPUT_AFTER = "      : ((promisedListV1 || !aiOutput) && suppressedCatalogV1 ? [aiOutput, suppressedCatalogV1].filter(Boolean).join('[[MSG]]') : aiOutput), // " + MARK + "\n    requiresSpecialistHandoff:";

function patchContexto(code) {
  if (code.includes(MARK)) return code;
  if (!code.includes('const suppressRepeatedCatalogV342 =') || !code.includes('const quoteMessages')) {
    if (!/\bquoteMessages\b/.test(code)) throw new Error('Contexto: sem quoteMessages');
  }
  return once(code, CONTEXTO_BEFORE, CONTEXTO_AFTER, 'Contexto');
}
function patchCompor(code) {
  if (code.includes(MARK)) return code;
  let out = once(code, COMPOR_BEFORE, COMPOR_AFTER, 'Compor (entrada)');
  out = once(out, OUTPUT_BEFORE, OUTPUT_AFTER, 'Compor (saída)');
  return out;
}

function patchWorkflow(workflow) {
  const next = JSON.parse(JSON.stringify(workflow));
  const find = (name) => { const n = next.nodes.find((x) => x.name === name); if (!n) throw new Error(`Nó ${name} não existe`); return n; };
  const ctx = find(NODE_CONTEXTO); ctx.parameters.jsCode = patchContexto(ctx.parameters.jsCode);
  const cmp = find(NODE_COMPOR); cmp.parameters.jsCode = patchCompor(cmp.parameters.jsCode);
  for (const name of MODEL_NODES) {
    const n = find(name);
    if (!String(n.type).includes('lmChatOpenAi')) throw new Error(`${name} não é um modelo OpenAI`);
    n.parameters.options = { ...(n.parameters.options || {}), maxTokens: MAX_TOKENS };
  }
  return next;
}

module.exports = { MARK, NODES, MODEL_NODES, NODE_COMPOR, NODE_CONTEXTO, MAX_TOKENS, patchWorkflow, patchCompor, patchContexto };
