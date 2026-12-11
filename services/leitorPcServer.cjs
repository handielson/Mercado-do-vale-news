'use strict';

// leitor-pc-v1 (11/12/2026). Pedido do dono: "quero que ele [o celular] se transforme em um leitor como se fosse um acoplado no
// usb do pc" — "nos 2" (Lenovo da loja e Nitro).
// O celular (admin logado, página 📷 Leitor do PC) lê o código e manda aqui; o programa "Leitor MdV" do PC (PowerShell) espera
// em /leitor-pc/esperar e DIGITA o valor onde o cursor estiver, com Enter, como um leitor USB.
//   PC:     POST /leitor-pc/registrar {nome}      → { token (só uma vez), codigo (6 dígitos, 10 min) }
//           GET  /leitor-pc/estado                → { pareado, nome, codigo? }          (cabeçalho x-leitor-token)
//           GET  /leitor-pc/esperar               → { codigos: [{id, valor}] } em até 25 s (long-poll)
//   Admin:  POST /admin/leitor-pc/parear {codigo, nome?} · GET /admin/leitor-pc/pcs · POST /admin/leitor-pc/enviar {pc, valor}
//           POST /admin/leitor-pc/remover {pc}
// Segurança: o PC só recebe depois que um admin logado digita o código de pareamento; o token fica só no PC (aqui vai o sha256);
// o valor só tem caracteres imprimíveis (sem Enter/Tab/controles no meio), até 80.
const crypto = require('node:crypto');
// leitor-pc-qr-v1 (11/12/2026, dono: "não faz sentido ser um código só, temos que colocar um qr code"): o PC mostra um QR com o link
// do admin já com o código; o celular abre e pareia com um toque (a câmera do Leitor do PC também reconhece esse QR).
const SITE = process.env.MDV_SITE_URL || 'https://www.mercadodovale.com.br';
const linkParear = (codigo) => `${SITE}/admin/leitor-pc?parear=${codigo}`;

