'use strict';
// senha-inicial-v1 (23/12/2026, pedido do dono): no primeiro acesso, a conta criada pela loja troca a senha antes de entrar.
// O link vai só para o contato que já está no cadastro; quem tenta entrar não escolhe o destino.
const crypto = require('node:crypto');

const digitos = (v) => String(v || '').replace(/\D/g, '');

function ehInicial(senha, documento) {
  const doc = digitos(documento);
  const s = String(senha || '');
  return doc.length >= 11 && (s.length === 5 || s.length === 6) && doc.startsWith(s);
}

function precisaTrocar(senha, conta) {
  return String(conta?.customer_type || '').toUpperCase() !== 'ADMIN' && ehInicial(senha, conta?.cpf_cnpj);
}

function createSenhaInicial({ pool, ensureTable, hashToken, publicUrl, sendWhatsApp, sendEmail, normalizePhone,
  ttlMinutos = () => 60, logger = console }) {
  const resposta = (message, extra) => ({ error: message, message, code: 'password_change_required', ...extra });
  const semContato = () => resposta('Para proteger sua conta, você precisa criar uma senha nova. Fale com a loja para receber o link.', { sent: false });

  // Devolve o corpo da resposta (403). Nunca entrega sessão nem link pela tela.
  async function pedirTroca(conta) {
    await ensureTable();
    const phone = normalizePhone(conta.phone);
    const email = String(conta.email || '').trim();
    if (!phone && !email) return semContato();
    const destino = phone ? `WhatsApp com final ${phone.slice(-2)}` : 'e-mail do seu cadastro';
    const ok = () => resposta(`Para proteger sua conta, crie uma senha nova. Mandamos o link para o ${destino}.`, { sent: true });

    const [recentes] = await pool.query(
      `SELECT SUM(used_at IS NULL AND created_at >= DATE_SUB(NOW(), INTERVAL 10 MINUTE)) AS agora, COUNT(*) AS dia
       FROM customer_auth_password_resets WHERE customer_id = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 1 DAY)`, [conta.id]);
    if (Number(recentes?.[0]?.agora || 0) > 0) return ok(); // o link anterior ainda vale
    if (Number(recentes?.[0]?.dia || 0) >= 5) return semContato();

    const token = crypto.randomBytes(32).toString('base64url');
    const id = crypto.randomUUID();
    const minutos = ttlMinutos();
    await pool.query('UPDATE customer_auth_password_resets SET used_at = NOW() WHERE customer_id = ? AND used_at IS NULL', [conta.id]);
    await pool.query(
      `INSERT INTO customer_auth_password_resets (id, customer_id, token_hash, expires_at)
       VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))`, [id, conta.id, hashToken(token), minutos]);
    const link = `${publicUrl()}/redefinir-senha?token=${encodeURIComponent(token)}`;
    const nome = String(conta.name || 'Cliente').trim().split(/\s+/)[0];
    const linhas = [`Olá, ${nome}! 🔐`, '', 'Para proteger sua conta no Mercado do Vale, crie uma senha nova.',
      `Abra o link em até ${minutos} minutos:`, link, '', 'Se não foi você que tentou entrar, ignore esta mensagem.'];
    let enviado = false;
    try {
      if (phone) enviado = Boolean((await sendWhatsApp(phone, linhas.join('\n')))?.ok);
      else enviado = Boolean((await sendEmail({ to: email, subject: 'Crie sua senha nova - Mercado do Vale', text: linhas.join('\n'),
        html: `<p>Olá!</p><p>Para proteger sua conta no Mercado do Vale, crie uma senha nova em até ${minutos} minutos.</p><p><a href="${link}">Criar senha nova</a></p><p>Se não foi você que tentou entrar, ignore esta mensagem.</p>` }))?.sent);
    } catch (e) { logger.warn('[senha-inicial] envio falhou:', e?.message || e); }
    if (enviado) return ok();
    await pool.query('UPDATE customer_auth_password_resets SET used_at = NOW() WHERE id = ?', [id]);
    return semContato();
  }
  return { ehInicial, precisaTrocar, pedirTroca };
}

module.exports = { createSenhaInicial, ehInicial, precisaTrocar };
