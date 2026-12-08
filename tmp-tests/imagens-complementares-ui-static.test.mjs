import assert from 'node:assert/strict';
import fs from 'node:fs';

// imagens-complementares-v1 (08/12/2026): página "Imagens complementares dos anúncios" no admin.
// insumos-nome-v1 + insumos-medidas-v1 (08/12/2026): nome e medidas editáveis na linha de Insumos e envio; Envelope; caixa automática no bloco Envio.
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const page = read('pages/admin/settings/ImagensComplementaresPage.tsx');
const api = read('components/imagensComplementares/imagensComplementaresApi.ts');

assert.match(read('routes/index.tsx'), /path: "\/admin\/imagens-complementares"[\s\S]*?<ImagensComplementaresPage \/>/);
assert.match(read('layouts/AdminLayout.tsx'), /to: '\/admin\/insumos'[^\n]*\n\s*\{ to: '\/admin\/imagens-complementares'.*label: 'Imagens complementares dos anúncios'/, 'logo abaixo de Insumos e envio');
assert.match(page, /Nova imagem/);
assert.match(page, /Trocar foto/);
assert.match(page, /Enviar foto/);
assert.match(page, /Desativar/);
assert.match(page, /Histórico/);
assert.match(page, /Usar esta/);
assert.match(page, /<img src=\{v\.url\}/, 'miniatura');
assert.match(page, /m\.largura < p\.minPx \|\| m\.altura < p\.minPx/, 'confere 500 px antes de enviar');
assert.match(page, /'image\/jpeg', 'image\/png', 'image\/webp'/);
assert.doesNotMatch(page + api, /delete\(/, 'nada se apaga');
assert.match(api, /vpsClient\.upload/);
assert.doesNotMatch(api, /compressImage/, 'a foto vai original (o ML gosta de imagem grande)');

const ins = read('pages/admin/settings/InsumosPage.tsx');
assert.match(ins, /<input value=\{nome\} onChange=\{\(e\) => setNome\(e\.target\.value\)\}/, 'nome editável na linha');
assert.match(ins, /insumosApi\.salvar\(i\.id, \{ nome: nome\.trim\(\), custo, estoque_min: minimo/, 'Salvar da linha manda nome, custo e mínimo');
assert.match(ins, /O nome não pode ficar vazio/);
assert.match(ins, /<option value="envelope">Envelope/);
assert.match(ins, /aria-label="Comprimento \(cm\)"[\s\S]*aria-label="Largura \(cm\)"[\s\S]*aria-label="Altura \(cm\)"/);
assert.match(ins, /Folga da caixa por lado \(cm\)/);
const bloco = read('components/insumos/EnvioProdutoBlock.tsx');
assert.match(bloco, /'automática pelo tamanho': 'Automática pelo tamanho'/);
assert.match(bloco, /'sem medida': 'Sem medida no produto/);
assert.match(bloco, /'nenhuma caixa cabe': `Nenhuma caixa cabe/);
assert.match(bloco, /vira regra do produto/);
assert.match(bloco, /auto\.deitado \? ' · cabe deitado' : ''/);
console.log('imagens-complementares-ui-static ok');
