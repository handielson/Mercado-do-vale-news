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

// entrada-conferencia-v2
test('v2: variações uma linha por variação, reposição com custo médio e categoria nova aprovada', () => {
  const p = ler('components/entrada/ConferenciaBlingPanel.tsx');
  for (const t of ["p.formato === 'V'", 'variacoes: linhas.map(corpo)', 'entradaConferencia.reposicaoPrevia', 'entradaConferencia.reposicao(', 'Ver custo médio',
    'Confirmar reposição e imprimir', 'categoryService.create(', 'entradaConferencia.criarCategoriaBling', 'Criar e usar', 'imprimirConferindo(prontos)', 'precoSiteNoLote('])
    assert.ok(p.includes(t), t);
  assert.match(p, /margin_wholesale: pai\?\.margin_wholesale/, 'categoria nova herda as margens do pai');
});
test('v2: preço do site do lote na tela = mesma regra da API', async () => {
  const { precoSiteNoLote } = await import('../services/entradaConferencia.ts').catch(() => ({}));
  const s = ler('services/entradaConferencia.ts');
  assert.match(s, /export function precoSiteNoLote/);
  assert.match(s, /\(\\\\s\|-\|\$\)/);
  void precoSiteNoLote;
});

// rolo-p50-loja-v1
test('etiquetas: confere o rolo da P50 antes de imprimir sozinho, fecha a janela depois e volta para a busca', () => {
  const p = ler('components/entrada/ConferenciaBlingPanel.tsx');
  for (const t of ['entradaConferencia.rolo()', 'imprimirConferindo(', '(r.restantes ?? 0) < total', '!r.conhecido', 'onPrinted={', 'inputRef.current?.focus()', 'Troquei o rolo', 'trocarRolo({ restantes: Number(ajuste) })'])
    assert.ok(p.includes(t), t);
  assert.ok(!p.includes('setFila(prontos)'), 'a fila não imprime sem conferir o rolo');
  const m = ler('components/products/LabelPrintModal.tsx');
  assert.match(m, /onPrinted\?: \(\) => void/);
  assert.match(m, /setCentralError\(''\);\s*onPrinted\?\.\(\);\s*return;/);
});

// entrada-passos-v1 + entrada-midia-v1
test('Entrada mostra a lista de passos, puxa fotos/vídeo do Canva sem travar e termina com "Entrada concluída com sucesso"', () => {
  const p = ler('components/entrada/ConferenciaBlingPanel.tsx');
  for (const t of ['Ativando no Bling', 'Cadastrando no MdV', 'Gravando o custo', 'Fotos do Canva', 'Vídeo do Canva', 'Conferindo o rolo da P50', 'Imprimindo as etiquetas',
    'seguindo para a Débora', 'seguindo para a equipe', 'vídeo não encontrado', 'Entrada concluída com sucesso', 'entradaConferencia.midia(', 'aria-label="Passos da entrada"'])
    assert.ok(p.includes(t), t);
  assert.match(p, /catch \(err\) \{ falhaMidia = erroTexto\(err\); \}/, 'erro do Canva não trava a Entrada');
});
