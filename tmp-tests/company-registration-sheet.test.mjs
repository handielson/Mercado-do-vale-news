// Ficha cadastral da empresa: monta as seções e o texto do WhatsApp a partir do cadastro e das escolhas.
// node --test tmp-tests/company-registration-sheet.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript';

const file = 'utils/companyRegistrationSheet.ts';
const { outputText } = transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ModuleKind.ES2022, target: ScriptTarget.ES2022 },
  fileName: file,
});
const sheet = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`);
const {
  buildRegistrationSheet, buildRegistrationSheetText, defaultSheetSelection, restoreSheetSelection,
  selectionForStorage, registrationDataFromCompany, SHEET_FIELDS, sheetFieldsFor,
} = sheet;

const fullData = {
  legalName: 'EMPRESA EXEMPLO LTDA', tradeName: 'Loja Exemplo', cnpj: '12.345.678/0001-90',
  stateRegistration: '123456789', municipalRegistration: '7654321',
  street: 'Rua das Flores', number: '10', complement: 'Loja A', neighborhood: 'Centro', city: 'Petrolina', state: 'PE', zipCode: '56300-000',
  phone: '(87) 3333-4444', whatsapp: '(87) 99999-0000', email: 'contato@exemplo.com', billingEmail: 'nf@exemplo.com', website: 'www.exemplo.com',
  responsible: 'Fulano de Tal',
  pix: 'CNPJ: 12.345.678/0001-90', bankName: 'Banco X', bankAgency: '0987', bankAccount: '12345-6', accountHolder: 'EMPRESA EXEMPLO LTDA',
  logo: null,
};
const issuedAt = new Date(2026, 11, 6, 14, 30);
const allOn = Object.fromEntries(SHEET_FIELDS.map(f => [f.key, true]));

test('financeiro vem desmarcado por padrão e não aparece', () => {
  const sections = buildRegistrationSheet(fullData, defaultSheetSelection());
  assert.equal(sections.some(s => s.id === 'financial'), false);
  const text = buildRegistrationSheetText(fullData, defaultSheetSelection(), { issuedAt });
  for (const secret of ['Banco X', '0987', '12345-6', 'Pix']) assert.equal(text.includes(secret), false, `vazou: ${secret}`);
});

test('financeiro marcado aparece por último, com aviso nenhum no texto', () => {
  const sections = buildRegistrationSheet(fullData, allOn);
  assert.equal(sections.at(-1).id, 'financial');
  assert.deepEqual(sections.at(-1).fields.map(f => f.label), ['Pix', 'Banco', 'Agência', 'Conta', 'Titular']);
});

test('campo vazio não aparece, nem seção vazia', () => {
  const data = { ...fullData, municipalRegistration: '  ', billingEmail: '', responsible: '' };
  const sections = buildRegistrationSheet(data, allOn);
  const labels = sections.flatMap(s => s.fields.map(f => f.label));
  assert.equal(labels.includes('Inscrição municipal'), false);
  assert.equal(labels.includes('E-mail para NF'), false);
  assert.equal(sections.some(s => s.id === 'responsible'), false);
  const text = buildRegistrationSheetText(data, allOn, { issuedAt });
  assert.equal(text.includes('Inscrição municipal'), false);
  assert.equal(text.includes('Responsável'), false);
});

test('ordem das seções e dos campos segue a ficha', () => {
  const sections = buildRegistrationSheet(fullData, allOn);
  assert.deepEqual(sections.map(s => s.id), ['identification', 'address', 'contact', 'responsible', 'financial']);
  assert.deepEqual(sections[0].fields.map(f => f.label), ['Razão social', 'Nome fantasia', 'CNPJ', 'Inscrição estadual', 'Inscrição municipal']);
  assert.deepEqual(sections[2].fields.map(f => f.label), ['Telefone', 'WhatsApp', 'E-mail', 'E-mail para NF', 'Site']);
  const text = buildRegistrationSheetText(fullData, allOn, { issuedAt });
  const positions = ['*Identificação*', '*Endereço*', '*Contato*', '*Responsável*', '*Dados financeiros*'].map(h => text.indexOf(h));
  assert.ok(positions.every(p => p >= 0), 'todas as seções no texto');
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
});

test('texto: sem linhas vazias duplicadas, seções separadas por uma linha em branco', () => {
  const data = { ...fullData, complement: '', municipalRegistration: '', responsible: '' };
  const text = buildRegistrationSheetText(data, allOn, { issuedAt });
  assert.equal(/\n\s*\n\s*\n/.test(text), false, 'linha vazia duplicada');
  assert.equal(text, text.trim());
  assert.ok(text.includes('\n\n📍 *Endereço*\n'), 'seção separada por linha em branco');
  assert.ok(text.endsWith('Emitida em 06/12/2026'));
  assert.ok(text.split('\n').every(line => line.length <= 80), 'linhas curtas');
});

test('cabeçalho só mostra o nome fantasia se ele foi escolhido', () => {
  const sel = { ...defaultSheetSelection(), tradeName: false };
  const text = buildRegistrationSheetText(fullData, sel, { issuedAt });
  assert.equal(text.includes('Loja Exemplo'), false);
  assert.ok(text.startsWith('📄 *FICHA CADASTRAL*'));
});

test('nada escolhido: só o cabeçalho e a data, sem erro', () => {
  const none = Object.fromEntries(SHEET_FIELDS.map(f => [f.key, false]));
  assert.deepEqual(buildRegistrationSheet(fullData, none), []);
  assert.equal(buildRegistrationSheetText(fullData, none, { issuedAt }), '📄 *FICHA CADASTRAL*\n\nEmitida em 06/12/2026');
});

test('escolha salva: financeiro nunca é guardado e sempre volta desmarcado', () => {
  const stored = selectionForStorage(allOn);
  for (const key of ['pix', 'bankName', 'bankAgency', 'bankAccount', 'accountHolder']) assert.equal(key in stored, false);
  const restored = restoreSheetSelection({ ...allOn, cnpj: false });
  assert.equal(restored.cnpj, false, 'lembra o que foi desmarcado');
  assert.equal(restored.pix, false);
  assert.equal(restored.bankAccount, false);
  assert.deepEqual(restoreSheetSelection('lixo'), defaultSheetSelection());
  assert.deepEqual(restoreSheetSelection(null), defaultSheetSelection());
});

test('mapeia o cadastro real (company_settings + perfil fiscal principal)', () => {
  const company = {
    name: 'Loja Exemplo', razaoSocial: 'EMPRESA EXEMPLO LTDA', cnpj: '12.345.678/0001-90', stateRegistration: '123',
    phone: '(87) 3333-4444', email: 'contato@exemplo.com', logo: 'data:image/png;base64,AAAA',
    address: { zipCode: '56300-000', street: 'Rua das Flores', number: '10', complement: '', neighborhood: 'Centro', city: 'PETROLINA', state: 'PE' },
    socialMedia: { website: '' }, pixKey: '12345678000190', pixKeyType: 'CNPJ', pixBeneficiaryName: 'EMPRESA EXEMPLO LTDA',
    bankName: '', bankAgency: '', bankAccount: '',
  };
  const fiscal = { municipalRegistration: '765', contactPerson: 'Fulano', mobilePhone: '87999990000', billingEmail: 'nf@exemplo.com', website: 'www.exemplo.com' };
  const data = registrationDataFromCompany(company, fiscal);
  assert.equal(data.whatsapp, '(87) 99999-0000');
  assert.equal(data.website, 'www.exemplo.com');
  assert.equal(data.pix, 'CNPJ: 12345678000190');
  assert.equal(data.responsible, 'Fulano');
  assert.equal(data.logo, 'data:image/png;base64,AAAA');
  const noFiscal = registrationDataFromCompany(company, null);
  assert.equal(noFiscal.municipalRegistration, '');
  assert.equal(noFiscal.whatsapp, '');
});

test('endereço monta linhas curtas e pula complemento vazio', () => {
  const sections = buildRegistrationSheet({ ...fullData, complement: '' }, defaultSheetSelection());
  const address = sections.find(s => s.id === 'address');
  assert.deepEqual(address.fields.map(f => [f.label, f.value]), [
    ['Logradouro', 'Rua das Flores, 10'], ['Bairro', 'Centro'], ['Cidade/UF', 'Petrolina/PE'], ['CEP', '56300-000'],
  ]);
});

test('WhatsApp igual ao telefone (só dígitos): uma linha "Telefone/WhatsApp" e uma caixa só', () => {
  const data = { ...fullData, phone: '(87) 98803-2612', whatsapp: '87 98803 2612' };
  const contact = buildRegistrationSheet(data, allOn).find(s => s.id === 'contact');
  assert.deepEqual(contact.fields.map(f => [f.label, f.value]).slice(0, 2), [['Telefone/WhatsApp', '(87) 98803-2612'], ['E-mail', 'contato@exemplo.com']]);
  assert.equal(contact.fields.some(f => f.label === 'WhatsApp'), false);
  const boxes = sheetFieldsFor(data).filter(f => f.section === 'contact').map(f => f.label);
  assert.deepEqual(boxes, ['Telefone/WhatsApp', 'E-mail', 'E-mail para NF', 'Site']);
  const text = buildRegistrationSheetText(data, allOn, { issuedAt });
  assert.ok(text.includes('\nTelefone/WhatsApp: (87) 98803-2612\n'));
  assert.equal(text.includes('\nWhatsApp:'), false);
});

test('e-mail de NF igual ao de contato (maiúsculas/espaços): uma linha "E-mail (contato e NF)"', () => {
  const data = { ...fullData, email: 'contato@exemplo.com', billingEmail: '  Contato@Exemplo.COM ' };
  const contact = buildRegistrationSheet(data, allOn).find(s => s.id === 'contact');
  assert.deepEqual(contact.fields.map(f => f.label), ['Telefone', 'WhatsApp', 'E-mail (contato e NF)', 'Site']);
  assert.equal(contact.fields.find(f => f.label === 'E-mail (contato e NF)').value, 'contato@exemplo.com');
  assert.deepEqual(sheetFieldsFor(data).filter(f => f.section === 'contact').map(f => f.key), ['phone', 'whatsapp', 'email', 'website']);
  const text = buildRegistrationSheetText(data, allOn, { issuedAt });
  assert.ok(text.includes('\nE-mail (contato e NF): contato@exemplo.com\n'));
  assert.equal(text.includes('E-mail para NF'), false);
});

test('diferentes continuam separados', () => {
  const boxes = sheetFieldsFor(fullData).filter(f => f.section === 'contact').map(f => f.label);
  assert.deepEqual(boxes, ['Telefone', 'WhatsApp', 'E-mail', 'E-mail para NF', 'Site']);
});

test('só WhatsApp ou só e-mail de NF cadastrado: não junta', () => {
  const data = { ...fullData, phone: '', email: '' };
  const contact = buildRegistrationSheet(data, allOn).find(s => s.id === 'contact');
  assert.deepEqual(contact.fields.map(f => f.label), ['WhatsApp', 'E-mail para NF', 'Site']);
});
