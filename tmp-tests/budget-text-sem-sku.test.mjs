// orcamento-sem-sku-v1 (26/12/2026, dono: "dessa lista, tem que sair o sku"): o orçamento copiado do carrinho mostrava "A07 - AXXX0002".
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'budget-sku-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const real = (f) => pathToFileURL(path.join(ROOT, f)).href;
const transpile = (f) => ts.transpileModule(fs.readFileSync(path.join(ROOT, f), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
fs.writeFileSync(path.join(dir, 'stubs.mjs'), `
export const formatPrice = (c) => 'R$ ' + (c / 100).toFixed(2);
export const calculateInstallments = async (t) => [{ installments: 1, value: t, total: t }, { installments: 12, value: Math.round(t / 12), total: t }];
export const vpsApiService = { getProducts: async () => globalThis.__rows };`);
fs.writeFileSync(path.join(dir, 'specs.mjs'), transpile('utils/productSpecUtils.ts'));
fs.writeFileSync(path.join(dir, 'cart.mjs'), transpile('utils/cartShareUtils.ts')
  .replaceAll("'@/services/installmentCalculator'", "'./stubs.mjs'").replaceAll("'@/services/vpsApiService'", "'./stubs.mjs'")
  .replaceAll("'@/utils/productSpecUtils'", "'./specs.mjs'")
  .replaceAll("'@/services/productGroupingCore.js'", `'${real('services/productGroupingCore.js')}'`)
  .replaceAll("'@/utils/sharedMessageFormatting'", `'${real('utils/sharedMessageFormatting.js')}'`));
const { generateBudgetText, generateFullCalculatorText } = await import(pathToFileURL(path.join(dir, 'cart.mjs')).href);

const a07 = (n, color, ram, storage, price) => ({ id: 'p' + n, sku: `AXXX0002-0${n}`, parent_id: 'pai', parent_name: 'A07 - AXXX0002', model_id: 'm', name: `A07 - ${color} / ${ram} / ${storage} - AXXX0002-0${n}`, slug: `a07-${n}`, price_retail: price, stock_quantity: 1, specs: { color, ram, storage } });
const semSku = (texto) => {
  assert.doesNotMatch(texto.replace(/https:\S+/g, ''), /[A-Z]{4}\d{4}/);
  const link = new URL(texto.match(/https:\S+\/c\?\S+/)[0]);
  assert.equal(link.searchParams.get('p'), 'A07');
  const q = link.searchParams.get('q');
  if (q) assert.doesNotMatch(Buffer.from(q, 'base64url').toString(), /AXXX/, 'nem na página da simulação');
};

test('o caso do print: A07 em duas memórias sai sem o SKU, no texto e no link da simulação', async () => {
  globalThis.__rows = [a07(1, 'Verde', '4GB', '128GB', 85000), a07(4, 'Preto', '8GB', '256GB', 119900)];
  const texto = await generateBudgetText([{ product: globalThis.__rows[0], unit_price: 85000, quantity: 1 }]);
  assert.match(texto, /^1\. A07$/m);
  assert.match(texto, /^2\. A07$/m);
  assert.match(texto, /8GB\/256GB/);
  semSku(texto);
});
test('a simulação de pagamento também sai sem o SKU', async () => {
  globalThis.__rows = [a07(1, 'Verde', '4GB', '128GB', 85000)];
  const texto = await generateFullCalculatorText([{ product: globalThis.__rows[0], unit_price: 85000, quantity: 1 }],
    { totalBudgetCents: 85000, includeCalculatorLink: true, mixedPaymentState: { cashCents: 0, cardCents: 85000, cardOptions: [{ installments: 12, monthlyValue: 7083, totalWithFee: 85000 }] } });
  assert.match(texto, /📱 \*A07\*/);
  semSku(texto);
});
test('sem família: tira só o SKU do próprio produto e mantém o código que faz parte do nome', async () => {
  const nome = async (p) => (await generateBudgetText([{ product: { id: 'x', specs: {}, ...p }, unit_price: 1000, quantity: 1 }], { expandSiblingVariants: false })).match(/^1\. (.*)$/m)[1];
  assert.equal(await nome({ sku: 'RLD1210', name: 'Fonte de Alimentação 12V 1.0A Bivolt - Ruider RLD1210' }), 'Fonte de Alimentação 12V 1.0A Bivolt - Ruider RLD1210');
  assert.equal(await nome({ sku: 'YS-28BRA', parent_id: 'c', parent_name: 'Carregador Pro 20W YS-28', name: 'Carregador Pro 20W YS-28 Cor:Branco', specs: { color: 'Branco' } }), 'Carregador Pro 20W YS-28');
  assert.equal(await nome({ sku: 'XXXX0001', name: '60X - XXXX0001' }), '60X');
});
