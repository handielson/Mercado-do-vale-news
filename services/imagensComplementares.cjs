'use strict';

// imagens-complementares-v1 (08/12/2026, pedido do dono): "crie os campos para eu upar as fotos que precisa e se um dia quiser
// mudar é só mudar ela nesse local. Tipo C, V8 e outros" — imagens que complementam as fotos dos anúncios do Mercado Livre.
// Fonte única (como Insumos e envio): o admin cadastra; a equipe de anúncios do painel do CCE lê pela rota do monitor.
//
// Regras:
// - Vaga = nome + quando usar (conectores e/ou palavras do título) + foto atual + versão + ativo + ordem.
//   Nascem: USB-C (Tipo C), Micro USB (V8), Lightning (iPhone), USB-A — sem foto até o dono enviar.
// - Trocar a foto: a nova substitui (versão + 1), a antiga fica no disco e no histórico (nunca apaga arquivo).
//   Cada versão tem nome próprio de arquivo: a URL de uma versão nunca muda (o ML baixa e guarda a dele).
// - Validação: jpg, png ou webp; os dois lados com pelo menos 500 px (mínimo do ML); abaixo de 1200 px salva com aviso.
// - Guardadas onde o MdV guarda as fotos de produto: /var/www/mdv-api/uploads (servido em https://api.xiaomipetrolina.com.br/images/),
//   na pasta uploads/complementares/<id>/.
// - Vaga não se apaga: desativa (fica fora da rota dos agentes).

const fs = require('fs');
const path = require('path');

const CONECTORES = ['USB-C', 'Micro USB', 'Lightning', 'USB-A', 'Mini USB', 'USB-B'];
const PADRAO = [
  { slug: 'usb-c', nome: 'USB-C (Tipo C)', conectores: ['USB-C'], ordem: 1 },
  { slug: 'micro-usb', nome: 'Micro USB (V8)', conectores: ['Micro USB'], ordem: 2 },
  { slug: 'lightning', nome: 'Lightning (iPhone)', conectores: ['Lightning'], ordem: 3 },
  { slug: 'usb-a', nome: 'USB-A', conectores: ['USB-A'], ordem: 4 },
];
const MIN_PX = 500;
const RECOMENDADO_PX = 1200;
const MAX_BYTES = 15 * 1024 * 1024;
const FORMATOS = { jpeg: 'jpg', png: 'png', webp: 'webp' };

