import assert from 'node:assert/strict';
import fs from 'node:fs';

// insumos-envio-v1 (08/12/2026): página "Insumos e envio" no admin + bloco Envio no cadastro do produto.
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = read('pages/admin/settings/InsumosPage.tsx');
const bloco = read('components/insumos/EnvioProdutoBlock.tsx');
const aplicar = read('components/insumos/AplicarCategoria.tsx');
const api = read('components/insumos/insumosApi.ts');

assert.match(read('routes/index.tsx'), /path: "\/admin\/insumos"[\s\S]*?<InsumosPage \/>/);
assert.match(read('layouts/AdminLayout.tsx'), /to: '\/admin\/insumos'.*label: 'Insumos e envio'/);
assert.match(read('pages/admin/products/ProductFormPage.tsx'), /isEditMode && product\?\.id && <EnvioProdutoBlock productId=\{product\.id\} \/>/);

// página: + Novo insumo, imposto %, gasolina e pacotes, estoque/mínimo/entrada, arquivar (nunca apagar)
assert.match(page, /Novo insumo/);
assert.match(page, /Imposto \(% do preço de venda\)/);
assert.match(page, /Gasolina por viagem[\s\S]*Pacotes por viagem[\s\S]*Gasolina por pacote/);
assert.match(page, /Dar entrada/);
assert.match(page, /Arquivar/);
assert.doesNotMatch(page + api, /delete\(/, 'insumo não se apaga');

// bloco: etiqueta sempre marcada, caixa em lista com Nenhuma, extras, origem, padrão da categoria
assert.match(bloco, /checked disabled/);
assert.match(bloco, /<option value="">Nenhuma<\/option>/);
assert.match(bloco, /Usar como padrão da categoria/);
assert.match(bloco, /Aplicar padrão da categoria \(/);
assert.match(bloco, /'padrão da categoria': 'Padrão da categoria'/);
assert.match(bloco, /'da família': 'Da família'/);
// aplicar a todos: lista + confirmação
assert.match(aplicar, /window\.confirm\(/);
assert.match(api, /confirmar: true/);
console.log('insumos-envio-ui-static ok');
