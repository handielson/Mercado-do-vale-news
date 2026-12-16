// produto-status-v1 (15/12/2026): ícone de progresso no card, janela com passos/log/botões e selos M/G de uma rota só.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const ler = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('card: ícone colorido abre o progresso; Shopee/TikTok saem do card', () => {
  const c = ler('components/products/ProductCard.tsx');
  for (const t of ['statusDoProduto(String(product.id)', 'COR_CLASSE[corStatus]', '<ProdutoStatusModal', "id: 'tiktok'", 'const MOSTRAR_ICONES_PLATAFORMAS = false;'])
    assert.ok(c.includes(t), t);
  assert.equal((c.match(/!MOSTRAR_ICONES_PLATAFORMAS && "hidden"/g) || []).length >= 3, true);
});
test('janela: ✅/⚠️/❌/⏳, log copiável e botões (descrição, Canva, Shopee, ML, TikTok)', () => {
  const m = ler('components/products/ProdutoStatusModal.tsx');
  for (const t of ['Ajustar descrição', 'Puxar fotos e vídeo do Canva', 'Postar na Shopee (M ou G)', 'Mercado Livre', 'TikTok', 'Copiar o log', 'Copiar resumo', "verde: 'bg-emerald-500'", "amarelo: 'bg-amber-400'", "vermelho: 'bg-red-500'", "azul: 'bg-blue-500'"])
    assert.ok(m.includes(t), t);
});
test('selos M/G: uma rota só com fallback (uma falha não apaga mais todos)', () => {
  const s = ler('services/products.ts');
  assert.match(s, /produtoStatusService\.lojas\(ids\.slice\(i, i \+ 400\)\)/);
  assert.match(s, /catch \{\s*return shopeeProductService\.getStoreCodesByProductIdMap\(\);/);
});
