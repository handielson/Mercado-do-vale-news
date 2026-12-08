import assert from 'node:assert/strict';
import fs from 'node:fs';

// Gestão MDV 0.15.0: tela "Transferir entre locais" e layout em cards.
const base = new URL('../android/admin-estoque/app/src/main/', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, base), 'utf8');
const activity = read('java/br/com/mercadodovale/adminestoque/MainActivity.kt');
const rules = read('java/br/com/mercadodovale/adminestoque/domain/LocationTransfer.kt');
const theme = read('java/br/com/mercadodovale/adminestoque/ui/MdvTheme.kt');
const colors = read('res/values/colors.xml');
const nightColors = read('res/values-night/colors.xml');

// Fluxo numa tela: origem → destino → itens, com resumo e botão grande.
assert.match(activity, /private fun showLocationTransfer\(\)[\s\S]*Bipe EAN, SKU ou IMEI[\s\S]*"1", "Origem"[\s\S]*"2", "Destino"/, 'tela única: origem, destino e itens');
assert.match(activity, /"Mover 1 item" else "Mover \$total itens"/);
assert.match(activity, /Repetir os que falharam/);
assert.match(activity, /Últimas transferências/);

// Sem rota nova: acessório pela transferência do web; celular pelo IMEI na rota de aparelhos.
assert.match(activity, /executeLocationTransfer[\s\S]*"\/admin\/units\/transfers"[\s\S]*put\("identifiers", JSONArray\(\)\.put\(line\.identifier\)\)/);
assert.match(activity, /executeLocationTransfer[\s\S]*"\/stock-locations\/transfers"[\s\S]*put\("from_location_id", origin\.id\)/);
assert.match(activity, /\/units\/by-identifier\//, 'o IMEI bipado deve achar a unidade certa');
assert.match(activity, /\/units\?product_id=\$id&status=available[\s\S]*bipe o IMEI do aparelho/, 'produto com IMEI não entra por quantidade');
assert.doesNotMatch(activity, /\/stock-locations\/movements/, 'histórico do servidor exige chave de sync: o app guarda o próprio');

// Regras puras: cada leitura soma 1, saldo da origem bloqueia, celular sem quantidade.
assert.match(rules, /fun addOne[\s\S]*TransferLineKind\.UNIT\) return lines[\s\S]*quantity = current\.quantity \+ 1/);
assert.match(rules, /lines\.any \{ it\.overBalance \} -> "Há item acima do saldo da origem\."/);
assert.match(rules, /fun looksLikeImei[\s\S]*\\\\d\{14,17\}/);
assert.match(rules, /MAX_ENTRIES = 20/);

// Visual: cores da marca nos dois modos.
assert.match(colors, /mdv_primary">#0B6B3A/);
assert.match(nightColors, /mdv_primary">/);
assert.match(theme, /UI_MODE_NIGHT_YES/);
assert.match(activity, /private fun dashboardTile\(/);

console.log('android location transfer + cards: OK');
