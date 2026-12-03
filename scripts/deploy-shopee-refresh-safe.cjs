'use strict';
// shopee-refresh-safe-v1 (03/12/2026): /api/shopee-actions?action=refresh_token não devolve mais o access_token.
// - antes: { success: true, access_token: <token> } — o token novo saía no corpo da resposta (admin e scripts só olham o r.ok);
// - agora: { success: true } + datas de vencimento lidas de shopee_token_status (guardião shopee-token-keeper-v1);
// - nunca devolve access_token, refresh_token nem partner_key.
// Uso: node deploy-vps-server-only.cjs --shopee-refresh-safe-only   (ou --shopee-refresh-safe-check para só conferir)
// Patch por âncora no server.js/vps_server.js/vps_server.cjs DA VPS (o de produção difere do git). Sem módulo novo.
const openAiFinance = require('./deploy-openai-finance.cjs');

const MARK = 'shopee-refresh-safe-v1';

const OLD = `        const refreshedCreds = await refreshShopeeCatalogTokenVps(creds);
        return reply.code(200).send({ success: true, access_token: refreshedCreds.accessToken });`;

const NEW = `        // ${MARK}: renova, mas responde só sucesso + vencimentos (shopee_token_status); o token nunca sai na resposta.
        await refreshShopeeCatalogTokenVps(creds);
        const shopKeyVps = String(creds?.connectionId || '').trim() || 'primary';
        const tokenStatusVps = typeof shopeeTokenKeeperVps !== 'undefined' ? await shopeeTokenKeeperVps.publicStatus().catch(() => null) : null;
        const shopStatusVps = (tokenStatusVps?.shops || []).find((s) => s.key === shopKeyVps) || {};
        return reply.code(200).send({
          success: true,
          access_token_expires_at: shopStatusVps.access_token_expires_at || null,
          refresh_token_expires_at: shopStatusVps.refresh_token_expires_at || null,
          shop_expire_time: shopStatusVps.shop_expire_time || null,
          partner_key_expires_at: tokenStatusVps?.partner_key?.shopee_partner_key_expires_at || null,
        });`;

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  const n = next.split(OLD).length - 1;
  if (n !== 1) throw Error(`${MARK}: âncora da ação refresh_token (${n})`);
  const out = next.replace(OLD, () => NEW);
  if (/send\(\{[^}]*\baccess_token:\s*refreshedCreds/.test(out)) throw Error(`${MARK}: sobrou token na resposta`);
  return out;
}

function deploy(ctx) {
  return openAiFinance.deploy({ ...ctx, patchSource: patch, moduleFiles: [], backupSlug: 'shopee-refresh-safe' });
}

module.exports = { patch, deploy, MARK, OLD, NEW };