const txt = (v, n = 120) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const fail = (statusCode, message) => { throw Object.assign(new Error(message), { statusCode }); };
const json = (v, d) => { if (v == null || v === '') return d; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return d; } };
const semAcento = (x) => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const slugDe = (nome) => semAcento(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'imagem';

// ---------- núcleo puro (testado) ----------
/** Conectores válidos (nomes canônicos, sem repetir). Aceita lista ou texto "USB-C, Lightning". */
function normalizarConectores(v) {
  const lista = Array.isArray(v) ? v : String(v ?? '').split(/[,;\n]/);
  const out = [];
  for (const x of lista) { const c = CONECTORES.find((k) => semAcento(k) === semAcento(txt(x, 20))); if (c && !out.includes(c)) out.push(c); }
  return out;
}
/** Palavras do título (minúsculas, sem acento, sem repetir; até 20). Aceita lista ou texto separado por vírgula. */
function normalizarPalavras(v) {
  const lista = Array.isArray(v) ? v : String(v ?? '').split(/[,;\n]/);
  const out = [];
  for (const x of lista) { const p = semAcento(txt(x, 40)); if (p && !out.includes(p)) out.push(p); }
  return out.slice(0, 20);
}
/** Confere a imagem pelos metadados do sharp. Devolve { ext, largura, altura, aviso } ou lança 400. */
function validarImagem(meta = {}, bytes = 0) {
  if (!(bytes > 0)) fail(400, 'Arquivo vazio.');
  if (bytes > MAX_BYTES) fail(400, 'Imagem grande demais (máximo 15 MB).');
  const ext = FORMATOS[String(meta.format || '').toLowerCase()];
  if (!ext) fail(400, 'Formato não aceito: envie JPG, PNG ou WEBP.');
  const largura = Number(meta.width) || 0; const altura = Number(meta.height) || 0;
  // EXIF de rotação 5-8 troca largura e altura na tela; para o mínimo tanto faz (os dois lados contam).
  if (largura < MIN_PX || altura < MIN_PX) fail(400, `Imagem pequena (${largura}×${altura} px): o Mercado Livre pede pelo menos ${MIN_PX} px em cada lado. O ideal é ${RECOMENDADO_PX} px ou mais.`);
  const aviso = largura < RECOMENDADO_PX || altura < RECOMENDADO_PX ? `Salva. O ML recomenda ${RECOMENDADO_PX} px ou mais (esta tem ${largura}×${altura}): o zoom do anúncio fica melhor.` : '';
  return { ext, largura, altura, aviso };
}
/** Vaga do banco → objeto da API. */
function vagaDe(row) {
  return { id: Number(row.id), slug: row.slug, nome: row.nome, conectores: normalizarConectores(json(row.conectores, [])), palavras: normalizarPalavras(json(row.palavras, [])),
    ativo: Number(row.ativo) !== 0, ordem: Number(row.ordem) || 0, url: row.url || null, versao: Number(row.versao) || 0,
    largura: row.largura == null ? null : Number(row.largura), altura: row.altura == null ? null : Number(row.altura),
    atualizadoEm: row.foto_em ? new Date(row.foto_em).toISOString() : null, por: row.por || null };
}
/** O que a rota dos agentes devolve: só vagas ativas com foto, pela ordem. */
function paraAgentes(vagas) {
  return vagas.filter((v) => v.ativo && v.url).sort((a, b) => (a.ordem - b.ordem) || (a.id - b.id))
    .map((v) => ({ id: v.id, slug: v.slug, nome: v.nome, conectores: v.conectores, palavras: v.palavras, url: v.url, versao: v.versao, largura: v.largura, altura: v.altura, ordem: v.ordem }));
}

// ---------- banco + disco + rotas ----------
function createImagensComplementares({ pool, sharp = null, uploadsDir, publicBase = 'https://api.xiaomipetrolina.com.br/images', logger = console, now = () => Date.now(), fsImpl = fs } = {}) {
  let ready = null;
  function ensure() {
    if (!ready) ready = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_imagens_complementares (
        id INT AUTO_INCREMENT PRIMARY KEY, slug VARCHAR(40) NOT NULL, nome VARCHAR(80) NOT NULL, conectores JSON NULL, palavras JSON NULL,
        ativo TINYINT(1) NOT NULL DEFAULT 1, ordem INT NOT NULL DEFAULT 50, url VARCHAR(500) NULL, arquivo VARCHAR(200) NULL, versao INT NOT NULL DEFAULT 0,
        largura INT NULL, altura INT NULL, foto_em DATETIME NULL, por VARCHAR(120) NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_mdv_img_compl_slug (slug)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await pool.query(`CREATE TABLE IF NOT EXISTS mdv_imagens_complementares_hist (
        id BIGINT AUTO_INCREMENT PRIMARY KEY, vaga_id INT NOT NULL, versao INT NOT NULL, url VARCHAR(500) NOT NULL, arquivo VARCHAR(200) NOT NULL,
        largura INT NULL, altura INT NULL, bytes INT NULL, por VARCHAR(120) NULL, created_at DATETIME NOT NULL,
        UNIQUE KEY uq_mdv_img_compl_hist (vaga_id, versao)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      const [[c]] = await pool.query('SELECT COUNT(*) AS n FROM mdv_imagens_complementares');
      if (!Number(c?.n)) for (const p of PADRAO) {
        await pool.query('INSERT IGNORE INTO mdv_imagens_complementares (slug, nome, conectores, palavras, ordem) VALUES (?, ?, ?, ?, ?)',
          [p.slug, p.nome, JSON.stringify(p.conectores), JSON.stringify([]), p.ordem]);
      }
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }
  const COLS = 'id, slug, nome, conectores, palavras, ativo, ordem, url, versao, largura, altura, foto_em, por';
  async function vagas() {
    await ensure();
    const [rows] = await pool.query(`SELECT ${COLS} FROM mdv_imagens_complementares ORDER BY ordem, id`);
    return (rows || []).map(vagaDe);
  }
  async function vaga(id) {
    await ensure();
    const [[row]] = await pool.query(`SELECT ${COLS}, arquivo FROM mdv_imagens_complementares WHERE id = ?`, [id]);
    if (!row) fail(404, 'Imagem não encontrada.');
    return row;
  }
  async function historico(id) {
    const [rows] = await pool.query('SELECT versao, url, largura, altura, bytes, por, created_at FROM mdv_imagens_complementares_hist WHERE vaga_id = ? ORDER BY versao DESC LIMIT 30', [id]);
    return (rows || []).map((h) => ({ versao: Number(h.versao), url: h.url, largura: h.largura == null ? null : Number(h.largura), altura: h.altura == null ? null : Number(h.altura),
      bytes: h.bytes == null ? null : Number(h.bytes), por: h.por || null, em: h.created_at ? new Date(h.created_at).toISOString() : null }));
  }
  async function painel() {
    const lista = await vagas();
    const hist = await Promise.all(lista.map((v) => historico(v.id)));
    return { vagas: lista.map((v, i) => ({ ...v, historico: hist[i] })), conectores: CONECTORES, minPx: MIN_PX, recomendadoPx: RECOMENDADO_PX };
  }
  const porDe = (auth) => txt(auth?.user?.name || auth?.user?.email || auth?.name || 'admin', 120);
  async function nomeLivre(nome, id = null) {
    const [rows] = await pool.query('SELECT id, nome FROM mdv_imagens_complementares');
    const dup = (rows || []).find((r) => Number(r.id) !== Number(id) && semAcento(r.nome).trim() === semAcento(nome).trim());
    if (dup) fail(409, `Já existe a imagem "${dup.nome}".`);
  }
  async function criar(body = {}, auth = {}) {
    await ensure();
    const nome = txt(body.nome, 80);
    if (!nome) fail(400, 'Informe o nome (ex.: Tipo C, V8).');
    const conectores = normalizarConectores(body.conectores); const palavras = normalizarPalavras(body.palavras);
    if (!conectores.length && !palavras.length) fail(400, 'Diga quando usar: escolha um conector ou escreva palavras do título.');
    await nomeLivre(nome);
    let slug = slugDe(nome);
    const [[ja]] = await pool.query('SELECT id FROM mdv_imagens_complementares WHERE slug = ?', [slug]);
    if (ja) slug = `${slug.slice(0, 30)}-${now().toString(36).slice(-6)}`;
    const [[mx]] = await pool.query('SELECT COALESCE(MAX(ordem), 0) AS m FROM mdv_imagens_complementares');
    const [r] = await pool.query('INSERT INTO mdv_imagens_complementares (slug, nome, conectores, palavras, ordem, por) VALUES (?, ?, ?, ?, ?, ?)',
      [slug, nome, JSON.stringify(conectores), JSON.stringify(palavras), (Number(mx?.m) || 0) + 1, porDe(auth)]);
    return { ok: true, id: Number(r.insertId) };
  }
  async function salvar(id, body = {}, auth = {}) {
    const atual = await vaga(id);
    const sets = []; const vals = [];
    if (body.nome !== undefined) { const nome = txt(body.nome, 80); if (!nome) fail(400, 'O nome não pode ficar vazio.'); await nomeLivre(nome, id); sets.push('nome = ?'); vals.push(nome); }
    const conectores = body.conectores !== undefined ? normalizarConectores(body.conectores) : normalizarConectores(json(atual.conectores, []));
    const palavras = body.palavras !== undefined ? normalizarPalavras(body.palavras) : normalizarPalavras(json(atual.palavras, []));
    if (body.conectores !== undefined || body.palavras !== undefined) {
      if (!conectores.length && !palavras.length) fail(400, 'Diga quando usar: escolha um conector ou escreva palavras do título.');
      sets.push('conectores = ?', 'palavras = ?'); vals.push(JSON.stringify(conectores), JSON.stringify(palavras));
    }
    if (body.ativo !== undefined) { sets.push('ativo = ?'); vals.push(body.ativo ? 1 : 0); }
    if (body.ordem !== undefined) { const o = Number.parseInt(body.ordem, 10); if (!Number.isFinite(o) || o < 0 || o > 999) fail(400, 'Ordem inválida.'); sets.push('ordem = ?'); vals.push(o); }
    if (!sets.length) return { ok: true, id: Number(id) };
    sets.push('por = ?'); vals.push(porDe(auth));
    await pool.query(`UPDATE mdv_imagens_complementares SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
    return { ok: true, id: Number(id) };
  }
  /** Foto nova: valida, grava uploads/complementares/<id>/<slug>-v<N>-<ts>.<ext>, versão + 1 e histórico. A antiga fica. */
  async function enviarFoto(id, buffer, auth = {}) {
    const atual = await vaga(id);
    if (!sharp) fail(500, 'Leitor de imagem indisponível no servidor.');
    const bytes = buffer?.length || 0;
    if (!(bytes > 0)) fail(400, 'Arquivo vazio.');
    let meta;
    try { meta = await sharp(buffer).metadata(); } catch { fail(400, 'Não consegui ler a imagem: envie JPG, PNG ou WEBP.'); }
    const v = validarImagem(meta, bytes);
    const versao = (Number(atual.versao) || 0) + 1;
    const dir = path.join(uploadsDir, 'complementares', String(Number(id)));
    fsImpl.mkdirSync(dir, { recursive: true });
    const arquivo = `${atual.slug}-v${versao}-${now().toString(36)}.${v.ext}`;
    const destino = path.join(dir, arquivo);
    fsImpl.writeFileSync(destino, buffer, { flag: 'wx' }); // wx: nunca sobrescreve uma versão
    const url = `${publicBase}/complementares/${Number(id)}/${arquivo}`;
    const por = porDe(auth); const em = new Date(now());
    await pool.query('INSERT INTO mdv_imagens_complementares_hist (vaga_id, versao, url, arquivo, largura, altura, bytes, por, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, versao, url, arquivo, v.largura, v.altura, bytes, por, em]);
    await pool.query('UPDATE mdv_imagens_complementares SET url = ?, arquivo = ?, versao = ?, largura = ?, altura = ?, foto_em = ?, por = ? WHERE id = ?',
      [url, arquivo, versao, v.largura, v.altura, em, por, id]);
    return { ok: true, id: Number(id), url, versao, largura: v.largura, altura: v.altura, aviso: v.aviso };
  }
  /** Volta para uma versão antiga (a URL antiga continua no disco). */
  async function voltarVersao(id, body = {}, auth = {}) {
    await vaga(id);
    const versao = Number.parseInt(body.versao, 10);
    const [[h]] = await pool.query('SELECT versao, url, arquivo, largura, altura FROM mdv_imagens_complementares_hist WHERE vaga_id = ? AND versao = ?', [id, versao]);
    if (!h) fail(404, 'Versão não encontrada.');
    await pool.query('UPDATE mdv_imagens_complementares SET url = ?, arquivo = ?, versao = ?, largura = ?, altura = ?, foto_em = ?, por = ? WHERE id = ?',
      [h.url, h.arquivo, Number(h.versao), h.largura, h.altura, new Date(now()), porDe(auth), id]);
    return { ok: true, id: Number(id), url: h.url, versao: Number(h.versao) };
  }
  async function agentes() { return { vagas: paraAgentes(await vagas()) }; }

  function register(fastify, { requireAdminBearerToken, getAuth = async () => ({}), authorizeMonitor = null }) {
    const pre = { preHandler: requireAdminBearerToken };
    const handle = (fn) => async (request, reply) => {
      try { reply.header('Cache-Control', 'no-store'); return await fn(request); } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        if (error?.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(400).send({ error: 'Imagem grande demais (máximo 15 MB).' });
        logger.error?.('[imagens-complementares]', error?.message || error);
        return reply.code(500).send({ error: 'Falha nas imagens complementares.' });
      }
    };
    const auth = (r) => getAuth(r).catch(() => ({}));
    const idDe = (r) => { const id = Number.parseInt(r.params?.id, 10); if (!(id > 0)) fail(400, 'Imagem inválida.'); return id; };
    fastify.get('/admin/imagens-complementares', pre, handle(() => painel()));
    fastify.post('/admin/imagens-complementares', pre, handle(async (r) => criar(r.body || {}, await auth(r))));
    fastify.put('/admin/imagens-complementares/:id', pre, handle(async (r) => salvar(idDe(r), r.body || {}, await auth(r))));
    fastify.post('/admin/imagens-complementares/:id/foto', pre, handle(async (r) => {
      const id = idDe(r);
      const data = await r.file({ limits: { fileSize: MAX_BYTES, files: 1 } });
      if (!data) fail(400, 'Nenhum arquivo enviado.');
      const buffer = await data.toBuffer();
      return enviarFoto(id, buffer, await auth(r));
    }));
    fastify.post('/admin/imagens-complementares/:id/versao', pre, handle(async (r) => voltarVersao(idDe(r), r.body || {}, await auth(r))));
    if (typeof authorizeMonitor === 'function') {
      fastify.get('/agent/monitor/imagens-complementares', async (request, reply) => {
        if (!authorizeMonitor(request.headers)) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
        return handle(() => agentes())(request, reply);
      });
    }
  }

  return { ensure, vagas, painel, criar, salvar, enviarFoto, voltarVersao, agentes, historico, register };
}

module.exports = { createImagensComplementares, normalizarConectores, normalizarPalavras, validarImagem, paraAgentes, vagaDe, slugDe, CONECTORES, PADRAO, MIN_PX, RECOMENDADO_PX };