const ESPERA_MS = 25000;
const CODIGO_MIN = 10;
const ONLINE_S = 70;
const MAX_REGISTROS_HORA = 30;
const RE_VALOR = /^[\x20-\x7E]{1,80}$/;
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const clean = (v, n) => String(v ?? '').replace(/[^\x20-\x7EÀ-ÿ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function createLeitorPc({ pool, now = () => Date.now(), esperaMs = ESPERA_MS, logger = console } = {}) {
  let pronto = null;
  const ensure = () => (pronto ||= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS leitor_pc_dispositivos (id INT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(60) NOT NULL,
      token_hash CHAR(64) NOT NULL, codigo CHAR(6) NULL, codigo_expira DATETIME NULL, pareado TINYINT NOT NULL DEFAULT 0, removido TINYINT NOT NULL DEFAULT 0,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, visto_em DATETIME NULL, UNIQUE KEY uk_token (token_hash), KEY idx_codigo (codigo)) DEFAULT CHARSET=utf8mb4`);
    await pool.query(`CREATE TABLE IF NOT EXISTS leitor_pc_leituras (id BIGINT AUTO_INCREMENT PRIMARY KEY, pc_id INT NOT NULL, valor VARCHAR(80) NOT NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, entregue_em DATETIME NULL, KEY idx_pc (pc_id, entregue_em)) DEFAULT CHARSET=utf8mb4`);
  })().catch((e) => { pronto = null; throw e; }));
  const esperando = new Map(); // pc_id → Set<() => void>
  const acordar = (id) => { for (const f of esperando.get(id) || []) f(); esperando.delete(id); };
  const registros = [];
  const erro = (st, msg) => Object.assign(new Error(msg), { statusCode: st });
  const novoCodigo = () => String(crypto.randomInt(0, 1e6)).padStart(6, '0');

  async function doToken(headers = {}) {
    const t = String(headers['x-leitor-token'] || '');
    if (t.length < 40) throw erro(401, 'Leitor sem token.');
    await ensure();
    const [r] = await pool.query('SELECT * FROM leitor_pc_dispositivos WHERE token_hash = ? AND removido = 0', [sha(t)]);
    if (!r?.[0]) throw erro(401, 'Leitor não reconhecido: registre de novo.');
    return r[0];
  }

  async function registrar(b = {}) {
    const agora = now();
    while (registros.length && agora - registros[0] > 3600e3) registros.shift();
    if (registros.length >= MAX_REGISTROS_HORA) throw erro(429, 'Muitos registros nesta hora.');
    registros.push(agora);
    await ensure();
    const token = crypto.randomBytes(32).toString('hex');
    const codigo = novoCodigo();
    await pool.query('INSERT INTO leitor_pc_dispositivos (nome, token_hash, codigo, codigo_expira) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))',
      [clean(b.nome, 60) || 'PC', sha(token), codigo, CODIGO_MIN]);
    return { token, codigo, validoMin: CODIGO_MIN };
  }

  async function estado(headers) {
    const d = await doToken(headers);
    await pool.query('UPDATE leitor_pc_dispositivos SET visto_em = NOW() WHERE id = ?', [d.id]);
    if (Number(d.pareado)) return { pareado: true, nome: d.nome };
    // ainda não pareado: código novo se o anterior venceu
    const [v] = await pool.query('SELECT codigo FROM leitor_pc_dispositivos WHERE id = ? AND codigo IS NOT NULL AND codigo_expira > NOW()', [d.id]);
    let codigo = v?.[0]?.codigo;
    if (!codigo) { codigo = novoCodigo(); await pool.query('UPDATE leitor_pc_dispositivos SET codigo = ?, codigo_expira = DATE_ADD(NOW(), INTERVAL ? MINUTE) WHERE id = ?', [codigo, CODIGO_MIN, d.id]); }
    return { pareado: false, nome: d.nome, codigo, validoMin: CODIGO_MIN, link: linkParear(codigo) };
  }

  /** PNG do QR de pareamento (link do admin com o código). Só para PC ainda não pareado. */
  async function qr(headers) {
    const e = await estado(headers);
    if (e.pareado) throw erro(409, 'Este PC já está pareado.');
    const QR = require('qrcode');
    return QR.toBuffer(e.link, { type: 'png', width: 240, margin: 1, errorCorrectionLevel: 'M' });
  }

  async function pegarPendentes(id) {
    const [rows] = await pool.query('SELECT id, valor FROM leitor_pc_leituras WHERE pc_id = ? AND entregue_em IS NULL AND criado_em > NOW() - INTERVAL 2 MINUTE ORDER BY id LIMIT 20', [id]);
    const saida = [];
    // Marca uma a uma e só entrega a que ESTA chamada marcou: duas esperas ao mesmo tempo não entregam a mesma leitura (leitor-pc-unica-v1).
    for (const x of rows || []) {
      const [u] = await pool.query('UPDATE leitor_pc_leituras SET entregue_em = NOW() WHERE id = ? AND entregue_em IS NULL', [x.id]);
      if (u && u.affectedRows === 1) saida.push({ id: Number(x.id), valor: x.valor });
    }
    return saida;
  }

  async function esperar(headers) {
    const d = await doToken(headers);
    if (!Number(d.pareado)) return { pareado: false, codigos: [] };
    await pool.query('UPDATE leitor_pc_dispositivos SET visto_em = NOW() WHERE id = ?', [d.id]);
    let codigos = await pegarPendentes(d.id);
    if (codigos.length) return { pareado: true, codigos };
    await new Promise((ok) => {
      const set = esperando.get(d.id) || new Set();
      let t = null;
      const fim = () => { clearTimeout(t); set.delete(fim); ok(); };
      t = setTimeout(fim, esperaMs);
      set.add(fim); esperando.set(d.id, set);
    });
    codigos = await pegarPendentes(d.id);
    return { pareado: true, codigos };
  }

  async function parear(b = {}) {
    const codigo = String(b.codigo || '').replace(/\D/g, '');
    if (codigo.length !== 6) throw erro(400, 'O código tem 6 números (aparece no Leitor MdV do PC).');
    await ensure();
    const [r] = await pool.query('SELECT id, nome FROM leitor_pc_dispositivos WHERE codigo = ? AND codigo_expira > NOW() AND removido = 0 AND pareado = 0 ORDER BY id DESC LIMIT 1', [codigo]);
    if (!r?.[0]) throw erro(404, 'Código não encontrado ou vencido. Veja o código novo no PC.');
    const nome = clean(b.nome, 60) || r[0].nome;
    await pool.query('UPDATE leitor_pc_dispositivos SET pareado = 1, codigo = NULL, codigo_expira = NULL, nome = ? WHERE id = ?', [nome, r[0].id]);
    return { ok: true, pc: { id: Number(r[0].id), nome } };
  }

  async function pcs() {
    await ensure();
    const [rows] = await pool.query('SELECT id, nome, TIMESTAMPDIFF(SECOND, visto_em, NOW()) AS seg FROM leitor_pc_dispositivos WHERE pareado = 1 AND removido = 0 ORDER BY nome');
    return { pcs: (rows || []).map((x) => ({ id: Number(x.id), nome: x.nome, online: x.seg != null && Number(x.seg) <= ONLINE_S, vistoHaSeg: x.seg == null ? null : Number(x.seg) })) };
  }

  async function enviar(b = {}) {
    const id = Number(b.pc);
    const valor = String(b.valor ?? '').trim();
    if (!Number.isInteger(id) || id <= 0) throw erro(400, 'Escolha o PC.');
    if (!RE_VALOR.test(valor)) throw erro(400, 'Valor inválido (só letras, números e símbolos simples, até 80).');
    await ensure();
    const [r] = await pool.query('SELECT id FROM leitor_pc_dispositivos WHERE id = ? AND pareado = 1 AND removido = 0', [id]);
    if (!r?.[0]) throw erro(404, 'PC não encontrado.');
    const [ins] = await pool.query('INSERT INTO leitor_pc_leituras (pc_id, valor) VALUES (?, ?)', [id, valor]);
    acordar(id);
    // espera até 3 s para dizer se o PC já pegou
    for (let i = 0; i < 6; i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      const [e] = await pool.query('SELECT entregue_em FROM leitor_pc_leituras WHERE id = ?', [ins.insertId]);
      if (e?.[0]?.entregue_em) return { ok: true, entregue: true };
    }
    return { ok: true, entregue: false };
  }

  async function remover(b = {}) {
    await ensure();
    await pool.query('UPDATE leitor_pc_dispositivos SET removido = 1 WHERE id = ?', [Number(b.pc) || 0]);
    acordar(Number(b.pc));
    return { ok: true };
  }

  function register(fastify, { requireAdminBearerToken }) {
    const resp = (fn) => async (request, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(request); }
      catch (e) { if (e?.statusCode) return reply.code(e.statusCode).send({ error: e.message }); logger.error?.('[leitor-pc]', e?.message || e); return reply.code(500).send({ error: 'Falha no Leitor do PC.' }); }
    };
    fastify.post('/leitor-pc/registrar', resp((r) => registrar(r.body || {})));
    fastify.get('/leitor-pc/estado', resp((r) => estado(r.headers)));
    fastify.get('/leitor-pc/esperar', resp((r) => esperar(r.headers)));
    fastify.get('/leitor-pc/qr.png', async (request, reply) => { // leitor-pc-qr-v1
      try { const png = await qr(request.headers); return reply.header('Cache-Control', 'no-store').type('image/png').send(png); }
      catch (e) { return reply.code(e?.statusCode || 500).send({ error: e?.message || 'Falha no QR.' }); }
    });
    fastify.post('/admin/leitor-pc/parear', { preHandler: requireAdminBearerToken }, resp((r) => parear(r.body || {})));
    fastify.get('/admin/leitor-pc/pcs', { preHandler: requireAdminBearerToken }, resp(() => pcs()));
    fastify.post('/admin/leitor-pc/enviar', { preHandler: requireAdminBearerToken }, resp((r) => enviar(r.body || {})));
    fastify.post('/admin/leitor-pc/remover', { preHandler: requireAdminBearerToken }, resp((r) => remover(r.body || {})));
  }

  return { registrar, estado, esperar, parear, pcs, enviar, remover, qr, register };
}

function registerLeitorPcRoutes(fastify, { pool, requireAdminBearerToken, logger } = {}) {
  const l = createLeitorPc({ pool, logger });
  l.register(fastify, { requireAdminBearerToken });
  return l;
}

module.exports = { createLeitorPc, registerLeitorPcRoutes, RE_VALOR, linkParear };
