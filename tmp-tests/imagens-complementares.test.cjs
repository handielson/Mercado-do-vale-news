'use strict';
// imagens-complementares-v1 (08/12/2026, pedido do dono): "crie os campos para eu upar as fotos que precisa e se um dia quiser mudar
// é só mudar ela nesse local. Tipo C, V8 e outros" — imagens que complementam as fotos dos anúncios do Mercado Livre.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createImagensComplementares, normalizarConectores, normalizarPalavras, validarImagem, paraAgentes, PADRAO, MIN_PX } = require('../services/imagensComplementares.cjs');
const deploy = require('../scripts/deploy-imagens-complementares.cjs');

function mundo() {
  const st = { vagas: [], hist: [], arquivos: new Map(), sqls: [] };
  let nextId = 1;
  st.pool = { query: async (sql, a = []) => {
    const s = sql.replace(/\s+/g, ' ').trim(); st.sqls.push(s);
    assert.doesNotMatch(s, /SELECT \*/, 'nada de SELECT *');
    assert.doesNotMatch(s, /^DELETE/, 'nada se apaga');
    if (/^CREATE TABLE/.test(s)) return [{}];
    if (/^SELECT COUNT\(\*\) AS n FROM mdv_imagens_complementares$/.test(s)) return [[{ n: st.vagas.length }]];
    if (/^INSERT IGNORE INTO mdv_imagens_complementares \(slug, nome, conectores, palavras, ordem\)/.test(s)) { st.vagas.push({ id: nextId++, slug: a[0], nome: a[1], conectores: a[2], palavras: a[3], ordem: a[4], ativo: 1, versao: 0, url: null, arquivo: null }); return [{}]; }
    if (/^SELECT id, slug, nome, conectores, palavras, ativo, ordem, url, versao, largura, altura, foto_em, por FROM mdv_imagens_complementares ORDER BY ordem, id$/.test(s)) return [[...st.vagas].sort((x, y) => x.ordem - y.ordem || x.id - y.id)];
    if (/, arquivo FROM mdv_imagens_complementares WHERE id = \?$/.test(s)) return [[st.vagas.find((v) => v.id === a[0])]];
    if (/^SELECT versao, url, largura, altura, bytes, por, created_at FROM mdv_imagens_complementares_hist WHERE vaga_id = \?/.test(s)) return [st.hist.filter((h) => h.vaga_id === a[0]).sort((x, y) => y.versao - x.versao)];
    if (/^SELECT id, nome FROM mdv_imagens_complementares$/.test(s)) return [st.vagas.map(({ id, nome }) => ({ id, nome }))];
    if (/^SELECT id FROM mdv_imagens_complementares WHERE slug = \?/.test(s)) return [[st.vagas.find((v) => v.slug === a[0])]];
    if (/^SELECT COALESCE\(MAX\(ordem\), 0\) AS m/.test(s)) return [[{ m: Math.max(0, ...st.vagas.map((v) => v.ordem)) }]];
    if (/^INSERT INTO mdv_imagens_complementares \(slug, nome, conectores, palavras, ordem, por\)/.test(s)) { const id = nextId++; st.vagas.push({ id, slug: a[0], nome: a[1], conectores: a[2], palavras: a[3], ordem: a[4], por: a[5], ativo: 1, versao: 0, url: null }); return [{ insertId: id }]; }
    if (/^UPDATE mdv_imagens_complementares SET /.test(s)) {
      const v = st.vagas.find((x) => x.id === a[a.length - 1]);
      const cols = s.match(/SET (.*) WHERE/)[1].split(', ').map((c) => c.split(' = ')[0]);
      cols.forEach((c, k) => { v[c] = a[k]; }); return [{}];
    }
    if (/^INSERT INTO mdv_imagens_complementares_hist/.test(s)) { st.hist.push({ vaga_id: a[0], versao: a[1], url: a[2], arquivo: a[3], largura: a[4], altura: a[5], bytes: a[6], por: a[7], created_at: a[8] }); return [{}]; }
    if (/^SELECT versao, url, arquivo, largura, altura FROM mdv_imagens_complementares_hist WHERE vaga_id = \? AND versao = \?/.test(s)) return [[st.hist.find((h) => h.vaga_id === a[0] && h.versao === a[1])]];
    throw new Error(`sql não previsto: ${s}`);
  } };
  const fsImpl = {
    mkdirSync: () => {},
    writeFileSync: (p, buf, op) => { if (op?.flag === 'wx' && st.arquivos.has(p)) throw new Error('EEXIST'); st.arquivos.set(p, buf); },
  };
  let t = Date.parse('2026-12-08T18:00:00Z');
  // sharp falso: o "buffer" diz o formato e o tamanho (ex.: 'jpeg:1200x1200')
  const sharp = (buf) => ({ metadata: async () => { const [format, wh] = String(buf).split(':'); if (format === 'lixo') throw new Error('bad'); const [width, height] = wh.split('x').map(Number); return { format, width, height }; } });
  st.svc = createImagensComplementares({ pool: st.pool, sharp, uploadsDir: '/var/www/mdv-api/uploads', publicBase: 'https://api.xiaomipetrolina.com.br/images', logger: { error() {} }, now: () => (t += 1000), fsImpl });
  return st;
}

