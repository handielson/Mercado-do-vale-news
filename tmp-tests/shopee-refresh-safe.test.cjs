'use strict';
// shopee-refresh-safe-v1: a ação refresh_token de /api/shopee-actions não pode devolver token no corpo.
// Uso: node --test tmp-tests/shopee-refresh-safe.test.cjs
// Opcional: MDV_PROD_SERVER=/caminho/server.js (cópia do server.js da VPS) para testar o patch contra produção.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { patch, MARK, NEW } = require('../scripts/deploy-shopee-refresh-safe.cjs');

const ROOT = path.join(__dirname, '..');
const SECRET = { accessToken: 'AT-segredo-123', refreshToken: 'RT-segredo-456', partnerKey: 'PK-segredo-789' };
const FORBIDDEN_KEYS = /"(access_token|refresh_token|partner_key|accessToken|refreshToken|partnerKey)"\s*:/;

function caseRunner() {
  // Executa só o trecho novo do case, com dublês, e devolve o corpo enviado.
  const body = NEW.replace(/^ {8}/gm, '');
  // eslint-disable-next-line no-new-func
  return new Function('creds', 'refreshShopeeCatalogTokenVps', 'shopeeTokenKeeperVps', `
    const sent = {};
    const reply = { code(c) { sent.code = c; return this; }, send(b) { sent.body = b; return sent; } };
    return (async () => { ${body} })();
  `);
}

async function runCase(creds, keeper) {
  const refresh = async (c) => ({ ...c, ...SECRET, accessToken: 'AT-novo-000', refreshToken: 'RT-novo-000' });
  return caseRunner()(creds, refresh, keeper);
}

const keeperOk = {
  publicStatus: async () => ({
    shops: [
      { key: 'primary', access_token_expires_at: '2026-12-04T01:14:00.000Z', refresh_token_expires_at: '2027-01-02T00:00:00.000Z', shop_expire_time: '2027-07-01T00:00:00.000Z' },
      { key: 'conn-2', access_token_expires_at: '2026-12-04T02:00:00.000Z', refresh_token_expires_at: '2027-01-03T00:00:00.000Z', shop_expire_time: '2027-09-29T00:00:00.000Z' },
    ],
    partner_key: { shopee_partner_key_expires_at: '2027-03-17T15:59:00.000Z', days_left: 104 },
  }),
};

test('resposta da renovação: só sucesso + vencimentos, nunca token', async () => {
  const sent = await runCase({ connectionId: '', ...SECRET }, keeperOk);
  assert.equal(sent.code, 200);
  assert.deepEqual(sent.body, {
    success: true,
    access_token_expires_at: '2026-12-04T01:14:00.000Z',
    refresh_token_expires_at: '2027-01-02T00:00:00.000Z',
    shop_expire_time: '2027-07-01T00:00:00.000Z',
    partner_key_expires_at: '2027-03-17T15:59:00.000Z',
  });
  const json = JSON.stringify(sent.body);
  assert.doesNotMatch(json, FORBIDDEN_KEYS);
  assert.doesNotMatch(json, /segredo|novo-000/);
});

test('loja extra (Gláucia) lê as datas da própria loja', async () => {
  const sent = await runCase({ connectionId: 'conn-2', ...SECRET }, keeperOk);
  assert.equal(sent.body.shop_expire_time, '2027-09-29T00:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(sent.body), /segredo|novo-000/);
});

test('sem status (tabela fora do ar): ainda responde sucesso, sem token', async () => {
  const sent = await runCase({ connectionId: '', ...SECRET }, { publicStatus: async () => { throw new Error('db'); } });
  assert.equal(sent.body.success, true);
  assert.equal(sent.body.access_token_expires_at, null);
  assert.doesNotMatch(JSON.stringify(sent.body), /segredo|novo-000/);
});

test('falha na renovação sobe o erro (handler responde 500 sem token)', async () => {
  const fail = async () => { throw new Error('Erro ao renovar token Shopee'); };
  await assert.rejects(caseRunner()({ connectionId: '' }, fail, keeperOk), /Erro ao renovar/);
});

function checkPatched(label, source) {
  const out = patch(source);
  assert.ok(out.includes(MARK), `${label}: marca`);
  assert.equal(patch(out), out, `${label}: patch idempotente`);
  assert.doesNotMatch(out, /access_token:\s*refreshedCreds/, `${label}: token na resposta`);
  // nenhuma resposta do servidor monta corpo com o token/chave em memória
  assert.doesNotMatch(out, /\.send\(\{[^}]*\b(accessToken|refreshToken|partnerKey)\b/, `${label}: send com segredo`);
  assert.doesNotMatch(out, /\.send\(\{[^}]*\b(access_token|refresh_token|partner_key)\s*:\s*(refreshed|creds|settings|tokenData)/, `${label}: send com segredo`);
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-rs-')), 'server.cjs');
  fs.writeFileSync(tmp, out);
  try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); }
  finally { fs.rmSync(path.dirname(tmp), { recursive: true, force: true }); }
}

for (const file of ['vps_server.js', 'vps_server.cjs']) {
  test(`patch no ${file} do repositório`, () => checkPatched(file, fs.readFileSync(path.join(ROOT, file), 'utf8')));
}

test('patch no server.js de produção (MDV_PROD_SERVER)', { skip: !process.env.MDV_PROD_SERVER && 'MDV_PROD_SERVER não definido' }, () => {
  checkPatched('produção', fs.readFileSync(process.env.MDV_PROD_SERVER, 'utf8'));
});

test('clientes só olham r.ok (nenhum lê access_token da renovação)', () => {
  const clients = ['pages/admin/settings/components/ShopeeFinanceTab.tsx', 'pages/admin/settings/components/ShopeeOrdersTab.tsx', 'services/dashboardShopeeService.js'];
  for (const rel of clients) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /shopee-actions\?action=refresh_token/, rel);
    assert.doesNotMatch(src, /(rRefresh|refreshResponse|\br)\.json\(\)[\s\S]{0,200}access_token/, `${rel} lê token da renovação`);
  }
});
