import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync('android/admin-estoque/app/src/main/java/br/com/mercadodovale/adminestoque/MainActivity.kt', 'utf8');
const domain = fs.readFileSync('android/admin-estoque/app/src/main/java/br/com/mercadodovale/adminestoque/domain/ShopeeSupport.kt', 'utf8');
// shopee-token-keeper-v1 (03/12/2026): chat da Shopee saiu (API fechada desde 18/11/2024); rotas 410 em tmp-tests/shopee-token-keeper.test.cjs.
const servers = [fs.readFileSync('vps_server.cjs', 'utf8'), fs.readFileSync('vps_server.js', 'utf8')];

for (const server of servers) {
  assert.match(server, /\/api\/v2\/product\/get_comment/);
  assert.match(server, /\/api\/v2\/product\/reply_comment/);
  assert.match(server, /fastify\.get\('\/admin\/shopee\/product-reviews'/);
  assert.match(server, /fastify\.post\('\/admin\/shopee\/product-reviews\/:commentId\/reply'/);
  assert.match(server, /fastify\.get\('\/admin\/shopee\/product-reviews\/automation'/);
  assert.match(server, /fastify\.post\('\/admin\/shopee\/product-reviews\/reply-open'/);
  assert.match(server, /startShopeeReviewAutomationVps/);
  assert.match(server, /shopee_review_automation_log/);
  assert.match(server, /comment_list: \[\{ comment_id: safeId, comment: safeComment \}\]/);
  assert.match(server, /while \(milliseconds > 8_640_000_000_000_000\) milliseconds \/= 1000/);
}

assert.match(main, /Atendimento Shopee/);
assert.match(main, /Copiar texto e abrir Shopee/);
assert.match(main, /SHOPEE_BUYER_RATING_TEMPLATE_KEY/);
assert.match(main, /showShopeeProductReviews/);
assert.match(domain, /data class ShopeeProductReview/);
assert.doesNotMatch(main, /\/admin\/shopee\/chat\//);
assert.doesNotMatch(domain, /ShopeeConversation|ShopeeChatMessage/);

console.log('Android Shopee support static contract: OK');
