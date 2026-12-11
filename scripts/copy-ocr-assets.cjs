'use strict';
// etiqueta-texto-v1: copia o leitor de texto (tesseract.js) para public/ocr, servido pelo próprio site (sem CDN externo).
// Roda no prebuild. Arquivos: worker, núcleos LSTM (comum, SIMD e relaxed-SIMD: o navegador escolhe) e o idioma inglês (best_int).
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.join(__dirname, '..');
const nm = (...p) => path.join(raiz, 'node_modules', ...p);
const dest = path.join(raiz, 'public', 'ocr');
const ARQUIVOS = [
  [nm('tesseract.js', 'dist', 'worker.min.js'), 'worker.min.js'],
  [nm('tesseract.js-core', 'tesseract-core-lstm.wasm.js'), 'tesseract-core-lstm.wasm.js'],
  [nm('tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'), 'tesseract-core-simd-lstm.wasm.js'],
  [nm('tesseract.js-core', 'tesseract-core-relaxedsimd-lstm.wasm.js'), 'tesseract-core-relaxedsimd-lstm.wasm.js'],
  [nm('@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'), path.join('lang', 'eng.traineddata.gz')],
];
fs.mkdirSync(path.join(dest, 'lang'), { recursive: true });
for (const [de, para] of ARQUIVOS) {
  if (!fs.existsSync(de)) throw new Error(`copy-ocr-assets: falta ${de} (rode npm install)`);
  const alvo = path.join(dest, para);
  if (!fs.existsSync(alvo) || fs.statSync(alvo).size !== fs.statSync(de).size) fs.copyFileSync(de, alvo);
}
console.log(`copy-ocr-assets: ${ARQUIVOS.length} arquivos em public/ocr`);
