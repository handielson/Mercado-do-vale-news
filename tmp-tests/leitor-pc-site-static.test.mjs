// leitor-pc-qr-v1: página do Leitor do PC (QR de pareamento, instalador) e o programa publicado no site com versão/sha256.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const pagina = fs.readFileSync(new URL('../pages/admin/LeitorPcPage.tsx', import.meta.url), 'utf8');
test('página: abre pelo link do QR já com o código; a câmera reconhece o QR do PC; tem o instalador e o passo a passo', () => {
  assert.match(pagina, /RE_QR_PAREAR = \/\\\/admin\\\/leitor-pc\\\?parear=\(\\d\{6\}\)\\b\//);
  assert.match(pagina, /useState\(\(\) => codigoDaUrl\(\)\.length === 6\)/);
  assert.match(pagina, /const qr = RE_QR_PAREAR\.exec\(v\)/);
  assert.match(pagina, /href="\/leitor-pc\/Instalar%20Leitor%20MdV\.bat" download/);
  assert.match(pagina, /Celular novo não precisa parear/);
});

test('programa: mostra o QR, se atualiza pelo versao.json (sha256) e a versão publicada bate', () => {
  const ps = fs.readFileSync(new URL('../tools/leitor-pc/LeitorMdV.ps1', import.meta.url));
  const t = ps.toString('utf8');
  assert.equal(ps.subarray(0, 3).toString('hex'), 'efbbbf', 'UTF-8 com BOM (PowerShell 5.1 lê os acentos)');
  assert.match(t, /'\/leitor-pc\/qr\.png'/);
  assert.match(t, /Get-FileHash \$novo -Algorithm SHA256/);
  execFileSync('node', [new URL('../scripts/copy-leitor-pc.cjs', import.meta.url).pathname]);
  const v = JSON.parse(fs.readFileSync(new URL('../public/leitor-pc/versao.json', import.meta.url), 'utf8'));
  assert.equal(v.versao, /\$VERSAO = '([\d.]+)'/.exec(t)[1]);
  assert.equal(v.sha256, crypto.createHash('sha256').update(ps).digest('hex'));
});

test('camera-perto-v1: foco contínuo, zoom 2x, troca de lente e leitura do meio nas duas telas', () => {
  const sc = fs.readFileSync(new URL('../services/barcodeScanner.ts', import.meta.url), 'utf8');
  assert.match(sc, /focusMode: 'continuous'/);
  assert.match(sc, /zoom: Math\.min\(2, Number\(caps\.zoom\.max\)\)/);
  for (const f of ['../components/ui/BarcodeScanButton.tsx', '../pages/admin/LeitorPcPage.tsx']) {
    const t = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.match(t, /abrirCameraTraseira\(deviceId\)/, f);
    assert.match(t, /recorteDoMeio\(video\)/, f);
    assert.match(t, /<CameraControles stream=\{streamAtual\} onTrocar=\{setDeviceId\} \/>/, f);
  }
});

test('foto-etiqueta-v1: botão "Foto da etiqueta" abre a câmera do celular e lê códigos + texto; o 📷 dos campos também', () => {
  const p = fs.readFileSync(new URL('../pages/admin/LeitorPcPage.tsx', import.meta.url), 'utf8');
  assert.match(p, /accept="image\/\*" capture="environment"/);
  assert.match(p, /lerTodosCodigosDaFoto\(file\)[\s\S]*quadroDeArquivo\(file, 3000\)[\s\S]*juntarLeituras\(codigos, texto\)/);
  const b = fs.readFileSync(new URL('../components/ui/BarcodeScanButton.tsx', import.meta.url), 'utf8');
  assert.match(b, /juntarLeituras\(codigos, texto\)/);
});