test('normalização: conectores canônicos e palavras sem acento', () => {
  assert.deepEqual(normalizarConectores(['usb-c', 'Micro USB', 'xyz', 'USB-C', 'lightning']), ['USB-C', 'Micro USB', 'Lightning']);
  assert.deepEqual(normalizarConectores('USB-A, Mini USB'), ['USB-A', 'Mini USB']);
  assert.deepEqual(normalizarPalavras('Turbo, Carregador Veicular,  turbo'), ['turbo', 'carregador veicular']);
});

test('validação da imagem: jpg/png/webp, mínimo 500 px por lado, aviso abaixo de 1200', () => {
  assert.equal(validarImagem({ format: 'jpeg', width: 1200, height: 1200 }, 10).ext, 'jpg');
  assert.equal(validarImagem({ format: 'webp', width: 1500, height: 1400 }, 10).aviso, '');
  assert.match(validarImagem({ format: 'png', width: 800, height: 800 }, 10).aviso, /recomenda 1200/);
  assert.throws(() => validarImagem({ format: 'png', width: 499, height: 900 }, 10), new RegExp(`pelo menos ${MIN_PX} px`));
  assert.throws(() => validarImagem({ format: 'gif', width: 900, height: 900 }, 10), /JPG, PNG ou WEBP/);
  assert.throws(() => validarImagem({ format: 'jpeg', width: 900, height: 900 }, 0), /vazio/);
  assert.throws(() => validarImagem({ format: 'jpeg', width: 900, height: 900 }, 16 * 1024 * 1024), /15 MB/);
});

test('primeira vez: nascem USB-C (Tipo C), Micro USB (V8), Lightning (iPhone) e USB-A, sem foto; não duplica', async () => {
  const st = mundo();
  const p = await st.svc.painel();
  assert.deepEqual(p.vagas.map((v) => v.nome), PADRAO.map((x) => x.nome));
  assert.deepEqual(p.vagas.map((v) => v.conectores[0]), ['USB-C', 'Micro USB', 'Lightning', 'USB-A']);
  assert.ok(p.vagas.every((v) => !v.url && v.versao === 0 && v.ativo));
  await st.svc.ensure(); assert.equal(st.vagas.length, 4);
  assert.deepEqual((await st.svc.agentes()).vagas, [], 'sem foto: nada para os agentes');
});

test('enviar e trocar: a nova substitui (versão + 1), a antiga fica no disco e no histórico; URL https estável por versão', async () => {
  const st = mundo(); await st.svc.ensure();
  const r1 = await st.svc.enviarFoto(1, Buffer.from('jpeg:1200x1200'), { user: { name: 'Handielson' } });
  assert.equal(r1.versao, 1); assert.match(r1.url, /^https:\/\/api\.xiaomipetrolina\.com\.br\/images\/complementares\/1\/usb-c-v1-[a-z0-9]+\.jpg$/);
  assert.equal(r1.aviso, '');
  const r2 = await st.svc.enviarFoto(1, Buffer.from('webp:800x900'), {});
  assert.equal(r2.versao, 2); assert.notEqual(r2.url, r1.url); assert.match(r2.aviso, /1200/);
  assert.equal(st.arquivos.size, 2, 'a foto antiga continua no disco');
  for (const p of st.arquivos.keys()) assert.ok(p.startsWith(path.join('/var/www/mdv-api/uploads', 'complementares', '1')), p);
  const p = await st.svc.painel();
  assert.equal(p.vagas[0].url, r2.url);
  assert.deepEqual(p.vagas[0].historico.map((h) => h.versao), [2, 1]);
  // voltar para a versão 1
  await st.svc.voltarVersao(1, { versao: 1 });
  assert.equal((await st.svc.vagas())[0].url, r1.url);
  await assert.rejects(st.svc.voltarVersao(1, { versao: 9 }), /não encontrada/);
  await assert.rejects(st.svc.enviarFoto(1, Buffer.from('png:300x300')), /pelo menos 500 px/);
  await assert.rejects(st.svc.enviarFoto(1, Buffer.from('lixo:1x1')), /Não consegui ler/);
  await assert.rejects(st.svc.enviarFoto(99, Buffer.from('jpeg:900x900')), /não encontrada/);
  assert.equal(st.arquivos.size, 2, 'imagem recusada não grava nada');
});

