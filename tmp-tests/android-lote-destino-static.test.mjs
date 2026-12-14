import assert from 'node:assert/strict';
import fs from 'node:fs';

// Gestão MDV 0.17.1 (14/12/2026, dono: "estou clicando no confirmar movimentação e não acontece nada").
// Transferência em lote sem destino escolhido: o aviso saía cinza e pequeno, igual ao texto de ajuda. Agora:
// aviso colorido + Toast + a tela sobe até o Destino. E uma caixa de origem pode ser o destino dos outros itens.
const activity = fs.readFileSync(new URL('../android/admin-estoque/app/src/main/java/br/com/mercadodovale/adminestoque/MainActivity.kt', import.meta.url), 'utf8');
const gradle = fs.readFileSync(new URL('../android/admin-estoque/app/build.gradle.kts', import.meta.url), 'utf8');
const lote = activity.slice(activity.indexOf('"Origens: ${sourceLocationIds.size} caixas diferentes"'), activity.indexOf('// Origem → destino → itens numa tela só.'));
assert.ok(lote.length > 1000, 'trecho da transferência em lote');

// Nunca falha calado: sem destino → aviso em vermelho, Toast e rolagem até o card Destino.
assert.match(lote, /selected == null -> \{[\s\S]*fail\("Falta escolher o destino[\s\S]*smoothScrollTo\(0, \(targetCard\.top/);
assert.match(lote, /val fail: \(String\) -> Unit = \{[\s\S]*MdvPalette\.Tone\.DANGER[\s\S]*Toast\.makeText/);
assert.doesNotMatch(lote, /selected == null ->\s*\n\s*status\.text =/, 'sem destino não pode só trocar o texto cinza');

// Caixa de origem pode receber os outros itens; os itens que já estão nela ficam (não bloqueiam o lote).
assert.doesNotMatch(lote, /O destino não pode ser uma das caixas de origem do lote/);
assert.doesNotMatch(lote, /loaded\.filter \{ it\.id !in sourceLocationIds \}/);
assert.match(lote, /locations = loaded/);
assert.match(lote, /line\.item\.locationId == selected\?\.id -> Unit/);
assert.match(lote, /fromHere == lines\.size/);
assert.match(lote, /prepared\.isEmpty\(\) ->\s*\n\s*fail\("Nada para movimentar/);

assert.match(gradle, /versionCode = 72/);
assert.match(gradle, /versionName = "0\.17\.1"/);
console.log('android-lote-destino-static ok');
