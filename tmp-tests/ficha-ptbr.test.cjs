'use strict';
// ficha-ptbr-v1 (07/12/2026, pedido do dono): página do produto, card do catálogo e robô 100% em português.
// Caso real: Redmi 17 5G mostrava "ITENS QUE ACOMPANHAM: 1 Mobile Phone, 1 USB Type-C Cable..." e
// "DIMENSIONS.WIDTH CM / DIMENSIONS.HEIGHT CM / DIMENSIONS.DEPTH CM" na Logística.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const f = require('../services/fichaPtBr.cjs');

test('dicionário: os 6 itens da caixa do Redmi 17 5G', () => {
  const antes = 'Mobile Phone\nUSB Type-C Cable\nSIM Eject Tool\nSafety Information\nQuick Start Guide\nWarranty Card';
  assert.equal(f.traduzirTextoFicha(antes).texto,
    'Celular\nCabo USB Tipo-C\nFerramenta para retirar o chip\nInformações de segurança\nGuia de início rápido\nCartão de garantia');
});

test('dicionário: carregador, capa e película (pré-instalada)', () => {
  assert.equal(f.traduzirTextoFicha('1 Charger\n1 Protective Case\n1 Screen Protector').texto, '1 Carregador\n1 Capa protetora\n1 Película');
  assert.equal(f.traduzirTextoFicha('1 Screen Protector (pre-applied)').texto, '1 Película (pré-instalada)');
  assert.equal(f.traduzirTextoFicha('1 Adapter\n1 Power Adapter').texto, '1 Adaptador\n1 Adaptador de tomada');
});

test('termos técnicos ficam iguais', () => {
  for (const t of ['NFC', 'Wi-Fi', 'Bluetooth', 'USB-C', 'AMOLED', '120Hz', '5000mAh', '50MP', '5G', 'IP68', 'Dual SIM', 'iPhone 15', 'Octa-core', 'Mali-G57 MC2']) {
    assert.equal(f.traduzirTextoFicha(t).texto, t, t);
  }
  assert.equal(f.traduzirTextoFicha('NFC, Wi-Fi 6, Bluetooth 5.3, USB-C, AMOLED 120Hz, 5000mAh, 50MP, 5G').regras.length, 0);
});

test('carregamento, vídeo e biometria saem em português', () => {
  assert.equal(f.traduzirTextoFicha('Suporta 45W Turbo Charging (adaptador não incluso); reverse charging até 22.5W; USB Type-C').texto,
    'Suporta carregamento turbo de 45W (adaptador não incluso); carregamento reverso até 22.5W; USB Tipo-C');
  assert.equal(f.traduzirTextoFicha('Rear: 4K@30fps; Front: 1080p@30fps').texto, 'Traseira: 4K@30fps; Frontal: 1080p@30fps');
  assert.equal(f.traduzirTextoFicha('Lateral (Integrado ao botão power)').texto, 'Lateral (Integrado ao botão liga/desliga)');
});

test('é idempotente e não toca cor, nome, SKU, integração nem chave interna', () => {
  const specs = { conteudo_da_caixa: '1 Charger', color: 'Pink', name: 'Mobile Phone', sku: 'Adapter', shopee_x: 'Charger', _x: 'Charger', mercado_livre: { a: 'Charger' }, battery_mah: 5000 };
  const out = f.traduzirFichaPtBr(specs);
  assert.deepEqual(out, { ...specs, conteudo_da_caixa: '1 Carregador' });
  assert.equal(f.traduzirFichaPtBr(out), out, 'segunda passada não muda nada');
  const semMudanca = { color: 'Preto' };
  assert.equal(f.traduzirFichaPtBr(semMudanca), semMudanca);
});

test('termos ambíguos não são traduzidos', () => {
  assert.equal(f.traduzirTextoFicha('Dual SIM, dual standby (5G+5G)').texto, 'Dual SIM, dual standby (5G+5G)');
  assert.ok(f.TERMOS_AMBIGUOS.some((a) => a.termo === 'dual standby'));
});

for (const file of ['vps_server.js', 'vps_server.cjs']) {
  test(`${file}: modelo e produto passam pelo dicionário ao gravar; IA de cadastro pede pt-BR`, () => {
    const s = read(file);
    assert.match(s, /require\('\.\/services\/fichaPtBr\.cjs'\)/);
    assert.equal(s.split('template_values: traduzirFichaPtBr(body.template_values || {}),').length - 1, 2, 'POST e PUT /models');
    assert.equal(s.split('jsonStr(traduzirFichaPtBr(normalizeProductSpecsRam(p.specs)))').length - 1, 2, 'POST /products/batch e PUT /products/:id');
    assert.match(s, /ficha-ptbr-v1: valores de texto em portugues do Brasil/);
  });
}

// ficha-ptbr-descricao-v1 (decisão do dono): na descrição longa só Type-C -> Tipo-C.
test('descrição: Type-C e variações viram Tipo-C', () => {
  const r = f.traduzirDescricaoDetalhe('<p>USB Type-C, Type C, type-c, TypeC e Micro USB (V8), Type C (Tipo c)</p>');
  assert.equal(r.texto, '<p>USB Tipo-C, Tipo-C, Tipo-C, Tipo-C e Micro USB (V8), Tipo-C</p>');
  assert.equal(r.trocas, 5);
});

test('descrição: link, atributo HTML e código de modelo ficam iguais (e vão para a lista)', () => {
  const html = '<a href="https://x.com/type-c" title="Type-C">ver</a><p>Hmaston SJX09-3 Type-c - cabo</p><p>1x adaptador P2- Type-C</p>';
  const r = f.traduzirDescricaoDetalhe(html);
  assert.equal(r.texto, '<a href="https://x.com/type-c" title="Type-C">ver</a><p>Hmaston SJX09-3 Type-c - cabo</p><p>1x adaptador P2- Tipo-C</p>');
  assert.deepEqual(r.pulados, ['Hmaston SJX09-3 Type-c - cabo']);
});

test('descrição: o resto do dicionário NÃO vale (só o conector)', () => {
  assert.equal(f.traduzirDescricaoPtBr('<p>1 Charger, Warranty Card, USB-C</p>'), '<p>1 Charger, Warranty Card, USB-C</p>');
  assert.equal(f.traduzirDescricaoPtBr(null), null);
  assert.equal(f.traduzirDescricaoPtBr(f.traduzirDescricaoPtBr('Type-C')), 'Tipo-C');
});

for (const file of ['vps_server.js', 'vps_server.cjs']) {
  test(`${file}: descrição de produto e modelo grava pelo dicionário (só Tipo-C)`, () => {
    const s = read(file);
    assert.equal(s.split('traduzirDescricaoPtBr(sanitizeDescription(p.description))').length - 1, 4);
    assert.equal(s.split('description: traduzirDescricaoPtBr(body.description || null),').length - 1, 2);
    assert.doesNotMatch(s, /[^(]sanitizeDescription\(p\.description\)/);
  });
}
