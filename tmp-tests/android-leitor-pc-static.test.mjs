// Gestão MDV 0.17.0 (11/12/2026). Dono: "para ler o código de barras está impossível, use o mesmo método que usamos para movimentar
// estoque, se for preciso vamos colocar essa função no aplicativo" + "quando [faltar campo] devemos ter a opção de digitar, ler a imagem,
// ou scanear só o campo faltante". Leitor do PC no app: leitor do Google (GmsBarcodeScanning), foto/galeria com ML Kit, por campo.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const base = new URL('../android/admin-estoque/app/', import.meta.url);
const ler = (p) => readFileSync(new URL(p, base), 'utf8');
const main = ler('src/main/java/br/com/mercadodovale/adminestoque/MainActivity.kt');
const gradle = ler('build.gradle.kts');
assert.match(gradle, /versionCode = 71/);
assert.match(gradle, /versionName = "0\.17\.0"/);
assert.match(gradle, /play-services-mlkit-barcode-scanning/);
assert.match(gradle, /play-services-mlkit-text-recognition/);
assert.match(ler('src/main/AndroidManifest.xml'), /android:value="barcode,ocr"/);
assert.match(ler('src/main/res/xml/file_paths.xml'), /path="leitor-pc\/"/);
assert.match(main, /"Leitor do PC"/);
assert.match(main, /\/admin\/leitor-pc\/etiqueta/);
assert.match(main, /GmsBarcodeScanning\.getClient\(this, options\)\.startScan\(\)/);
assert.match(main, /button\("Escanear este"\)/, 'campo faltando: escanear só ele');
assert.match(main, /button\("Da galeria"\)/);
assert.match(main, /SCREEN_PC_READER -> showPcReader\(\)/);
assert.ok(!/x-sync-key/i.test(main), 'o app não usa chave de sincronização');
const rules = ler('src/main/java/br/com/mercadodovale/adminestoque/domain/PcReader.kt');
assert.match(rules, /fun fillFromText/);
assert.match(ler('src/test/java/br/com/mercadodovale/adminestoque/domain/PcReaderRulesTest.kt'), /textoPeloRotulo/);
console.log('android-leitor-pc-static ok');
