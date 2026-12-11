import assert from 'node:assert/strict';
import fs from 'node:fs';

// Gestão MDV 0.16.0 (08/12/2026, pedido do dono): card "Devoluções" — ler o QR do carimbo da etiqueta (ou digitar
// código/pedido/rastreio), ver os itens e destinar cada um: voltar ao estoque ou não (avariado). API v1.2.1015.
const base = new URL('../android/admin-estoque/app/src/main/', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, base), 'utf8');
const activity = read('java/br/com/mercadodovale/adminestoque/MainActivity.kt');
const rules = read('java/br/com/mercadodovale/adminestoque/domain/MarketplaceReturn.kt');
const gradle = fs.readFileSync(new URL('../android/admin-estoque/app/build.gradle.kts', import.meta.url), 'utf8');

// Card na tela inicial, com o contador dos pedidos a caminho.
assert.match(activity, /private fun showDashboard\(\)[\s\S]*"Devoluções"[\s\S]*showReturns\(\)/, 'card Devoluções na tela inicial');
assert.match(activity, /"\/admin\/devolucoes\/a-caminho"/);
assert.match(activity, /a caminho/);

// Tela: ler QR (câmera) ou digitar; listas a caminho e recentes.
assert.match(activity, /private fun showReturns\(\)[\s\S]*"Ler QR da etiqueta"[\s\S]*ensureCameraPermission[\s\S]*launchScanner/);
assert.match(activity, /Código, pedido ou rastreio/);
assert.match(activity, /"\/admin\/devolucoes\/buscar\?q=" \+ URLEncoder\.encode\(/, 'busca com o texto do QR codificado');
assert.match(activity, /"\/admin\/devolucoes\?limite=20"/);

// Pedido: por item, voltar ao estoque ou não, com confirmação; celular fica para a tela de aparelhos.
assert.match(activity, /private fun showReturnOrder\(/);
assert.match(activity, /"Voltar ao estoque"[\s\S]*"Não volta \(avariado\)"/);
assert.match(activity, /AlertDialog\.Builder[\s\S]*Confirmar devolução/);
assert.match(activity, /put\("canal", order\.canal\)[\s\S]*put\("pedido", order\.pedido\)[\s\S]*put\("sku", item\.sku\)[\s\S]*put\("destino", destino\)[\s\S]*"\/admin\/devolucoes\/destinar"/);
assert.match(rules, /"celular" -> "Aparelho: destine pela tela de aparelhos \(IMEI\)\."/);
assert.match(rules, /val canDestine: Boolean get\(\) = done == null && situacao != "celular"/, 'item destinado não volta a ter botões');

// Regras puras do QR: link do carimbo e códigos digitados.
assert.match(rules, /fun queryFromScan\(raw: String\)/);
assert.match(rules, /\/D\//);
assert.doesNotMatch(activity + rules, /x-sync-key|VITE_VPS_SYNC_KEY/i, 'só token de admin');

// Versão.
assert.match(gradle, /versionCode = 71/);
assert.match(gradle, /versionName = "0\.17\.0"/);
console.log('android returns: OK');
