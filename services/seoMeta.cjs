'use strict';
// seo-meta-v1 (10/12/2026, dono: "Um que audita, um que corrige e o professor deve ver se a correção está certa, o engenheiro que vai ver se
// essa correção não vai quebrar o site ou sistema antes de aprovar a alteração, assim que tudo estiver certo alguém Corrige"):
// rotas da equipe de SEO do painel. Só mexe no título e na descrição do Google (products.meta_title / meta_description):
// o nome do produto, o Bling, o ML e a Shopee não mudam. Cada gravação guarda o antes em backups/seo-meta-*.json (dá para desfazer).
//   GET  /agent/monitor/seo/produtos?slugs=a,b (até 100)  → dados do produto para a Rafa reescrever
//   POST /agent/monitor/seo/meta { itens:[{ id, meta_title, meta_description, antes:{ meta_title, meta_description } }], quem }
//        grava só se o antes ainda é o que está no banco (ninguém mexeu no meio); até 50 por vez.
const fs = require('node:fs');
const path = require('node:path');
const MARK = 'seo-meta-v1'; // + seo-meta-v2: ficha do celular em /seo/produtos
const COLS = 'id, name, slug, sku, status, is_parent, exclude_from_seo, meta_title, meta_description, LEFT(description, 1500) AS description';
// seo-meta-v2 (10/12, dono: "Todos os celulares para ser cadastrado tem que haver isso"): o celular guarda RAM, armazenamento e cor na ficha
// (specs) e o resto no modelo; sem isso a Rafa e o Sérgio só viam o nome ("Poco C81 Pro"). Só campos certos, nunca o specs inteiro (tem IMEI).
const J = (k) => `JSON_UNQUOTE(JSON_EXTRACT(p.specs, '$.${k}'))`;
const COLS_FICHA = `p.brand AS marca, ${J('ram')} AS ram, ${J('storage')} AS armazenamento, ${J('color')} AS cor, ${J('version')} AS versao,
  ${J('_price_group_network')} AS rede_grupo, LEFT(${J('meta_description')}, 300) AS resumo_modelo,
  m.name AS modelo, m.display AS tela, m.battery_mah AS bateria_mah, m.chipset AS chipset, m.main_camera_mpx AS camera_mpx, m.nfc AS nfc, m.network AS rede`;
const FICHA = ['marca', 'modelo', 'ram', 'armazenamento', 'cor', 'versao', 'rede', 'rede_grupo', 'tela', 'bateria_mah', 'chipset', 'camera_mpx', 'nfc', 'resumo_modelo'];
const n = (v) => { const s = String(v ?? '').trim(); return s || null; };
const LIM = { titulo: [10, 70], descricao: [50, 165] };

function validar(it) {
  if (!it || typeof it !== 'object' || !n(it.id)) return 'sem id';
  for (const [k, [min, max], nome] of [['meta_title', LIM.titulo, 'título'], ['meta_description', LIM.descricao, 'descrição']]) {
    const v = n(it[k]);
    if (v == null) continue; // null = volta ao padrão (nome do produto / descrição)
    if (v.length < min || v.length > max) return `${nome} com ${v.length} letras (${min} a ${max})`;
    if (/[<>]/.test(v)) return `${nome} com < ou >`;
  }
  if (!it.antes || typeof it.antes !== 'object') return 'sem o antes';
  return null;
}

function createSeoMeta({ pool, backupsDir, now = () => Date.now() } = {}) {
  async function produtos(q = {}) {
    const slugs = [...new Set(String(q.slugs || '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 100);
    if (!slugs.length) throw Object.assign(new Error('slugs vazio'), { statusCode: 400 });
    // v1.2.1090: lista fixa (o split do COLS quebrava o LEFT(description, 1500) e a rota dava erro)
    const cols = 'p.id, p.name, p.slug, p.sku, p.status, p.is_parent, p.exclude_from_seo, p.meta_title, p.meta_description, LEFT(p.description, 1500) AS description';
    const [rows] = await pool.query(`SELECT ${cols}, ${COLS_FICHA} FROM products p LEFT JOIN models m ON m.id = p.model_id WHERE p.slug IN (?) OR p.id IN (?)`, [slugs, slugs]);
    return { produtos: rows.map((r) => {
      const ficha = {}; for (const k of FICHA) { const v = r[k]; if (v != null && String(v).trim() !== '' && String(v) !== 'null') ficha[k] = String(v).trim().slice(0, 300); delete r[k]; }
      return { ...r, ficha, description: String(r.description || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 900) };
    }) };
  }
  async function gravar(b = {}) {
    const itens = Array.isArray(b.itens) ? b.itens.slice(0, 50) : [];
    if (!itens.length) throw Object.assign(new Error('itens vazio'), { statusCode: 400 });
    const res = []; const backup = [];
    for (const it of itens) {
      const erro = validar(it);
      if (erro) { res.push({ id: it?.id ?? null, ok: false, motivo: erro }); continue; }
      const [[atual]] = await pool.query('SELECT id, meta_title, meta_description FROM products WHERE id = ? LIMIT 1', [it.id]);
      if (!atual) { res.push({ id: it.id, ok: false, motivo: 'produto não existe' }); continue; }
      if (n(atual.meta_title) !== n(it.antes.meta_title) || n(atual.meta_description) !== n(it.antes.meta_description)) { res.push({ id: it.id, ok: false, motivo: 'mudou no meio (não gravei)' }); continue; }
      backup.push({ id: atual.id, meta_title: atual.meta_title, meta_description: atual.meta_description });
      await pool.query('UPDATE products SET meta_title = ?, meta_description = ? WHERE id = ? LIMIT 1', [n(it.meta_title), n(it.meta_description), it.id]);
      res.push({ id: it.id, ok: true });
    }
    let arquivo = null;
    if (backup.length && backupsDir) {
      arquivo = path.join(backupsDir, `seo-meta-${new Date(now()).toISOString().replace(/[:.]/g, '-')}.json`);
      try { fs.mkdirSync(backupsDir, { recursive: true }); fs.writeFileSync(arquivo, JSON.stringify({ quem: String(b.quem || 'painel').slice(0, 40), em: now(), antes: backup })); } catch { arquivo = null; }
    }
    return { gravados: res.filter((x) => x.ok).length, itens: res, backup: arquivo ? path.basename(arquivo) : null };
  }
  function register(fastify, { authorize }) {
    const rota = (fn) => async (req, reply) => {
      if (!authorize(req.headers)) return reply.code(401).send({ error: 'unauthorized' });
      try { reply.header('Cache-Control', 'no-store'); return await fn(req); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: String(e.message || e).slice(0, 300) }); }
    };
    fastify.get('/agent/monitor/seo/produtos', rota((req) => produtos(req.query || {})));
    fastify.post('/agent/monitor/seo/meta', rota((req) => gravar(req.body || {})));
  }
  return { produtos, gravar, register, validar };
}
module.exports = { MARK, createSeoMeta, validar, LIM };
