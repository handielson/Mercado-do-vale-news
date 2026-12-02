'use strict';
// admin-password-preserved-v1: o bootstrap do admin (ensureDefaultAdminAccount, roda a cada início da API) só CRIA o login
// quando ele não existe. Antes, com MDV_ADMIN_PASSWORD/ADMIN_PASSWORD no .env, o INSERT ... ON DUPLICATE KEY UPDATE voltava
// password_hash/salt para a senha do .env a cada reinício (o dono perdia a senha trocada).
// Uso: node deploy-vps-server-only.cjs --admin-password-preserved-only   (ou --admin-password-preserved-check)
const MARK = 'admin-password-preserved-v1';
const OLD = [
  '  const authEmail = normalizeAuthEmail(customer.email || email);',
  '  const authCpfCnpj = normalizeAuthDocument(customer.cpf_cnpj || cpfCnpj) || null;',
  '  const { salt, hash } = await hashVpsPassword(password);',
  '  await pool.query(',
  '    `INSERT INTO customer_auth (customer_id, email, cpf_cnpj, password_hash, salt)',
  '     VALUES (?, ?, ?, ?, ?)',
  '     ON DUPLICATE KEY UPDATE email = VALUES(email), cpf_cnpj = VALUES(cpf_cnpj), password_hash = VALUES(password_hash), salt = VALUES(salt), updated_at = NOW()`,',
  '    [customer.id, authEmail, authCpfCnpj, hash, salt]',
  '  );',
  '  console.log(`[auth] Default admin VPS login ensured for ${authEmail}`);',
].join('\n');
const NEW = [
  `  // ${MARK}: login do admin que já existe nunca é sobrescrito (nem senha, nem e-mail/CPF); só cria quando não existe.`,
  "  const [existingLogin] = await pool.query('SELECT customer_id FROM customer_auth WHERE customer_id = ? LIMIT 1', [customer.id]);",
  '  if (existingLogin?.[0]) {',
  "    console.log('[auth] Admin login já existe; senha preservada');",
  '    return customer;',
  '  }',
  '  const authEmail = normalizeAuthEmail(customer.email || email);',
  '  const authCpfCnpj = normalizeAuthDocument(customer.cpf_cnpj || cpfCnpj) || null;',
  '  const { salt, hash } = await hashVpsPassword(password);',
  '  await pool.query(',
  '    `INSERT INTO customer_auth (customer_id, email, cpf_cnpj, password_hash, salt)',
  '     VALUES (?, ?, ?, ?, ?)',
  '     ON DUPLICATE KEY UPDATE customer_id = customer_id`,',
  '    [customer.id, authEmail, authCpfCnpj, hash, salt]',
  '  );',
  '  console.log(`[auth] Default admin VPS login created for ${authEmail}`);',
].join('\n');

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(OLD).length - 1;
  if (n !== 1) throw Error(`${MARK}: trecho do bootstrap do admin encontrado ${n} vezes`);
  return next.replace(OLD, () => NEW);
}

function deploy(ctx) {
  return require('./deploy-openai-finance.cjs').deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'admin-password-preserved' });
}

module.exports = { patch, deploy, MARK };
