'use strict';
// compra-sem-conta-v1 + senha-inicial-v1 (23/12/2026, pedido do dono).
// Uso: node deploy-vps-server-only.cjs --compra-sem-conta-check   (e depois --compra-sem-conta-only)
const openAiFinance = require('./deploy-openai-finance.cjs');
const MARK = 'compra-sem-conta-v1';
const MODULES = ['services/senhaInicial.cjs', 'services/guestCheckout.cjs', 'services/customerAuthProtection.cjs'];
const LOGIN = "fastify.post('/auth/login', { config:";
const FIM_LOGIN = '  return authResponseForCustomer(row);\n});\n\nconst customerPhoneVerification = createCustomerPhoneVerification({';
const REG = "    return reply.code(400).send({ error: 'A senha deve ter pelo menos 6 caracteres' });\n  }\n\n  await customerPhoneVerification.ensure();";
const TROCA = "  if (!customer) return reply.code(404).send({ error: 'Cliente nao encontrado' });\n  const { salt, hash } = await hashVpsPassword(password);\n  await pool.query(\n    `INSERT INTO customer_auth (customer_id, email, cpf_cnpj, password_hash, salt)";
const RESET = "    await connection.query('UPDATE customer_auth SET password_hash = ?, salt = ?, updated_at = NOW() WHERE customer_id = ?', [hash, salt, customer.id]);";
const PROXY = "      pathname === '/auth/register' ||\n";
const PEDIDO = "fastify.post('/orders/:orderId/purchase-notification',";
const MSG = "'Escolha uma senha diferente da senha inicial.'";
const TROCAS = [
  [LOGIN, `// senha-inicial-v1: conta criada pela loja troca a senha no primeiro acesso; o link vai para o contato do cadastro.
const senhaInicialVps = require('./services/senhaInicial.cjs').createSenhaInicial({
  pool, ensureTable: () => ensurePasswordResetTable(), hashToken: (t) => hashAuthResetToken(t), publicUrl: () => getPublicAppUrl(),
  sendWhatsApp: (phone, text) => sendDeliveryWhatsappText(phone, text), sendEmail: (m) => sendTransactionalEmail(m),
  normalizePhone: (v) => normalizeAuthWhatsApp(v),
  ttlMinutos: () => Math.max(10, Number(process.env.VPS_AUTH_PASSWORD_RESET_TTL_MINUTES || 60)),
});

${LOGIN}`],
  [FIM_LOGIN, `  if (senhaInicialVps.precisaTrocar(password, row)) return reply.code(403).send(await senhaInicialVps.pedirTroca(row));

${FIM_LOGIN}`],
  [REG, REG.replace('\n\n', `\n  if (senhaInicialVps.ehInicial(password, cpfCnpj)) return reply.code(400).send({ error: ${MSG} });\n\n`)],
  [TROCA, TROCA.replace('\n  const {', `\n  if (senhaInicialVps.ehInicial(password, customer.cpf_cnpj)) return reply.code(400).send({ error: ${MSG} });\n  const {`)],
  [RESET, `    if (senhaInicialVps.ehInicial(password, customer.cpf_cnpj)) {
      await connection.rollback();
      return reply.code(400).send({ error: ${MSG} });
    }
${RESET}`],
  [PROXY, `${PROXY}      pathname === '/guest/checkout' ||\n      pathname === '/guest/orders/view' ||\n`],
  [PEDIDO, `// ${MARK}: Pix/cartão só com nome e WhatsApp; o servidor cria o pedido e confere preço e estoque.
require('./services/guestCheckout.cjs').createGuestCheckout({
  pool, secret: VPS_AUTH_SECRET, normalizePhone: normalizeVerificationPhone, getAuth: (request) => getVpsBearerAuthContext(request),
  chamar: async (url, payload) => {
    const r = await fastify.inject({ method: 'POST', url, headers: { 'content-type': 'application/json', 'x-sync-key': process.env.SYNC_SECRET }, payload });
    let body = {}; try { body = JSON.parse(r.payload || '{}'); } catch { /* resposta sem JSON */ }
    return { statusCode: r.statusCode, body };
  },
}).register(fastify, { clientIp: verificationClientIp });

${PEDIDO}`],
];

function patch(source) {
  let next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  for (const [de, para] of TROCAS) {
    const n = next.split(de).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora (${n}) ${de.slice(0, 70)}`);
    next = next.replace(de, () => para);
  }
  return next;
}
const deploy = (ctx) => openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: MODULES, backupSlug: 'compra-sem-conta' });
module.exports = { patch, deploy, MARK, MODULES };
