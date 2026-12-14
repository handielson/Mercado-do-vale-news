'use strict';
// payjoy-fora-v1 (14/12/2026): PayJoy fora do ar. Roda o "Dividir mensagens" do candidato (MDV_N8N_SALES_SNAPSHOT) com as
// respostas reais da PayJoy: tem que sair o aviso; a lista de formas de pagamento fica com o boleto "fora do ar".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { patchWorkflow, MARK, AVISO, LINHA_BOLETO } = require('../scripts/n8n-payjoy-fora.cjs');

const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const skip = !snapshot && 'sem snapshot do n8n';
const avisoTexto = AVISO.split('||');

function filtro(workflow) {
  const code = workflow.nodes.find((n) => n.name === 'Dividir mensagens').parameters.jsCode;
  const i = code.indexOf('const PAYJOY_FORA_V1'); const j = code.indexOf('const text = payjoyForaV1');
  assert.ok(i >= 0 && j > i, 'filtro payjoy-fora-v1 ausente');
  return new Function(code.slice(i, j) + 'return payjoyForaV1;')();
}

const LISTA = 'Você pode pagar com: 😊||💠 Pix||🏦 Transferência bancária||💵 Dinheiro||💳 Cartão de débito||💳 Cartão de crédito||🧾 Boleto — financiamento de celular via PayJoy|||O financiamento pela PayJoy está sujeito à análise de crédito.||📅 Na PayJoy as parcelas são quinzenais (a cada 15 dias).||Quer que eu envie o link para você fazer a análise? 🔗';
const LINK = 'Claro! 😊 Você faz a análise diretamente com a PayJoy e preenche seus dados no site deles, pelo link abaixo: 👇|||https://exemplo.payjoy.com/loja|||Quando sua análise for aprovada, a PayJoy mostra o valor aprovado e o percentual de entrada.';
const APROVADA = 'Esses são os aparelhos dentro do valor aprovado. Se quiser um mais caro, é só dar a diferença na entrada. Qual você prefere? 😊';
const PARCELAMENTO = 'Estas são as formas de pagamento e parcelamento 👇[[BR]][[BR]]💳 Cartão em até 12x||🚫 Não aceitamos cartão virtual[[BR]][[BR]]Via Boleto: também temos financiamento de celulares pela PayJoy, com parcelas pagas por boleto ou Pix. 😊||A entrada, as parcelas e o custo total dependem da proposta após a análise de crédito da PayJoy.||Quer que eu envie o link para você fazer a análise?';

test('payjoy-fora-v1: patch idempotente, só no Dividir mensagens e no agendamento', { skip }, () => {
  const atual = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const cand = patchWorkflow(atual);
  assert.deepEqual(patchWorkflow(cand), cand);
  assert.ok(JSON.stringify(cand).includes(MARK));
  const ag = cand.nodes.find((n) => n.name === 'PayJoy - Agendar retorno?').parameters.conditions.conditions[0].leftValue;
  assert.match(ag, /^=\{\{ false \/\* payjoy-fora-v1/);
});

test('payjoy-fora-v1: link, análise e lista aprovada viram o aviso; lista de pagamento mostra boleto fora do ar', { skip }, () => {
  const atual = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const f = filtro(JSON.stringify(atual).includes(MARK) ? atual : patchWorkflow(atual));
  assert.equal(f(LINK), AVISO);
  assert.equal(f(APROVADA), AVISO);
  const lista = f(LISTA);
  assert.ok(lista.includes(LINHA_BOLETO) && lista.includes('💠 Pix') && lista.includes('💳 Cartão de crédito'));
  assert.doesNotMatch(lista, /payjoy|envie o link|quinzena/i);
  const parc = f(PARCELAMENTO);
  assert.ok(parc.includes('💳 Cartão em até 12x') && parc.includes(LINHA_BOLETO));
  assert.doesNotMatch(parc, /payjoy|envie o link/i);
  const normal = 'Temos o Redmi 15 8/256 por R$ 1.349,00 no Pix.||Quer ver as cores?';
  assert.equal(f(normal), normal);
  assert.ok(avisoTexto[0].includes('fora do ar'));
});
