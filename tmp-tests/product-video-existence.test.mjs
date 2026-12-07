// product-video-exists-v1 (07/12/2026, pedido do dono): o botão "VÍDEO" do site só aparece quando o arquivo existe
// (checagem com cache da API /check-video, a mesma do painel e do robô), e a edição só grava <SKU>.mp4 se o arquivo existir.
// Caso real: POCO0002-03 tinha video_url https://videos.mercadodovale.com.br/POCO0002-03.mp4 (404) e o site mostrava "VÍDEO".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { resolveDisplayVideoUrl, resolveAutoVideoUrl, isCatalogCdnVideoUrl } = await import(path.join(root, 'utils/productVideoExistence.js'));

const CDN = 'https://videos.mercadodovale.com.br/';
const checker = (existing) => { const calls = []; const check = async (key) => { calls.push(key); return existing[key] ? { exists: true, url: existing[key] } : { exists: false }; }; check.calls = calls; return check; };
const none = checker({});

test('vídeo gravado no CDN que não existe: sem botão VÍDEO', async () => {
  const url = await resolveDisplayVideoUrl({ ownUrl: `${CDN}POCO0002-03.mp4`, sku: 'POCO0002-03', siblings: [], checkUrl: none, checkSku: none });
  assert.equal(url, null);
});

test('vídeo gravado no CDN que existe: mostra o endereço confirmado', async () => {
  const url = await resolveDisplayVideoUrl({ ownUrl: `${CDN}X1.mp4`, sku: 'X1', siblings: [], checkUrl: checker({ [`${CDN}X1.mp4`]: `${CDN}X1.mp4` }), checkSku: none });
  assert.equal(url, `${CDN}X1.mp4`);
  // link com nome diferente do SKU (ex.: RA7P4128P -> RA7P4128A.mp4) que existe continua aparecendo
  const other = await resolveDisplayVideoUrl({ ownUrl: `${CDN}RA7P4128A.mp4`, sku: 'RA7P4128P', siblings: [], checkUrl: checker({ [`${CDN}RA7P4128A.mp4`]: `${CDN}RA7P4128A.mp4` }), checkSku: none });
  assert.equal(other, `${CDN}RA7P4128A.mp4`);
});

test('vídeo de fora do CDN (YouTube etc.) continua como está', async () => {
  const check = checker({});
  assert.equal(await resolveDisplayVideoUrl({ ownUrl: 'https://youtu.be/abc', sku: 'X1', siblings: [], checkUrl: check, checkSku: check }), 'https://youtu.be/abc');
  assert.equal(check.calls.length, 0);
  assert.equal(isCatalogCdnVideoUrl('https://youtu.be/abc'), false);
  assert.equal(isCatalogCdnVideoUrl(`${CDN}X1.mp4`), true);
});

test('sem vídeo próprio: herda da variação irmã só se o arquivo dela existir; senão tenta o SKU', async () => {
  const siblings = [{ sku: 'S1', video_url: `${CDN}S1.mp4` }, { sku: 'S2', video_url: `${CDN}S2.mp4` }];
  assert.equal(await resolveDisplayVideoUrl({ ownUrl: null, sku: 'X1', siblings, checkUrl: checker({ [`${CDN}S2.mp4`]: `${CDN}S2.mp4` }), checkSku: none }), `${CDN}S2.mp4`);
  assert.equal(await resolveDisplayVideoUrl({ ownUrl: null, sku: 'X1', siblings, checkUrl: none, checkSku: checker({ X1: `${CDN}X1.mp4` }) }), `${CDN}X1.mp4`);
  assert.equal(await resolveDisplayVideoUrl({ ownUrl: `${CDN}X1.mp4`, sku: 'X1', siblings, checkUrl: checker({ [`${CDN}S1.mp4`]: `${CDN}S1.mp4` }), checkSku: none }), `${CDN}S1.mp4`, 'próprio quebrado cai na irmã que existe');
});

