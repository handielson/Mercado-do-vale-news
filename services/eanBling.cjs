'use strict';
// ean-bling-v1 (18/12/2026, dono: "tenho alguns produtos que o EAN estão errados no bling e quando vou imprimir a etiqueta sai com erros,
// então atualizo no bling e o mdv puxa"). Na tela de etiqueta: "Conferir EAN no Bling" mostra o EAN do Bling e o do MdV; o dono
// escolhe "Usar o do Bling" e o MdV troca. O EAN antigo fica na lista de EANs do produto, depois do novo (etiqueta já colada continua passando no PDV).
// Por quê: a regra é nunca trocar EAN sozinho; aqui quem troca é o dono, depois de corrigir no Bling.
const MARK = 'ean-bling-v1';

function gtinValido(v) {
  const s = String(v || '').trim();
  if (!/^(\d{8}|\d{12,14})$/.test(s)) return false;
  const d = s.split('').map(Number); const c = d.pop();
  const soma = d.reverse().reduce((a, x, i) => a + x * (i % 2 ? 1 : 3), 0);
  return (10 - (soma % 10)) % 10 === c;
}
const lista = (v) => { try { const a = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(a) ? a.map((x) => String(x || '').trim()).filter(Boolean) : []; } catch { return []; } };
/** Lista de EANs do MdV depois da troca (alternative_eans guarda TODOS, o 1º é o principal = ean): o novo primeiro,
 *  depois o antigo e os outros, sem repetir. Pura. */
function alternativosDepois(alternativos, antigo, novo) {
  const out = [];
  for (const x of [String(novo || '').trim(), String(antigo || '').trim(), ...lista(alternativos)]) if (x && !out.includes(x)) out.push(x);
  return out.slice(0, 20);
}

function createEanBling({ pool, bling, logger = console }) {
  const fail = (m, statusCode = 400) => Object.assign(new Error(m), { statusCode });
  async function conferir(body = {}, quem = 'admin') {
    const productId = String(body.productId || '').slice(0, 36);
    const [[p]] = await pool.query('SELECT id, sku, ean, alternative_eans, bling_id FROM products WHERE id = ? LIMIT 1', [productId]);
    if (!p) throw fail('Produto não encontrado.', 404);
    if (!p.bling_id) throw fail('Produto sem vínculo com o Bling.');
    const r = await bling.get(`produtos/${encodeURIComponent(p.bling_id)}`);
    if (r.status === 401) throw fail('Bling sem login: entre no Bling pelo admin.', 502);
    if (!r.ok) throw fail(`O Bling não respondeu (${r.status}).`, 502);
    const doBling = String(r.json?.data?.gtin || '').trim();
    const doMdv = String(p.ean || '').trim();
    const out = { sku: p.sku, mdv: doMdv || null, bling: doBling || null, blingValido: doBling ? gtinValido(doBling) : false, igual: doBling === doMdv };
    if (body.aplicar !== true) return out;
    if (!doBling) throw fail('O Bling está sem EAN nesse produto.');
    if (!out.blingValido) throw fail(`O EAN do Bling (${doBling}) não é válido: confira no Bling.`);
    if (out.igual) return { ...out, aplicado: false };
    const alt = alternativosDepois(p.alternative_eans, doMdv, doBling);
    await pool.query('UPDATE products SET ean = ?, alternative_eans = ?, updated_at = NOW() WHERE id = ?', [doBling, JSON.stringify(alt), p.id]);
    logger.info?.(`[${MARK}] ${p.sku}: EAN ${doMdv || '(vazio)'} → ${doBling} (Bling), por ${quem}`);
    return { ...out, mdv: doBling, antigo: doMdv || null, alternativos: alt, aplicado: true };
  }
  function register(fastify, { guard, quem = async () => 'admin' }) {
    fastify.post('/admin/produtos/ean-bling', guard, async (req, reply) => {
      try { return await conferir(req.body || {}, await quem(req)); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: e.statusCode ? e.message : 'Falha ao conferir o EAN no Bling.' }); }
    });
  }
  return { conferir, register };
}

module.exports = { MARK, createEanBling, gtinValido, alternativosDepois };
