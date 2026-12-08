'use strict';
// greeting-surname-v1 (08/12/2026): "Olá, Handielson Amorim! 😊" da IA não pode deixar "Amorim! 😊" sozinho depois da saudação.
const test = require('node:test');
const assert = require('node:assert/strict');
const { patchWorkflow, patchDividir, MARK, OLD } = require('../scripts/n8n-greeting-surname.cjs');

// trecho igual ao nó "Dividir mensagens" de produção (greeting-courtesy-v1 + greeting-name-v1), só o necessário para a regra
const ORIGINAL = `
const escapeGreetingRegex = (value) => String(value || '').replace(/[.*+?^\${}()|[\\]\\\\]/g, '\\\\$&');
const courtesyFirstNameV1 = (() => {
  const first = String(savedName || '').trim().split(/\\s+/)[0] || '';
  return /^[A-Za-zÀ-ÿ'-]{2,12}$/.test(first) ? first.charAt(0).toUpperCase() + first.slice(1).toLowerCase() : '';
})();
const courtesyLineV1 = currentGreeting + (courtesyFirstNameV1 ? ', ' + courtesyFirstNameV1 : '') + '! Tudo bem? 😊';
const courtesyLeadRegexV1 = new RegExp('^\\\\s*(?:(?:😊|👋|🙂|😀|😃|🤗)\\\\s*)?(?:ol[aá]|oi|bom dia|boa tarde|boa noite)'
  ${OLD}
  + '\\\\s*[!,.]*\\\\s*(?:(?:😊|👋|🙂|😀|😃|🤗)\\\\s*)?(?:tudo bem\\\\??|tudo [oó]timo[^!?.]*[!?.]?)?\\\\s*(?:(?:😊|👋|🙂)\\\\s*)?', 'i');
const msg = aiFirst;
const lead = msg.match(courtesyLeadRegexV1);
const rest = lead && lead[0].trim() ? msg.slice(lead[0].length).replace(/^[\\s,!.]+/, '').trim() : msg;
return { line: courtesyLineV1, rest };
`;
const run = (code, savedName, aiFirst) => new Function('savedName', 'currentGreeting', 'aiFirst', code)(savedName, 'Bom dia', aiFirst);

test('caso de 08/12: antes sobrava "Amorim! 😊"; agora a saudação da IA sai inteira', () => {
  assert.equal(run(ORIGINAL, 'Handielson Amorim', 'Olá, Handielson Amorim! 😊').rest, 'Amorim! 😊', 'reproduz o erro');
  const novo = patchDividir(ORIGINAL);
  assert.match(novo, new RegExp(MARK));
  const r = run(novo, 'Handielson Amorim', 'Olá, Handielson Amorim! 😊');
  assert.equal(r.rest, ''); assert.equal(r.line, 'Bom dia, Handielson! Tudo bem? 😊');
});

test('sobrenome em outra caixa, dois sobrenomes e texto depois da saudação', () => {
  const novo = patchDividir(ORIGINAL);
  assert.equal(run(novo, 'Ginaldo França', 'Bom dia, Ginaldo FRANÇA! 😊 Sou a Val, da equipe do Mercado do Vale.').rest, 'Sou a Val, da equipe do Mercado do Vale.');
  assert.equal(run(novo, 'Maria da Silva', 'Olá, Maria da Silva! Tudo bem?').rest, '');
  assert.equal(run(novo, 'Maria', 'Olá, Maria! Amorim é o seu sobrenome?').rest, 'Amorim é o seu sobrenome?', 'sem sobrenome salvo, nada muda');
  assert.equal(run(novo, '', 'Olá! Tudo bem?').rest, '');
});

test('patch: idempotente e só no nó Dividir mensagens', () => {
  const wf = { nodes: [{ name: 'Dividir mensagens', parameters: { jsCode: ORIGINAL } }, { name: 'Outro', parameters: { jsCode: 'x' } }] };
  const a = patchWorkflow(wf);
  assert.deepEqual(patchWorkflow(a), a);
  assert.equal(a.nodes[1].parameters.jsCode, 'x');
  assert.equal(wf.nodes[0].parameters.jsCode, ORIGINAL, 'não altera o original');
  assert.throws(() => patchDividir('sem a regra'), /encontrado 0x/);
});
