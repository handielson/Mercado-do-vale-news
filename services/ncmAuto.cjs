'use strict';

// ncm-auto-v1 (09/12/2026, dono: "ajuste pela api todos que forem aparecendo"): acerta no Bling e no MdV o NCM de película e capa que
// está fora do tipo (ex.: capa com 8517.12.32, que é o NCM de celular). A nota dos combos sai desmembrada (cada peça com o NCM dela).
// Regra (só o que dá para afirmar pelo nome; o resto fica para o dono):
//   • película de vidro (3D, privativa, 9H, temperada, vidro) → 7003.20.00;
//   • capa/capinha de silicone, TPU, acrílico, transparente, anti impacto, magnética… → 3926.90.90 (plástico);
//   • NÃO mexe: hidrogel, cerâmica, fosca/hydrogel (filme plástico), capa com teclado (informática), couro, carteira, tecido, case de fone.
// Só troca quando o NCM atual está vazio ou fora do tipo. Família: o pai e cada variação (cada um pelo próprio nome).
// No Bling: GET do produto inteiro → PUT com o mesmo corpo e só tributacao.ncm trocado (o mesmo caminho da rota product-update-fiscal).
// Cada troca fica em mdv_ncm_ajustes (antes/depois) para desfazer. Trava: no máximo `limite` produtos por chamada (padrão 30).
// Rotas da chave do monitor:
//   POST /agent/monitor/ncm/ajustar {modo: 'simular'|'aplicar', limite?}
//   GET  /agent/monitor/ncm/ajustes?limite=50   (histórico)
const { paraPut, temFoto } = require('./blingMidia.cjs'); // bling-midia-v1: o PUT não apaga mais as fotos
const NCM_PELICULA = '7003.20.00';
const NCM_CAPA = '3926.90.90';
const OK = { pel: ['7003', '7007', '3919', '3920', '3921'], capa: ['3926', '4202', '3920', '3919', '3921', '4016'] };
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const txt = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const digitos = (v) => String(v || '').replace(/\D/g, '');
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

/** Tipo da peça pelo nome: 'pel' | 'capa' | null. Pura. */
function tipoDaPeca(nome) {
  const t = semAcento(nome);
  if (/maquina|laminadora|plotter|cortadora/.test(t)) return null; // máquina de película não é película
  if (/pelicula/.test(t)) return 'pel';
  if (/\b(capa|capinha)\b/.test(t)) return 'capa';
  return null;
}
/** NCM coerente com o tipo? Pura. */
function ncmCoerente(tipo, ncm) { const d = digitos(ncm); return d.length === 8 && (OK[tipo] || []).some((x) => d.startsWith(x)); }
/** NCM sugerido pelo nome, ou null quando não dá para afirmar (fica para o dono). Pura. */
function ncmSugerido(nome) {
  const t = semAcento(nome);
  const tipo = tipoDaPeca(nome);
  if (tipo === 'pel') {
    if (/hidrogel|hydrogel|ceramica|fosca|nano|tpu|privacidade de papel/.test(t)) return null;
    return /\b(3d|5d|9d|9h|vidro|temperad|privativa|blindad)\b/.test(t) ? NCM_PELICULA : null;
  }
  if (tipo === 'capa') {
    if (/teclado|couro|carteira|tecido|fone|earbud|airpod|relogio|watch|notebook|bolsa/.test(t)) return null;
    return /silicone|tpu|acrilico|transparente|anti ?impacto|magnetica|magsafe|reforcad|emborrachad|capinha|silicon|flexivel|rigida|policarbonato|\bpc\b/.test(t) ? NCM_CAPA : null;
  }
  return null;
}

