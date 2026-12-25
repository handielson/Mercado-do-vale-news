'use strict';
// admin-notificacoes-v1 (10/12/2026, dono: "precisamos colocar um sino de notificações para ver essas, era so clicar, ver a notificação que ja
// vem com a previa e o link para clicar e ir para onde precisa de atenção"): cada aviso que os agentes mandam para o 📥 Precisa de você ou o
// 📊 Resultados (POST /agent/monitor/alert) também fica guardado aqui e aparece no sino do admin.
//   GET  /admin/notificacoes?aba=precisa|resultados|todas&limite=30  → { naoLidas: {precisa, resultados}, itens: [...] }
//   POST /admin/notificacoes/lidas { ids: [..] } ou { todas: true, aba }
// Link: o primeiro endereço do texto (painel, anúncio, página do servidor); sem endereço, a página de agentes do painel.
const crypto = require('node:crypto');
const MARK = 'admin-notificacoes-v1';
const SETORES = new Set(['precisa', 'resultados']);
const PAINEL = 'https://servidor.mercadodovale.com.br/agentes.html';
const limpa = (t, n) => String(t ?? '').replace(/\u0000/g, '').trim().slice(0, n);

/** Primeiro link do texto (aceita "servidor.mercadodovale.com.br/x" sem https). Pura. */
function linkDo(texto) {
  const t = String(texto || '');
  const m = t.match(/https?:\/\/[^\s<>"')]+/i) || t.match(/\b((?:[a-z0-9-]+\.)+(?:com\.br|com|app|net)\/[^\s<>"')]*)/i);
  if (!m) return PAINEL;
  const u = m[0].replace(/[.,;:!?]+$/, '');
  return /^https?:/i.test(u) ? u : `https://${u}`;
}
/** Título = 1ª linha sem negrito do WhatsApp; prévia = o resto, até 400 letras. Pura. */
function partes(texto) {
  const linhas = String(texto || '').replace(/\*/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !/^-{6,}$/.test(l));
  return { titulo: limpa(linhas[0] || 'Aviso', 200), previa: limpa(linhas.slice(1).join('\n'), 400) };
}

function createAdminNotifications({ pool }) {
  let pronto = null;
  const tabela = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS admin_notificacoes (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, setor VARCHAR(20) NOT NULL, titulo VARCHAR(200) NOT NULL, previa VARCHAR(400) NULL,
      link VARCHAR(500) NULL, chave CHAR(40) NOT NULL, urgente TINYINT(1) NOT NULL DEFAULT 0, lida_em DATETIME NULL,
      criada_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, INDEX idx_admin_notif (setor, lida_em, criada_em), UNIQUE KEY uq_admin_notif (chave)
    ) DEFAULT CHARSET=utf8mb4`).then(async () => { // proposta-no-admin-v1: texto inteiro para abrir o aviso no próprio admin
    const [col] = await pool.query("SHOW COLUMNS FROM admin_notificacoes LIKE 'texto'");
    if (!col.length) await pool.query('ALTER TABLE admin_notificacoes ADD COLUMN texto TEXT NULL');
  }).catch((e) => { pronto = null; throw e; }));

  async function registrar(body = {}) {
    const setor = String(body.grupo || '');
    if (!SETORES.has(setor)) return null;
    const texto = String(body.text ?? '');
    if (!texto.trim()) return null;
    await tabela();
    const { titulo, previa } = partes(texto);
    const urgente = /urgente|🚨/i.test(titulo) ? 1 : 0;
    // mesmo texto no mesmo minuto = um só
    const chave = crypto.createHash('sha1').update(`${setor}|${texto}|${Math.floor(Date.now() / 60000)}`).digest('hex');
    await pool.query('INSERT IGNORE INTO admin_notificacoes (setor,titulo,previa,link,chave,urgente,texto) VALUES (?,?,?,?,?,?,?)', [setor, titulo, previa || null, linkDo(texto), chave, urgente, limpa(texto.replace(/\*/g, ''), 8000)]);
    return true;
  }
  async function listar(q = {}) {
    await tabela();
    const aba = ['precisa', 'resultados'].includes(q.aba) ? q.aba : 'todas';
    const limite = Math.min(Math.max(Number.parseInt(q.limite, 10) || 30, 1), 100);
    const [itens] = await pool.query(`SELECT id, setor, titulo, previa, texto, link, urgente, lida_em, criada_em FROM admin_notificacoes
      ${aba === 'todas' ? '' : 'WHERE setor = ?'} ORDER BY criada_em DESC, id DESC LIMIT ?`, aba === 'todas' ? [limite] : [aba, limite]);
    const [cont] = await pool.query("SELECT setor, COUNT(*) n FROM admin_notificacoes WHERE lida_em IS NULL AND criada_em >= NOW() - INTERVAL 30 DAY GROUP BY setor");
    const naoLidas = { precisa: 0, resultados: 0 }; for (const c of cont) naoLidas[c.setor] = Number(c.n);
    return { naoLidas, itens: itens.map((x) => ({ ...x, propostas: propostasDo(x.texto || `${x.titulo}\n${x.previa || ''}`), urgente: !!x.urgente, lida: !!x.lida_em })) };
  }
  async function marcarLidas(b = {}) {
    await tabela();
    if (b.todas) {
      const aba = ['precisa', 'resultados'].includes(b.aba) ? b.aba : null;
      const [r] = await pool.query(`UPDATE admin_notificacoes SET lida_em = NOW() WHERE lida_em IS NULL ${aba ? 'AND setor = ?' : ''}`, aba ? [aba] : []);
      return { lidas: r.affectedRows };
    }
    const ids = (Array.isArray(b.ids) ? b.ids : []).map((x) => Number(x)).filter((x) => Number.isInteger(x) && x > 0).slice(0, 200);
    if (!ids.length) return { lidas: 0 };
    const [r] = await pool.query('UPDATE admin_notificacoes SET lida_em = NOW() WHERE lida_em IS NULL AND id IN (?)', [ids]);
    return { lidas: r.affectedRows };
  }
  /** Liga no aviso dos agentes (sem mudar o envio) e registra as rotas do admin. */
  function install(fastify, { botMonitorApi, requireAdmin }) {
    if (botMonitorApi && typeof botMonitorApi.alert === 'function' && !botMonitorApi.alert.__notif) {
      const original = botMonitorApi.alert.bind(botMonitorApi);
      const envolvido = async (body = {}) => {
        const r = await original(body);
        if (r && r.ok !== false && !r.skipped) registrar(body).catch((e) => console.warn('[admin-notificacoes]', e?.message || e));
        return r;
      };
      envolvido.__notif = true;
      botMonitorApi.alert = envolvido;
    }
    fastify.get('/admin/notificacoes', { preHandler: requireAdmin }, async (req, reply) => { reply.header('Cache-Control', 'no-store'); return listar(req.query || {}); });
    fastify.post('/admin/notificacoes/lidas', { preHandler: requireAdmin }, async (req) => marcarLidas(req.body || {}));
  }
  return { registrar, listar, marcarLidas, install };
}
/** Propostas (#N) citadas no aviso, sem repetir (até 5). Pura. */
function propostasDo(texto) { return [...new Set([...String(texto || '').matchAll(/#(\d{1,6})\b/g)].map((m) => Number(m[1])))].slice(0, 5); }
module.exports = { MARK, createAdminNotifications, linkDo, partes, propostasDo };
