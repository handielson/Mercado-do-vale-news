'use strict';
// brand-order-v1 (13/12/2026, dono: "devemos ter uma única fonte" para a ordem das marcas nas listas para clientes).
// Uma lista só (tabela mdv_brand_order, linha 1): a lista do WhatsApp (n8n) e a lista de preços em imagem/PDF leem daqui.
// Editada em Admin > Configurações > Marcas. Marca que não está na lista vai depois, na ordem de sempre.
const PADRAO = Object.freeze(['Samsung', 'Xiaomi', 'POCO', 'Apple', 'Motorola', 'Realme', 'Infinix']);
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// chave comum entre as listas: "Xiaomi / Redmi" = xiaomi, "Apple / iPhone" = apple, "POCO" = poco
function chaveMarca(nome) {
  const n = norm(nome);
  if (/\bpoco\b/.test(n)) return 'poco';
  if (/\b(xiaomi|redmi)\b/.test(n)) return 'xiaomi';
  if (/\b(apple|iphone)\b/.test(n)) return 'apple';
  if (/\b(samsung|galaxy)\b/.test(n)) return 'samsung';
  if (/\b(motorola|moto)\b/.test(n)) return 'motorola';
  return n.replace(/[^a-z0-9]+/g, ' ').trim();
}
/** Posição da marca na lista (0 = primeira); fora da lista = Infinity. Pura. */
function posicaoMarca(lista, nome) {
  const k = chaveMarca(nome); const i = (lista || []).findIndex((m) => chaveMarca(m) === k);
  return i < 0 ? Infinity : i;
}
function validar(lista) {
  if (!Array.isArray(lista)) throw Object.assign(new Error('Envie a lista de marcas.'), { statusCode: 400 });
  const out = []; const vistos = new Set();
  for (const m of lista) {
    const t = String(m || '').trim().slice(0, 40); if (!t) continue;
    const k = chaveMarca(t); if (vistos.has(k)) continue; vistos.add(k); out.push(t);
  }
  if (!out.length) throw Object.assign(new Error('A lista não pode ficar vazia.'), { statusCode: 400 });
  return out.slice(0, 60);
}
function createBrandOrder({ pool }) {
  let pronto = null; let cache = null;
  const garantir = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS mdv_brand_order (id TINYINT PRIMARY KEY, marcas JSON NOT NULL,
    updated_at DATETIME NULL, updated_by VARCHAR(120) NULL)`).catch((e) => { pronto = null; throw e; }));
  async function ler() {
    if (cache && Date.now() - cache.em < 30000) return cache.marcas;
    await garantir();
    const [rows] = await pool.query('SELECT marcas, updated_at, updated_by FROM mdv_brand_order WHERE id = 1');
    let marcas = PADRAO.slice();
    try { const v = typeof rows?.[0]?.marcas === 'string' ? JSON.parse(rows[0].marcas) : rows?.[0]?.marcas; if (Array.isArray(v) && v.length) marcas = v; } catch {}
    cache = { em: Date.now(), marcas, atualizado: rows?.[0]?.updated_at || null, por: rows?.[0]?.updated_by || null };
    return marcas;
  }
  async function salvar(lista, por) {
    const marcas = validar(lista); await garantir();
    await pool.query(`INSERT INTO mdv_brand_order (id, marcas, updated_at, updated_by) VALUES (1, ?, NOW(), ?)
      ON DUPLICATE KEY UPDATE marcas = VALUES(marcas), updated_at = VALUES(updated_at), updated_by = VALUES(updated_by)`, [JSON.stringify(marcas), String(por || '').slice(0, 120) || null]);
    cache = null; return marcas;
  }
  function register(fastify, { guard } = {}) {
    const enviar = async (reply, fn) => { reply.header('Cache-Control', 'no-store'); try { return await fn(); } catch (e) { return reply.code(e.statusCode || 500).send({ error: e.statusCode ? e.message : 'Não foi possível ler a ordem das marcas.' }); } };
    fastify.get('/public/brand-order', (req, reply) => enviar(reply, async () => ({ marcas: await ler(), padrao: PADRAO })));
    fastify.put('/admin/brand-order', guard || {}, (req, reply) => enviar(reply, async () => ({ marcas: await salvar(req.body?.marcas, req.user?.email || req.user?.name || 'admin') })));
  }
  return { ler, salvar, register };
}
module.exports = { PADRAO, chaveMarca, posicaoMarca, validar, createBrandOrder };
