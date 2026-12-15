// entrada-conferencia-v1: a Entrada mostra a conferência do pré-cadastro do Bling e as etiquetas saem com a quantidade.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const ler = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('Entrada monta o painel de conferência', () => {
  const page = ler('pages/admin/entrada/CatalogEntryPage.tsx');
  assert.match(page, /<ConferenciaBlingPanel \/>/);
});
test('painel: busca, conclui no Bling, importa pelo caminho de sempre, grava custo e abre a etiqueta automática com a quantidade', () => {
  const p = ler('components/entrada/ConferenciaBlingPanel.tsx');
  for (const t of ['entradaConferencia.buscar', 'entradaConferencia.concluir', 'importBlingProducts(', 'entradaConferencia.gravarCusto', 'initialCopies={etiqueta?.copias}', 'autoPrint={etiqueta?.auto}', 'Importar de novo', 'Sem EAN', 'Novo lote de frete'])
    assert.ok(p.includes(t), t);
});
test('custo da tela = mesma conta do servidor (site + 10% + frete do lote)', async () => {
  const s = ler('services/entradaConferencia.ts');
  assert.match(s, /siteCents \* \(1 \+ 0\.1 \+ \(taxa \|\| 0\)\)/);
});
test('etiqueta: cópias iniciais e impressão automática só com a central (P50)', () => {
  const m = ler('components/products/LabelPrintModal.tsx');
  assert.match(m, /initialCopies\?: number/); assert.match(m, /autoPrint\?: boolean/);
  assert.match(m, /printDestination === 'local'\) return;/);
  assert.match(m, /handlePrintRef\.current = handlePrint;/);
});
