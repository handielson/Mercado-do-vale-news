import assert from 'node:assert/strict';
import fs from 'node:fs';

// envelope-2-medidas-v1 (08/12/2026, pedido do dono: "para envelope não tem as 3 medidas"): na tela, envelope só C × L.
const page = fs.readFileSync(new URL('../pages/admin/settings/InsumosPage.tsx', import.meta.url), 'utf8');
const api = fs.readFileSync(new URL('../components/insumos/insumosApi.ts', import.meta.url), 'utf8');

// linha: o campo A some no envelope, mas o grid de 5 colunas fica (alinhado com as caixas)
assert.match(page, /const envelope = i\.tipo === 'envelope';/);
assert.match(page, /\{envelope \? <><span aria-hidden="true" className="invisible">×<\/span><span[^>]*>plano<\/span><\/>/);
assert.match(page, /grid-cols-\[1fr_auto_1fr_auto_1fr\]/);
// salvar/criar: envelope manda altura vazia (a API grava NULL); A não conta como mudança no envelope
assert.match(page, /alt_cm: envelope \? '' : med\.a/);
assert.match(page, /\(!envelope && med\.a !== cmTexto\(i\.alt_cm\)\)/);
assert.match(page, /novo\.tipo === 'envelope' \? \{ \.\.\.novo, alt_cm: '' \}/);
assert.match(page, /novo\.tipo === 'envelope' \? <span[^>]*>\(envelope é plano: só comprimento × largura\)<\/span>/);
// config: espessura máxima no envelope
assert.match(page, /Espessura máxima no envelope \(cm\)/);
assert.match(page, /envelope_esp_max_cm: form\.espMax/);
// texto das medidas do envelope (lista de caixas do bloco Envio): C×L
assert.match(api, /i\.tipo === 'envelope' \? \(i\.comp_cm && i\.larg_cm \? `\$\{cmTexto\(i\.comp_cm\)\}×\$\{cmTexto\(i\.larg_cm\)\}`/);
console.log('insumos-envelope-static ok');