test('+ Nova imagem: nome e quando usar (conector e/ou palavras); nome repetido avisa; ativar/desativar e ordem', async () => {
  const st = mundo(); await st.svc.ensure();
  await assert.rejects(st.svc.criar({ nome: '', conectores: ['USB-C'] }), /Informe o nome/);
  await assert.rejects(st.svc.criar({ nome: 'Turbo' }), /Diga quando usar/);
  await assert.rejects(st.svc.criar({ nome: 'usb-c (tipo c)', conectores: ['USB-C'] }), /Já existe/);
  const n = await st.svc.criar({ nome: 'Carregador veicular', palavras: 'veicular, carro' });
  const v = st.vagas.find((x) => x.id === n.id);
  assert.equal(v.slug, 'carregador-veicular'); assert.equal(v.ordem, 5); assert.deepEqual(JSON.parse(v.palavras), ['veicular', 'carro']);
  await assert.rejects(st.svc.salvar(n.id, { nome: '  ' }), /vazio/);
  await assert.rejects(st.svc.salvar(n.id, { conectores: [], palavras: '' }), /Diga quando usar/);
  await st.svc.salvar(n.id, { ordem: 0, conectores: ['USB-C'], palavras: 'veicular' });
  await st.svc.enviarFoto(n.id, Buffer.from('jpeg:1200x1200'));
  await st.svc.enviarFoto(2, Buffer.from('jpeg:1200x1200'));
  let ag = (await st.svc.agentes()).vagas;
  assert.deepEqual(ag.map((x) => x.nome), ['Carregador veicular', 'Micro USB (V8)'], 'pela ordem; só ativas com foto');
  assert.deepEqual(Object.keys(ag[0]).sort(), ['altura', 'conectores', 'id', 'largura', 'nome', 'ordem', 'palavras', 'slug', 'url', 'versao']);
  await st.svc.salvar(2, { ativo: false });
  ag = (await st.svc.agentes()).vagas;
  assert.deepEqual(ag.map((x) => x.nome), ['Carregador veicular'], 'desativada sai da rota dos agentes');
  assert.ok(st.vagas.find((x) => x.id === 2).url, 'desativar não apaga a foto');
});

test('paraAgentes: só ativas com foto, pela ordem', () => {
  const v = paraAgentes([{ id: 2, ativo: true, url: 'https://a/2.jpg', ordem: 2, conectores: [], palavras: [] }, { id: 1, ativo: true, url: null, ordem: 1 }, { id: 3, ativo: false, url: 'https://a/3.jpg', ordem: 0 }, { id: 4, ativo: true, url: 'https://a/4.jpg', ordem: 1, conectores: [], palavras: [] }]);
  assert.deepEqual(v.map((x) => x.id), [4, 2]);
});

test('rotas: admin com token; a dos agentes com a chave do monitor (401 sem ela)', async () => {
  const st = mundo();
  const rotas = {};
  const fastify = { get: (p, a, b) => { rotas[`GET ${p}`] = b || a; }, post: (p, a, b) => { rotas[`POST ${p}`] = b || a; }, put: (p, a, b) => { rotas[`PUT ${p}`] = b || a; } };
  st.svc.register(fastify, { requireAdminBearerToken: () => {}, authorizeMonitor: (h) => h['x-agent-key'] === 'certa' });
  assert.deepEqual(Object.keys(rotas).sort(), ['GET /admin/imagens-complementares', 'GET /agent/monitor/imagens-complementares', 'POST /admin/imagens-complementares',
    'POST /admin/imagens-complementares/:id/foto', 'POST /admin/imagens-complementares/:id/versao', 'PUT /admin/imagens-complementares/:id']);
  const reply = () => { const r = { status: 200, body: null, header() { return r; }, code(c) { r.status = c; return r; }, send(b) { r.body = b; return r; } }; return r; };
  const r1 = reply(); await rotas['GET /agent/monitor/imagens-complementares']({ headers: {} }, r1);
  assert.equal(r1.status, 401);
  const r2 = reply(); const out = await rotas['GET /agent/monitor/imagens-complementares']({ headers: { 'x-agent-key': 'certa' } }, r2);
  assert.deepEqual(out, { vagas: [] });
});

test('deploy: patch do server.js depois dos insumos, idempotente; leva o módulo e o insumosEnvio', () => {
  const src = ['const UPLOADS_DIR = 1;', 'async function requireAdminBearerToken() {}', 'async function getVpsBearerAuthContext() {}', 'const botMonitorApiVps = 1;', 'insumosEnvioVps.start();', 'x();'].join('\n');
  const out = deploy.patch(src);
  assert.match(out, /insumosEnvioVps\.start\(\);\n\/\/ imagens-complementares-v1[\s\S]*createImagensComplementares\(\{ pool, sharp: sharpImgCompl, uploadsDir: UPLOADS_DIR/);
  assert.equal(deploy.patch(out), out);
  assert.throws(() => deploy.patch('nada'), /âncora/);
  assert.deepEqual(deploy.MODULES, ['services/imagensComplementares.cjs', 'services/insumosEnvio.cjs']);
});
