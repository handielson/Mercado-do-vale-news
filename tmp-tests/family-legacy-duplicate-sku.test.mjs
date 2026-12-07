// family-legacy-sku-v1 (07/12/2026, pedido do dono): na família do Poco C85, "Adicionar às cores selecionadas"
// (Verde 6GB/128GB) dava "Cada variação deve ter um SKU próprio..." sem a variação nova ter SKU nenhum.
// Causa: duas variações JÁ SALVAS com o mesmo SKU (PC858256V ativa + PC858256V inativa, duplicata do Bling de 25/05).
// A conferência olhava a família inteira e travava qualquer configuração nova.
// Regra: duplicata antiga entre salvas não bloqueia (vira aviso com link); a nova só bate com SKU de outra linha.
// A nova segue o padrão da família (PC85 + RAM + armazenamento + letra da cor) quando ele existe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addSmartphoneFamilyConfiguration, validateFamilyIdentifiers, familySavedSkuDuplicates, suggestFamilyPatternSku, familyStatusLabel,
} from '../components/products/familyRegistration.js';

const parent = { id: 'd192', name: 'Poco C85', sku: 'MODELO-8A498590F5E90FE3BA8A', model_id: 'd54f', images: [], specs: {} };
const child = (id, sku, color, ram, storage, status = 'active') => ({
  key: id, inheritImages: false,
  data: { id, sku, status, name: 'Poco C85', images: [`${color}.jpg`], specs: { color, ram, storage, version: 'Global', rede_operadora: '4G' } },
});
const family = [
  child('030b', 'PC858256R', 'Roxo', '8GB', '256GB'),
  child('0e38', 'PC858256V', 'Verde', '8GB', '256GB'),
  child('56e9', 'PC858256V', 'Verde', '8GB', '256GB', 'inactive'),
  child('8c56', '25078PC3EG', 'Preto', '8GB', '256GB'),
  child('9f17', 'PC856128P', 'Preto', '6GB', '128GB'),
  child('dcfd', 'PC856128R', 'Roxo', '6GB', '128GB'),
];
let n = 0;
const key = () => `novo-${++n}`;

test('caso do dono: Verde 6GB/128GB entra mesmo com a duplicata antiga PC858256V', () => {
  const result = addSmartphoneFamilyConfiguration(parent, family, { colors: ['Verde'], ram: '6GB', storage: '128GB' }, key);
  assert.equal(result.added, 1);
  const nova = result.rows.at(-1).data;
  assert.equal(nova.id, undefined);
  assert.equal(nova.sku, 'PC856128V');
  assert.equal(nova.specs.color, 'Verde');
  assert.equal(nova.specs._sku_from_parent, false);
  // salvar a família também não trava na duplicata antiga
  assert.doesNotThrow(() => validateFamilyIdentifiers(parent, result.rows));
});

test('padrão de SKU da família: prefixo + RAM + armazenamento + letra da cor', () => {
  assert.equal(suggestFamilyPatternSku(family, { color: 'Verde', ram: '6GB', storage: '128GB' }), 'PC856128V');
  assert.equal(suggestFamilyPatternSku(family, { color: 'Preto', ram: '8GB', storage: '128GB' }), 'PC858128P');
  // cor sem letra conhecida na família: volta ao automático do pai
  assert.equal(suggestFamilyPatternSku(family, { color: 'Azul', ram: '6GB', storage: '128GB' }), '');
  // SKU que já existe (mesmo inativo) não é sugerido
  assert.equal(suggestFamilyPatternSku(family, { color: 'Verde', ram: '8GB', storage: '256GB' }), '');
  // família com SKU do pai + número (POCO0002-01) segue no automático
  const poco = [{ key: 'a', data: { id: 'a', sku: 'POCO0002-01', specs: { color: 'Verde', ram: '8GB', storage: '256GB' } } }];
  assert.equal(suggestFamilyPatternSku(poco, { color: 'Verde', ram: '6GB', storage: '128GB' }), '');
});

test('duplicata antiga vira aviso com o produto e o link', () => {
  const dups = familySavedSkuDuplicates(parent, family);
  assert.equal(dups.length, 1);
  assert.equal(dups[0].sku, 'PC858256V');
  assert.deepEqual(dups[0].products.map(p => [p.id, p.status]), [['0e38', 'active'], ['56e9', 'inactive']]);
});

test('variação nova com SKU de outra continua bloqueada, dizendo qual é o produto', () => {
  const rows = [...family, { key: 'x', data: { sku: 'pc856128r', name: 'Poco C85 - Verde / 6GB / 128GB', specs: { color: 'Verde' } } }];
  assert.throws(() => validateFamilyIdentifiers(parent, rows), err =>
    /PC856128R/.test(err.message) && /\/admin\/products\/dcfd/.test(err.message));
  const sameAsParent = [...family, { key: 'y', data: { sku: parent.sku, name: 'nova', specs: {} } }];
  assert.throws(() => validateFamilyIdentifiers(parent, sameAsParent), /SKU do pai/);
  const twoNew = [{ key: 'a', data: { sku: 'ZZ1', name: 'A', specs: {} } }, { key: 'b', data: { sku: 'ZZ1', name: 'B', specs: {} } }];
  assert.throws(() => validateFamilyIdentifiers(parent, twoNew), /SKU próprio/);
});

test('conflito com variação inativa ou arquivada diz qual é e o que fazer', () => {
  const comArquivada = [...family, child('arq1', 'PC856128A', 'Azul', '6GB', '128GB', 'archived')];
  const rows = [...comArquivada, { key: 'z', data: { sku: 'PC856128A', name: 'nova', specs: {} } }];
  assert.throws(() => validateFamilyIdentifiers(parent, rows), err =>
    /PC856128A/.test(err.message) && /arquivada: desarquive/.test(err.message) && /\/admin\/products\/arq1/.test(err.message));
  const rowsInativa = [...family, { key: 'w', data: { sku: 'PC858256V', name: 'nova', specs: {} } }];
  assert.throws(() => validateFamilyIdentifiers(parent, rowsInativa), /PC858256V/);
  assert.match(familyStatusLabel('inactive'), /reativada/);
  assert.equal(familyStatusLabel('active'), '');
});

test('a tela da família mostra o aviso da duplicata antiga', () => {
  const editor = readFileSync(new URL('../components/products/ProductFamilyEditor.tsx', import.meta.url), 'utf8');
  assert.match(editor, /familySavedSkuDuplicates\(/);
  assert.match(editor, /\/admin\/products\//);
});
