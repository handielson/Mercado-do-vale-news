// etiqueta-texto-v1: o texto lido da etiqueta (OCR) vira IMEI 1, IMEI 2, serial e EAN sugeridos; o usuário troca o que sair errado.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerEtiqueta } from '../services/deviceIdentifiers.mjs';

const I1 = '865643073183577', I2 = '865643073183569';
const sug = (t) => lerEtiqueta(t).sugestao;

test('etiqueta com rótulos: cada um no seu lugar; O lido no lugar de 0 é corrigido', () => {
  assert.deepEqual(sug(`Redmi\nIMEI 1: ${I1}\nIMEI 2: 865643O73183569\nS/N: 50812/YB4C00123\nEAN 6941764465282`), { imei1: I1, imei2: I2, serial: '50812/YB4C00123', ean: '6941764465282' });
});
test('ordem trocada na etiqueta: o rótulo manda (o "2" do rótulo não gruda no número)', () => {
  assert.deepEqual(sug(`IMEI2 ${I2}\nIMEI1 ${I1}`), { imei1: I1, imei2: I2, serial: '', ean: '' });
});
test('sem rótulo: ordem de cima para baixo; número com espaços entre os grupos vale', () => {
  assert.deepEqual(sug(`MODEL 24117RN76L\n86564307318357 7\n865643 073183 569\nSN: 0074490208440B19`), { imei1: I1, imei2: I2, serial: '0074490208440B19', ean: '' });
});
test('dois IMEIs na mesma linha com SIM1/SIM2', () => {
  assert.deepEqual(sug(`IMEI(SIM1): ${I1} IMEI(SIM2): ${I2}`), { imei1: I1, imei2: I2, serial: '', ean: '' });
});
test('número que não passa na conferência não entra; pedaço de EAN não vira outro EAN', () => {
  const r = lerEtiqueta('IMEI 1: 865643073183578\nEAN 6941764465282\nModelo 2025 Preto');
  assert.equal(r.sugestao.imei1, '');
  assert.deepEqual(r.candidatos, [{ valor: '6941764465282', tipo: 'ean' }]);
});