test('falha da checagem não mostra botão quebrado', async () => {
  const boom = async () => { throw new Error('rede'); };
  const url = await resolveDisplayVideoUrl({ ownUrl: `${CDN}X1.mp4`, sku: 'X1', siblings: [], checkUrl: boom, checkSku: boom });
  assert.equal(url, null);
});

test('gravação: <SKU>.mp4 só quando o arquivo existe', async () => {
  assert.equal(await resolveAutoVideoUrl({ sku: 'POCO0002-03', check: checker({}) }), null);
  assert.equal(await resolveAutoVideoUrl({ sku: 'X1', check: checker({ X1: `${CDN}X1.mp4` }) }), `${CDN}X1.mp4`);
  assert.equal(await resolveAutoVideoUrl({ sku: 'X1', check: async () => null }), null);
});

test('site, cadastro e formulário usam a checagem (sem gravar link sem arquivo)', () => {
  const page = readFileSync(path.join(root, 'pages/store/PublicProductPage.tsx'), 'utf8');
  assert.match(page, /resolveDisplayVideoUrl\(/);
  assert.match(page, /checkVideoUrl\(/);
  const service = readFileSync(path.join(root, 'services/products.ts'), 'utf8');
  assert.equal((service.match(/resolveAutoVideoUrl\(/g) || []).length, 2, 'create e update');
  assert.doesNotMatch(service, /finalVideoUrl = buildProductVideoUrl\(/);
  const form = readFileSync(path.join(root, 'components/products/ProductForm.tsx'), 'utf8');
  assert.doesNotMatch(form, /preenche mesmo se não der HTTP 200/);
});

test('API /check-video-url: só o CDN da loja, HEAD com cache, erro do CDN não fica guardado', async () => {
  const require = (await import('node:module')).createRequire(import.meta.url);
  const { createVideoUrlChecker, normalizeCatalogVideoUrl } = require('../services/videoUrlCheck.cjs');
  assert.equal(normalizeCatalogVideoUrl('http://169.254.169.254/x.mp4'), null);
  assert.equal(normalizeCatalogVideoUrl('https://evil.com/x.mp4'), null);
  assert.equal(normalizeCatalogVideoUrl(`${CDN}x.txt`), null);
  let calls = 0; const statusByUrl = { [`${CDN}OK.mp4`]: 200, [`${CDN}NAO.mp4`]: 404, [`${CDN}ERR.mp4`]: 503 };
  const check = createVideoUrlChecker({ fetchImpl: async (url) => { calls += 1; return { ok: statusByUrl[url] === 200, status: statusByUrl[url] }; } });
  assert.deepEqual(await check(`${CDN}OK.mp4`), { exists: true, url: `${CDN}OK.mp4` });
  assert.deepEqual(await check(`${CDN}OK.mp4`), { exists: true, url: `${CDN}OK.mp4` });
  assert.equal(calls, 1, 'segunda vez vem do cache');
  assert.equal((await check(`${CDN}NAO.mp4`)).exists, false);
  assert.equal((await check(`${CDN}ERR.mp4`)).transient, true);
  await check(`${CDN}ERR.mp4`); assert.equal(calls, 4, 'erro do CDN não fica no cache');
  assert.equal((await check('https://evil.com/a.mp4')).invalid, true);
});

test('deploy da API: patch por âncora registra a rota e libera sem login', async () => {
  const require = (await import('node:module')).createRequire(import.meta.url);
  const { patch, MARK } = require('../scripts/deploy-product-video-exists.cjs');
  const fixture = "  if (\n    pathname === '/check-video' ||\n    pathname === '/x'\n  ) {}\nfastify.get('/check-video', { config: { rateLimit: { max: 180, timeWindow: '1 minute' } } }, async (req, reply) => {\n});\n";
  const out = patch(fixture);
  assert.match(out, /pathname === '\/check-video-url'/);
  assert.match(out, /registerVideoUrlCheck\(fastify\)/);
  assert.equal(patch(out), out, 'idempotente');
  assert.ok(MARK);
  assert.throws(() => patch('nada'), /âncora/);
});
