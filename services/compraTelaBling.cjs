'use strict';
// compra-tela-bling-v1 (31/12/2026). Dono, com a tela do Bling aberta (CSPX8P5GTRAN, compra 2,77): "ela possui o preço de compra sim".
// Por quê: o preço digitado no saldo inicial fica só no LANÇAMENTO de estoque. A API do Bling não entrega lançamento e o fornecedor do produto vem com 0,
// então cor nova com preço parava com "falta o preço de compra". O navegador do servidor (bling-web) já abre essa tela: aqui a API pergunta a ele, pelo painel.
// Só o PREÇO DE COMPRA da entrada mais nova que tiver (nunca o de custo, que o dono já lança com os 10%).
const MARK = 'compra-tela-bling-v1';
const VALE_MS = 6 * 3600e3; const VAZIO_MS = 20 * 60e3;
function createCompraTelaBling({ painel, fetchFn = globalThis.fetch, now = () => Date.now(), esperaMs = 40000, logger = console } = {}) {
  const guardado = new Map(); const pedidos = new Map(); let fila = Promise.resolve();
  async function perguntar(id) {
    const r = await fetchFn(`${painel()}/api/agente/compra-bling`, { method: 'POST', headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), 'Content-Type': 'application/json' }, body: JSON.stringify({ blingId: id }), signal: AbortSignal.timeout(50000) });
    const j = await r.json().catch(() => ({})); if (!r.ok || j.ok !== true) throw new Error(String(j.erro || `painel respondeu ${r.status}`).slice(0, 160));
    const c = Math.round(Number(j.compraCents) || 0); return c > 0 ? c : null;
  }
  /** { lido: true, cents|null } ou { lido: false } (não deu para ler agora: não é "sem preço"). Uma leitura por vez: o navegador é um só. */
  async function ler(blingId) {
    const id = String(blingId || '').replace(/\D/g, ''); if (!id) return { lido: false };
    const g = guardado.get(id); if (g && now() - g.em < (g.cents ? VALE_MS : VAZIO_MS)) return { lido: true, cents: g.cents };
    if (!pedidos.has(id)) {
      const p = fila.then(() => perguntar(id)).then((cents) => { guardado.set(id, { cents, em: now() }); return { lido: true, cents }; }, (e) => { logger.warn?.(`[${MARK}] ${id}: ${e?.message || e}`); return { lido: false }; }).finally(() => pedidos.delete(id));
      pedidos.set(id, p); fila = p;
    }
    let t; const limite = new Promise((o) => { t = setTimeout(() => o({ lido: false }), esperaMs); }); // a tela não fica presa: a leitura segue por trás e fica guardada
    try { return await Promise.race([pedidos.get(id), limite]); } finally { clearTimeout(t); }
  }
  /** Lançamentos de estoque do produto, como estão na tela: [{ em (ms), entrada, compra|null, custo|null, obs, origem, saldo?, saldoAntes? }]. Lança se não deu para ler. */
  function lancamentos(blingId) {
    const id = String(blingId || '').replace(/\D/g, ''); const p = fila.then(async () => {
      const r = await fetchFn(`${painel()}/api/agente/compra-bling`, { method: 'POST', headers: { 'x-agent-key': String(process.env.MDV_MONITOR_KEY || ''), 'Content-Type': 'application/json' }, body: JSON.stringify({ blingId: id, lancamentos: true }), signal: AbortSignal.timeout(55000) });
      const j = await r.json().catch(() => ({})); if (!r.ok || j.ok !== true || !Array.isArray(j.lancamentos)) throw new Error(String(j.erro || `painel respondeu ${r.status}`).slice(0, 160));
      return j.lancamentos;
    });
    fila = p.catch(() => {}); return p;
  }
  return { ler, lancamentos };
}
module.exports = { MARK, createCompraTelaBling };
