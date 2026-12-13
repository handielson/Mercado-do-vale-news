// llm-loop-guard-v1 (13/12/2026, caso real Naiara, execução 80458 de 12/12): a IA de vendas entrou em loop ("</|assistant|>" ×128 mil
// tokens, 489 s) e o cliente recebeu o lixo e a promessa "vou te mostrar as disponíveis" sem a lista (suprimida por repetição).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
const load = () => JSON.parse(fs.readFileSync(snapshot, 'utf8'));
const node = (w, name) => w.nodes.find((n) => n.name === name);
const LIXO = '[[SAUDACAO]] Naiara, sou a Val, da equipe do Mercado do Vale 😊[[BR]]Temos várias opções de celulares em diferentes faixas de preço; vou te mostrar as disponíveis para você escolher. 📱🌟\n'
  + '</|assistant|> \n'.repeat(400);
const runCompor = (code, output, source) => new Function('$', '$json', code)((name) => ({ first: () => ({ json: source }) }), { output })[0].json;
const base = { productsInStock: [{ name: 'Redmi 15' }, { name: 'Poco C85' }], deterministicCatalogOutput: '', specificDeviceModelRequest: false };

test('v1.2.1146 caso Naiara: sem lixo de modelo e a lista prometida vai junto', { skip: !snapshot && 'sem snapshot do n8n' }, () => {
  const w = load();
  const code = node(w, 'Vendas - Compor Resposta IA').parameters.jsCode;
  const r = runCompor(code, LIXO, { ...base, suppressedCatalogOutputV1: '📱 Orçamento[[BR]]1. Redmi 15[[MSG]]🏷️ POCO[[BR]]19. Poco C85' });
  assert.doesNotMatch(r.output, /<\/?\|?assistant\|?>/, 'sem marca de modelo');
  assert.ok(r.output.length < 600, 'texto limpo e curto');
  assert.match(r.output, /vou te mostrar as disponíveis[\s\S]*\[\[MSG\]\]📱 Orçamento[\s\S]*Poco C85/, 'a lista prometida vai junto');
  // sem promessa e com resposta normal: nada muda
  const n = runCompor(code, 'Claro, Naiara! O Redmi 15 tem NFC.', { ...base, suppressedCatalogOutputV1: 'LISTA' });
  assert.equal(n.output, 'Claro, Naiara! O Redmi 15 tem NFC.');
  // só lixo e nada para mandar: continua o erro de antes (vai para a equipe)
  assert.throws(() => runCompor(code, '</|assistant|>\n</|assistant|>', { ...base, suppressedCatalogOutputV1: '' }), /resposta vazia/);
});

test('v1.2.1146 caso Naiara: os 3 modelos com limite de resposta e a lista suprimida exposta', { skip: !snapshot && 'sem snapshot do n8n' }, () => {
  const w = load();
  for (const name of ['OpenAI Vendas', 'OpenAI Classificador', 'OpenAI Chat Model']) {
    const max = Number(node(w, name).parameters.options?.maxTokens);
    assert.ok(max > 0 && max <= 800, `${name} com maxTokens (${max})`);
  }
  assert.match(node(w, 'Vendas - Contexto Produtos').parameters.jsCode, /suppressedCatalogOutputV1: suppressRepeatedCatalogV342 \?/);
});
