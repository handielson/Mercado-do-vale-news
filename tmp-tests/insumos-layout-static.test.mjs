import assert from 'node:assert/strict';
import fs from 'node:fs';

// insumos-layout-v1 (08/12/2026, pedido do dono: "esse layout ficou desencontrado"): tabela de Insumos com colunas fixas,
// "Salvar" sempre no mesmo lugar (espaço invisível na Etiqueta), sem quebra de linha e rolagem lateral no celular.
const page = fs.readFileSync(new URL('../pages/admin/settings/InsumosPage.tsx', import.meta.url), 'utf8');

assert.match(page, /<div className="overflow-x-auto"><table className="w-full min-w-\[\d+px\] table-fixed">/);
const cols = page.match(/<colgroup>([\s\S]*?)<\/colgroup>/);
assert.ok(cols, 'colgroup');
assert.equal((cols[1].match(/<col\b/g) || []).length, 7, '7 colunas');
assert.equal((cols[1].match(/w-\[\d+px\]/g) || []).length, 6, 'só a coluna Insumo é flexível');
assert.equal((page.match(/<th\b/g) || []).length, 7, 'cabeçalho com 7 colunas');
// Etiqueta: espaço invisível do mesmo tamanho do Arquivar
assert.match(page, /const btnAcao = 'h-9 w-\[76px\]/);
assert.match(page, /i\.tipo !== 'etiqueta' \? <button[\s\S]*?: <span aria-hidden="true" className="invisible inline-block h-9 w-\[76px\]/);
// sem quebra
assert.match(page, /whitespace-nowrap rounded-lg border px-2 text-xs disabled:opacity-40"[\s\S]*?>Dar entrada<\/button>/);
assert.match(page, /<td className="whitespace-nowrap[^"]*">\{i\.estoque == null \? <span[^>]*>sem controle<\/span>/);
// medidas: 3 campos iguais e "—" centralizado
assert.match(page, /grid-cols-\[1fr_auto_1fr_auto_1fr\]/);
assert.equal((page.match(/className=\{inputMedida\}/g) || []).length, 3);
assert.match(page, /<div className="text-center text-xs text-slate-300">—<\/div>/);