function createNcmAuto({ pool, bling = null, logger = console, now = () => Date.now(), pausaMs = 900 } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error('ncm-auto-v1: falta pool');
  const q = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  let pronto = null;
  const ensure = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS mdv_ncm_ajustes (
      id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id CHAR(36) NOT NULL, sku VARCHAR(100) NULL, bling_id VARCHAR(40) NULL,
      ncm_antes VARCHAR(20) NULL, ncm_depois VARCHAR(20) NOT NULL, estado VARCHAR(20) NOT NULL, erro VARCHAR(300) NULL, por VARCHAR(80) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, KEY idx_ncm_aj_prod (product_id)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));

  /** Peças ativas com NCM fora do tipo (e o pai delas, se houver). */
  async function candidatos() {
    const rows = await q(`SELECT p.id, p.sku, p.name, p.ncm, p.bling_id, p.parent_id, p.is_parent FROM products p
      WHERE p.status = 'active' AND COALESCE(p.is_combo,0) = 0 AND (p.name LIKE '%pel%cula%' OR p.name LIKE '%capa%' OR p.name LIKE '%capinha%')`);
    const porId = new Map(rows.map((r) => [String(r.id), r]));
    // ncm-auto-v2: o que o dono já decidiu (trocar ou manter) não volta
    const decididos = new Set((await q("SELECT DISTINCT product_id FROM mdv_ncm_ajustes WHERE estado IN ('dono', 'dono-manter')").catch(() => [])).map((x) => String(x.product_id)));
    const alvo = new Map();
    for (const r of rows) {
      const tipo = tipoDaPeca(r.name);
      if (!tipo || ncmCoerente(tipo, r.ncm) || decididos.has(String(r.id))) continue;
      alvo.set(String(r.id), r);
      const pai = r.parent_id ? porId.get(String(r.parent_id)) : null; // o pai da família também, se estiver fora do tipo
      if (pai && !ncmCoerente(tipoDaPeca(pai.name) || tipo, pai.ncm)) alvo.set(String(pai.id), pai);
    }
    // pais primeiro (a família fica igual), depois as variações e os simples
    return [...alvo.values()].sort((a, b) => Number(b.is_parent || 0) - Number(a.is_parent || 0) || String(a.sku).localeCompare(String(b.sku)));
  }

  async function trocarNoBling(blingId, ncmNovo) {
    const id = encodeURIComponent(String(blingId));
    const g = await bling.get(`produtos/${id}`);
    if (!g || g.status !== 200 || !g.json?.data?.id) throw new Error(`não li o produto no Bling (${g?.status})`);
    const produto = g.json.data;
    // bling-midia-v1: payload com as fotos preservadas (no pai e nas variações) e sem estoque
    const payload = paraPut(produto, { tributacao: { ...(produto.tributacao || {}), ncm: ncmNovo } });
    const r = await bling.put(`produtos/${id}`, payload);
    if (!r || r.status < 200 || r.status >= 300) {
      const e = r?.json?.error || {};
      throw new Error(txt([e.description || e.message || `Bling respondeu ${r?.status}`, ...(Array.isArray(e.fields) ? e.fields.map((f) => f?.msg) : [])].filter(Boolean).join(' · '), 280));
    }
    return txt(produto.tributacao?.ncm, 20) || null;
  }

  async function ajustar(body = {}) {
    const modo = body.modo === 'aplicar' ? 'aplicar' : 'simular';
    const limite = Math.min(100, Math.max(1, Number.parseInt(body.limite, 10) || 30));
    if (modo === 'aplicar' && (!bling || typeof bling.get !== 'function' || typeof bling.put !== 'function')) throw fail('Bling indisponível nesta API.', 503);
    await ensure();
    const lista = await candidatos();
    const corrigir = []; const paraDono = [];
    for (const r of lista) {
      const novo = ncmSugerido(r.name);
      const item = { productId: String(r.id), sku: txt(r.sku, 60), nome: txt(r.name, 120), ncm: txt(r.ncm, 20) || '(vazio)', pai: !!Number(r.is_parent), blingId: r.bling_id ? String(r.bling_id) : null };
      if (novo && /^\d+$/.test(String(r.bling_id || ''))) corrigir.push({ ...item, novo }); else paraDono.push({ ...item, motivo: novo ? 'sem ligação com o Bling' : 'o nome não diz o material (decida você)' });
    }
    if (modo === 'simular') return { ok: true, modo, corrigiria: corrigir.slice(0, limite), totalCorrigir: corrigir.length, paraDono: paraDono.slice(0, 50), totalParaDono: paraDono.length };
    const feitos = []; const erros = [];
    for (const [k, it] of corrigir.slice(0, limite).entries()) {
      if (k && pausaMs > 0) await new Promise((r) => setTimeout(r, pausaMs)); // o Bling limita as chamadas por segundo (2 por produto)
      try {
        const antesBling = await trocarNoBling(it.blingId, it.novo);
        await pool.query('UPDATE products SET ncm = ? WHERE id = ?', [it.novo, it.productId]);
        await pool.query("INSERT INTO mdv_ncm_ajustes (product_id, sku, bling_id, ncm_antes, ncm_depois, estado, por) VALUES (?,?,?,?,?,'feito','ncm-auto-v1')",
          [it.productId, it.sku, it.blingId, antesBling || (it.ncm === '(vazio)' ? null : it.ncm), it.novo]);
        feitos.push({ sku: it.sku, nome: it.nome, de: it.ncm, para: it.novo });
      } catch (e) {
        const msg = txt(e?.message || e, 280);
        await pool.query("INSERT INTO mdv_ncm_ajustes (product_id, sku, bling_id, ncm_antes, ncm_depois, estado, erro, por) VALUES (?,?,?,?,?,'erro',?,'ncm-auto-v1')",
          [it.productId, it.sku, it.blingId, it.ncm === '(vazio)' ? null : it.ncm, it.novo, msg]).catch(() => {});
        erros.push({ sku: it.sku, erro: msg });
      }
    }
    if (feitos.length) logger.info?.(`[ncm-auto-v1] ${feitos.length} NCM corrigidos no Bling e no MdV`);
    return { ok: true, modo, feitos, erros, restam: Math.max(0, corrigir.length - limite), paraDono: paraDono.slice(0, 50), totalParaDono: paraDono.length };
  }

  /**
   * ncm-auto-v2 (dono, 09/12: "CPATC capa de silicone… NBLKM-2025 pode colocar essa mesmo… S-918B pode deixar a que está"):
   * decisão do dono por SKU. {itens: [{sku, ncm}]} troca no Bling e no MdV (e nas variações do pai); ncm null/'manter' só registra.
   * Decidido não volta para a lista do dono nem para o ajuste automático.
   */
  async function definir(body = {}) {
    if (!bling || typeof bling.get !== 'function' || typeof bling.put !== 'function') throw fail('Bling indisponível nesta API.', 503);
    await ensure();
    const itens = (Array.isArray(body.itens) ? body.itens : []).slice(0, 50);
    if (!itens.length) throw fail('Mande itens: [{sku, ncm}] (ncm "manter" para deixar como está).');
    const out = [];
    for (const it of itens) {
      const sku = txt(it?.sku, 100); const manter = it?.ncm == null || String(it.ncm).toLowerCase() === 'manter';
      const ncm = manter ? null : txt(it.ncm, 20);
      if (!manter && digitos(ncm).length !== 8) { out.push({ sku, erro: 'NCM precisa de 8 dígitos' }); continue; }
      const [p] = await q('SELECT id, sku, name, ncm, bling_id FROM products WHERE UPPER(TRIM(sku)) = UPPER(?) LIMIT 1', [sku]);
      if (!p) { out.push({ sku, erro: 'SKU não encontrado no MdV' }); continue; }
      const familia = [p, ...(await q("SELECT id, sku, name, ncm, bling_id FROM products WHERE parent_id = ? AND status = 'active'", [p.id]))];
      for (const x of familia) {
        if (manter) {
          await pool.query("INSERT INTO mdv_ncm_ajustes (product_id, sku, bling_id, ncm_antes, ncm_depois, estado, por) VALUES (?,?,?,?,?,'dono-manter','dono')", [x.id, x.sku, x.bling_id, x.ncm || null, x.ncm || '']);
          out.push({ sku: x.sku, manteve: x.ncm || '(vazio)' });
          continue;
        }
        try {
          if (out.length) await new Promise((r) => setTimeout(r, pausaMs));
          const antes = /^\d+$/.test(String(x.bling_id || '')) ? await trocarNoBling(x.bling_id, ncm) : null;
          await pool.query('UPDATE products SET ncm = ? WHERE id = ?', [ncm, x.id]);
          await pool.query("INSERT INTO mdv_ncm_ajustes (product_id, sku, bling_id, ncm_antes, ncm_depois, estado, por) VALUES (?,?,?,?,?,'dono','dono')", [x.id, x.sku, x.bling_id, antes || x.ncm || null, ncm]);
          out.push({ sku: x.sku, de: x.ncm || '(vazio)', para: ncm, bling: !!antes || antes === null && /^\d+$/.test(String(x.bling_id || '')) });
        } catch (e) { out.push({ sku: x.sku, erro: txt(e?.message || e, 200) }); }
      }
    }
    return { ok: true, itens: out };
  }

  /**
   * ncm-auto-v3 (13/12/2026, dono: "quero e corrija"): repõe no Bling 1 foto (a principal do MdV) dos produtos que ficaram SEM foto
   * depois da troca de NCM (o PUT antigo apagava as internas). Só mexe em quem está sem nenhuma foto no Bling. Pais antes das variações.
   * POST /agent/monitor/ncm/repor-fotos {skus: [...], modo: 'simular'|'aplicar'}
   */
  async function reporFotos(body = {}) {
    const modo = body.modo === 'aplicar' ? 'aplicar' : 'simular';
    if (!bling || typeof bling.get !== 'function' || typeof bling.put !== 'function') throw fail('Bling indisponível nesta API.', 503);
    const skus = (Array.isArray(body.skus) ? body.skus : []).map((x) => txt(x, 100)).filter(Boolean).slice(0, 80);
    if (!skus.length) throw fail('Mande skus.');
    const rows = await q(`SELECT sku, bling_id, is_parent, images FROM products WHERE UPPER(TRIM(sku)) IN (${skus.map(() => 'UPPER(?)').join(',')})`, skus);
    rows.sort((a, b) => Number(b.is_parent || 0) - Number(a.is_parent || 0));
    const out = [];
    for (const [k, r] of rows.entries()) {
      if (k && pausaMs > 0) await new Promise((res) => setTimeout(res, pausaMs));
      let imgs = []; try { imgs = Array.isArray(r.images) ? r.images : JSON.parse(r.images || '[]'); } catch {}
      const foto = imgs.map((x) => (typeof x === 'string' ? x : x?.url)).find((u) => /^https:\/\//i.test(String(u || '')));
      if (!/^\d+$/.test(String(r.bling_id || ''))) { out.push({ sku: r.sku, pulado: 'sem ligação com o Bling' }); continue; }
      if (!foto) { out.push({ sku: r.sku, pulado: 'sem foto no MdV' }); continue; }
      try {
        const g = await bling.get(`produtos/${encodeURIComponent(String(r.bling_id))}`);
        const d = g?.json?.data; if (!d?.id) { out.push({ sku: r.sku, erro: `não li no Bling (${g?.status})` }); continue; }
        if (temFoto(d)) { out.push({ sku: r.sku, pulado: 'já tem foto no Bling' }); continue; }
        if (modo === 'simular') { out.push({ sku: r.sku, repor: foto }); continue; }
        const p = await bling.put(`produtos/${d.id}`, paraPut(d, { midia: { imagens: { imagensURL: [{ link: foto }] } } }));
        if (!p || p.status < 200 || p.status >= 300) { const e = p?.json?.error || {}; out.push({ sku: r.sku, erro: txt(e.description || e.message || `Bling ${p?.status}`, 200) }); continue; }
        out.push({ sku: r.sku, reposta: foto });
      } catch (e) { out.push({ sku: r.sku, erro: txt(e?.message || e, 200) }); }
    }
    return { ok: true, modo, itens: out };
  }

  async function historico(query = {}) {
    await ensure();
    const n = Math.min(500, Math.max(1, Number.parseInt(query.limite, 10) || 50));
    return { ajustes: await q('SELECT sku, bling_id, ncm_antes, ncm_depois, estado, erro, UNIX_TIMESTAMP(created_at) AS em FROM mdv_ncm_ajustes ORDER BY id DESC LIMIT ?', [n]) };
  }

  function register(fastify, { authorize }) {
    const rota = (fn, de) => async (req, reply) => {
      if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
      reply.header('Cache-Control', 'no-store');
      try { return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); } catch (error) {
        if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
        logger.error?.('[ncm-auto-v1] falhou:', txt(error?.message || error, 200));
        return reply.code(500).send({ error: 'Falha no ajuste de NCM.' });
      }
    };
    fastify.post('/agent/monitor/ncm/ajustar', rota(ajustar, 'body'));
    fastify.get('/agent/monitor/ncm/ajustes', rota(historico, 'query'));
    fastify.post('/agent/monitor/ncm/definir', rota(definir, 'body')); // ncm-auto-v2
    fastify.post('/agent/monitor/ncm/repor-fotos', rota(reporFotos, 'body')); // ncm-auto-v3
  }
  return { ajustar, definir, reporFotos, historico, candidatos, register, ensure };
}

module.exports = { createNcmAuto, tipoDaPeca, ncmCoerente, ncmSugerido, NCM_PELICULA, NCM_CAPA };
