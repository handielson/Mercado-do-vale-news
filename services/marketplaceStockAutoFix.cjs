'use strict';
// marketplace-stock-autofix-v1 (04/12/2026): correção automática do estoque dos anúncios, depois de cada rodada do Miguel.
// Por quê: o envio de estoque aos marketplaces só acontece quando o estoque muda (webhook do Bling, venda, entrada,
// transferência). Se um envio falha ou é pulado, o anúncio fica errado para sempre (ex.: KA-1097 na Shopee da Gláucia,
// 8 publicados com 0 no Bling, vendendo sem produto). O Miguel já confere tudo a cada rodada; agora o que tem número
// certo é acertado sozinho, em TODAS as lojas conectadas (a lista vem do banco, loja nova entra sem mudar código).
//
// Regras (as mesmas do sistema, nada inventado):
// - Anúncio ligado acima/abaixo, MdV igual ao Bling (acessório) ou conta do sistema (celular = aparelhos em `units`, kit =
//   menor componente): reenvia pelo caminho normal (syncMarketplaceStockAfterLocalMutationVps), que manda o estoque a
//   todas as lojas/canais ligados ao produto de uma vez.
// - Anúncio SEM ligação cujo SKU existe no Bling, publicado acima do saldo do Bling: baixa o anúncio até o saldo
//   (só Shopee, só para BAIXO, pelo escritor injetado no server.js = a mesma chamada da rota /api/shopee-catalog).
// - O resto (MdV diferente do Bling, ligação sem variação, sem SKU, produto inativo, Mercado Livre/TikTok sem ligação)
//   continua só proposta para o dono aprovar.
// Travas: liga/desliga em marketplace_stock_check_config.auto_fix ('0' desliga), teto por rodada (auto_fix_max, padrão 150),
// lotes de 50 produtos no reenvio e pausa entre chamadas (limite das APIs).
const core = require('./marketplaceStockCheckCore.cjs');

function createMarketplaceStockAutoFix({ resync, setShopeeStock = null, getConfig = async () => ({}), saveStatus = async () => {},
  notify = async () => false, logger = console, sleep = (t) => new Promise((r) => setTimeout(r, t)), now = () => Date.now(),
  pauses = {}, batch = 50 } = {}) {
  if (typeof resync !== 'function') throw new Error('marketplace-stock-autofix: resync obrigatório');
  const pause = { resync: 3000, shopee: 700, ...pauses };
  let running = false;

  async function run(findings = []) {
    if (running) return { skipped: 'rodando' };
    running = true;
    try {
      const cfg = (await getConfig()) || {};
      if (cfg.auto_fix === '0') return { skipped: 'desligado' };
      const max = Math.max(1, Math.min(500, Number(cfg.auto_fix_max || 150) || 150));
      const plan = core.autoFixPlan(findings, { max });
      const out = { at: new Date(now()).toISOString(), reenviados: [], baixados: [], erros: [], propostas: plan.propor.length };

      for (let i = 0; i < plan.resync.length; i += batch) {
        const ids = plan.resync.slice(i, i + batch);
        try {
          const r = await resync(ids, 'miguel_auto');
          out.reenviados.push(...ids);
          if (r && r.ok === false) out.erros.push({ tipo: 'reenvio', product_ids: ids, erro: resumoErro(r) });
        } catch (e) { out.erros.push({ tipo: 'reenvio', product_ids: ids, erro: String(e.message || e).slice(0, 200) }); }
        if (i + batch < plan.resync.length) await sleep(pause.resync);
      }

      for (const b of plan.baixar) {
        if (typeof setShopeeStock !== 'function') { out.erros.push({ tipo: 'baixar', ...b, erro: 'sem escritor da Shopee' }); continue; }
        try {
          await setShopeeStock({ connection_id: b.connection_id, item_id: b.item_id, model_id: b.model_id, stock: b.para });
          out.baixados.push(b);
        } catch (e) { out.erros.push({ tipo: 'baixar', ...b, erro: String(e.message || e).slice(0, 200) }); }
        await sleep(pause.shopee);
      }

      await saveStatus(out).catch(() => {});
      if (out.reenviados.length || out.baixados.length || out.erros.length) {
        await notify(core.autoFixMessage({ ...out, detalhes: core.detalhesReenvio(findings, out.reenviados) })).catch((e) => logger.warn?.(`[miguel-auto] aviso: ${e.message}`));
        logger.log?.('[miguel-auto]', JSON.stringify({ reenviados: out.reenviados.length, baixados: out.baixados.length, erros: out.erros.length }));
      }
      return { reenviados: out.reenviados.length, baixados: out.baixados.length, erros: out.erros.length, propostas: out.propostas };
    } finally { running = false; }
  }

  function resumoErro(r) {
    const partes = [];
    for (const lado of ['shopee', 'tiktok', 'mercadoLivre']) {
      const e = r?.[lado]?.errors;
      if (Array.isArray(e) && e.length) partes.push(`${lado}: ${e.slice(0, 2).map((x) => x.message || x.error || '').join('; ')}`);
    }
    return (partes.join(' | ') || r?.error || 'falha no envio').slice(0, 300);
  }

  return { run, isRunning: () => running };
}

module.exports = { createMarketplaceStockAutoFix };
