// leitor-pc-campos-v1: a etiqueta do celular cai em cada campo certo da tela do MdV no PC.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { papelDoCampo } from '../services/leitorTela.ts';

const campo = (id, attrs = {}, name = '') => ({ id, name, getAttribute: (n) => attrs[n] ?? null });

test('papel do campo: data-leitor manda; depois id/nome', () => {
  assert.equal(papelDoCampo(campo('x', { 'data-leitor': 'imei2' })), 'imei2');
  assert.equal(papelDoCampo(campo('manual-imei1')), 'imei1');
  assert.equal(papelDoCampo(campo('manual-imei2')), 'imei2');
  assert.equal(papelDoCampo(campo('imei_2')), 'imei2');
  assert.equal(papelDoCampo(campo('manual-serial')), 'serial');
  assert.equal(papelDoCampo(campo('produto-ean')), 'ean');
  assert.equal(papelDoCampo(campo('', {}, 'gtin')), 'ean');
  assert.equal(papelDoCampo(campo('boolean-clean')), null, '"ean" dentro de outra palavra não conta');
  assert.equal(papelDoCampo(campo('preco')), null);
});

test('telas ligadas: receptor no admin, Bipar trata, campos marcados, galeria no celular e no PC', () => {
  const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(ler('layouts/AdminLayout.tsx'), /<LeitorTelaReceptor \/>/);
  assert.match(ler('components/admin/LeitorTelaReceptor.tsx'), /\/admin\/leitor-pc\/tela-esperar/);
  assert.match(ler('components/entrada/ScanEntryTab.tsx'), /addEventListener\(EVENTO_ETIQUETA/);
  assert.match(ler('components/ui/IMEIInput.tsx'), /data-leitor=\{papelLeitor\}/);
  assert.match(ler('components/ui/EANInput.tsx'), /data-leitor="ean"/);
  const pg = ler('pages/admin/LeitorPcPage.tsx');
  assert.match(pg, /\/admin\/leitor-pc\/etiqueta/);
  assert.match(pg, /<input ref=\{galeriaRef\} type="file" accept="image\/\*" className="hidden"/);
  const bs = ler('components/ui/BarcodeScanButton.tsx');
  assert.match(bs, /<input ref=\{galeriaRef\} type="file" accept="image\/\*" className="hidden"/);
  assert.match(bs, /onDrop=/);
});
