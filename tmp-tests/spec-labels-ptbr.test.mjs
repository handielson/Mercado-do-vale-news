// ficha-ptbr-v1: todo rótulo da ficha passa pelo mapa pt-BR; chave sem tradução não sai crua.
// Caso real (07/12): Redmi 17 5G mostrava "DIMENSIONS.WIDTH CM" na Logística da página do produto.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPEC_LABELS_PTBR, resolveSpecLabel, isRawSpecLabel, getMissingSpecLabels, PUBLIC_DIMENSION_KEYS } from '../utils/specLabelsPtBr.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

test('dimensions.* traduzidos', () => {
  assert.equal(resolveSpecLabel('dimensions.width_cm'), 'Largura (cm)');
  assert.equal(resolveSpecLabel('dimensions.height_cm'), 'Altura (cm)');
  assert.equal(resolveSpecLabel('dimensions.depth_cm'), 'Profundidade (cm)');
  assert.equal(resolveSpecLabel('dimensions.width'), 'Largura (cm)');
  assert.equal(resolveSpecLabel('dimensions.height'), 'Altura (cm)');
  assert.equal(resolveSpecLabel('dimensions.depth'), 'Profundidade (cm)');
  assert.equal(SPEC_LABELS_PTBR.peso_g, 'Peso (g)');
  assert.ok(PUBLIC_DIMENSION_KEYS.has('dimensions.width_cm'));
});

test('rótulo cru do cadastro não vence o mapa; rótulo bom do admin é usado', () => {
  assert.equal(resolveSpecLabel('dimensions.width_cm', 'dimensions.width_cm'), 'Largura (cm)');
  assert.equal(resolveSpecLabel('campo_novo_qualquer', 'Campo novo do admin'), 'Campo novo do admin');
  assert.equal(resolveSpecLabel('conteudo_da_caixa', 'Itens que acompanham'), 'Itens que acompanham');
});

test('chave sem mapa não sai crua e entra no log', () => {
  const label = resolveSpecLabel('dimensions.package_weight_kg');
  assert.doesNotMatch(label, /[._]|dimensions|weight|package/i);
  assert.equal(label, 'Peso da embalagem (kg)');
  assert.ok(getMissingSpecLabels().includes('dimensions.package_weight_kg'));
  for (const key of ['network_type', 'screen_size', 'wifi_celulares', 'battery_capacity_mah', 'xpto_abc']) {
    const l = resolveSpecLabel(key);
    assert.ok(!isRawSpecLabel(l, key), `${key} -> ${l}`);
    assert.doesNotMatch(l, /_/);
  }
});

test('página do produto, card do catálogo e comparação usam o mapa', () => {
  const pdp = read('pages/store/PublicProductPage.tsx');
  assert.match(pdp, /from '@\/utils\/specLabelsPtBr\.js'/);
  assert.match(pdp, /resolveSpecLabel\(key, publicSpecLabels\[key\]\)/);
  assert.doesNotMatch(pdp, /key\.replace\(\/_\/g, ' '\)/, 'sem rótulo cru na ficha');
  // Largura/Altura/Profundidade não podem ser escondidas pelo rótulo traduzido (bug do "DIMENSIONS.WIDTH CM").
  assert.match(pdp, /PUBLIC_DIMENSION_KEYS\.has\(key\)/);
  // Log só com campos que o cliente veria: interno/oculto sai antes do mapa.
  assert.match(pdp, /if \(isInternalSpecKey\(key\) \|\| HIDDEN_KEYS\.has\(normalizePdpSpecText\(key\)\) \|\| !isPublicSpecValue\(value\)\) continue;\n\s+const label = resolveSpecLabel\(key, publicSpecLabels\[key\]\);/);
  for (const file of ['components/catalog/ProductDetailsModal.tsx', 'components/catalog/CompareModal.tsx']) {
    const s = read(file);
    assert.match(s, /from '@\/utils\/specLabelsPtBr\.js'/, file);
    assert.match(s, /resolveSpecLabel\(/, file);
  }
});
