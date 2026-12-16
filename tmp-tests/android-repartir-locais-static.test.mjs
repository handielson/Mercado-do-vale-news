// Gestão MDV 0.18.0 repartir-locais-v1 (16/12/2026, dono: "ler o código de barras, depois mostra os locais que já tem, dá como
// sugestão os locais que já tem para movimentar e escolher a quantidade de cada uma que vai, e sempre dar como sugestão a loja";
// "cards pequenos e sempre com o campo para pesquisar e o de ler o qr do local").
import assert from 'node:assert/strict';
import fs from 'node:fs';
const base = 'android/admin-estoque/app/src/main/java/br/com/mercadodovale/adminestoque/';
const main = fs.readFileSync(base + 'MainActivity.kt', 'utf8');
const dom = fs.readFileSync(base + 'domain/StockDistribution.kt', 'utf8');
const box = fs.readFileSync(base + 'domain/StockLocationBox.kt', 'utf8');
const gradle = fs.readFileSync('android/admin-estoque/app/build.gradle.kts', 'utf8');
// leitura do código → origem Entrada / Conferência → tela de repartir
assert.match(main, /StockDistribution\.defaultOrigin\(sources\)/);
assert.match(main, /showStockDistribute\(product, sources, origem\)/);
assert.match(dom, /"entrada" in n \|\| "conferencia" in n/);
// sugestões: a Loja (local padrão = Estoque Geral da Loja Principal) e os locais onde o produto já está
assert.match(dom, /fun loja\(locations: List<StockLocationBox>\)/);
assert.match(box, /isDefault = json\.optBoolean\("is_default", false\)/);
// vários destinos com quantidade, sempre com pesquisa e QR do local
assert.match(main, /field\("Pesquisar local \(nome ou número\)"\)/);
assert.match(main, /button\("Ler QR do local"\)/);
assert.match(main, /StockDistribution\.validate\(available, quantities\)/);
assert.match(main, /post\("\/stock-locations\/transfers", payload\)/);
assert.match(fs.readFileSync('android/admin-estoque/app/src/test/java/br/com/mercadodovale/adminestoque/domain/StockDistributionTest.kt', 'utf8'), /sugereLojaPrimeiroDepoisAsCaixasDoProduto/);
assert.match(gradle, /versionCode = 76/);
assert.match(gradle, /versionName = "0\.18\.3"/);
// 0.18.1 repartir-locais-v2 (dono: "faltou os cards dos depósitos para poder selecionar")
assert.match(main, /get\("\/stock-locations\/deposits"\)/);
assert.match(main, /GridLayout\(this\)\.apply \{ columnCount = 3 \}/);
assert.match(main, /depositChosen == null \|\| it\.depositId == depositChosen/);
// 0.18.2 repartir-locais-v3 (dono: "como faz para movimentar 2 para uma caixa e 3 para outra, não achei essa opção")
assert.match(main, /quantities\[box\.id\] = falta/);
assert.match(main, /root\.addView\(confirm\)\n\s+confirmRef = confirm\n\s+root\.addView\(searchCard\)/, 'Outro local fica embaixo do Confirmar');
assert.match(main, /"Confirmar: \$total em \$locais local\(is\)"/);
// 0.18.3 repartir-locais-v4 (dono: "colocar a confirmação do como ficou o produto com o botão para fechar a confirmação")
assert.match(main, /mostrarComoFicou\(product, plano\.map/);
assert.match(main, /setTitle\("✅ Movimentação concluída \(\$total\)"\)/);
assert.match(main, /setPositiveButton\("Fechar"\)/);
assert.match(main, /append\("\\nComo ficou:\\n"\)/);
console.log('ok android-repartir-locais');
