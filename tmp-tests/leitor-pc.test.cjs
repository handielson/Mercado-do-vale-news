// leitor-pc-v1: celular lê, PC digita (como leitor USB). Pareamento por código de 6 dígitos; só admin envia.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createLeitorPc, RE_VALOR } = require('../services/leitorPcServer.cjs');

function poolFalso() {
  const pcs = new Map(); const leituras = new Map(); let sp = 0, sl = 0;
  return { pcs, leituras, async query(sql, p = []) {
    if (/^CREATE TABLE/.test(sql)) return [{}];
    if (/^INSERT INTO leitor_pc_dispositivos/.test(sql)) { const id = ++sp; pcs.set(id, { id, nome: p[0], token_hash: p[1], codigo: p[2], pareado: 0, removido: 0, visto_em: null }); return [{ insertId: id }]; }
    if (/WHERE token_hash = \?/.test(sql)) return [[...pcs.values()].filter((x) => x.token_hash === p[0] && !x.removido)];
    if (/SET visto_em = NOW\(\)/.test(sql)) { pcs.get(p[0]).visto_em = 1; return [{}]; }
    if (/SELECT codigo FROM leitor_pc_dispositivos WHERE id = \?/.test(sql)) { const x = pcs.get(p[0]); return [[x.codigo ? { codigo: x.codigo } : null].filter(Boolean)]; }
    if (/SET codigo = \?, codigo_expira/.test(sql)) { pcs.get(p[2]).codigo = p[0]; return [{}]; }
    if (/WHERE codigo = \? AND codigo_expira/.test(sql)) return [[...pcs.values()].filter((x) => x.codigo === p[0] && !x.removido && !x.pareado)];
    if (/SET pareado = 1/.test(sql)) { Object.assign(pcs.get(p[1]), { pareado: 1, codigo: null, nome: p[0] }); return [{}]; }
    if (/SELECT id, nome, TIMESTAMPDIFF/.test(sql)) return [[...pcs.values()].filter((x) => x.pareado && !x.removido).map((x) => ({ id: x.id, nome: x.nome, seg: x.visto_em ? 5 : null }))];
    if (/SELECT id FROM leitor_pc_dispositivos WHERE id = \? AND pareado = 1/.test(sql)) { const x = pcs.get(p[0]); return [[x && x.pareado && !x.removido ? x : null].filter(Boolean)]; }
    if (/^INSERT INTO leitor_pc_leituras/.test(sql)) { const id = ++sl; leituras.set(id, { id, pc_id: p[0], valor: p[1], entregue_em: null }); return [{ insertId: id }]; }
    if (/SELECT id, valor FROM leitor_pc_leituras/.test(sql)) return [[...leituras.values()].filter((x) => x.pc_id === p[0] && !x.entregue_em)];
    if (/SET entregue_em = NOW\(\) WHERE id = \? AND entregue_em IS NULL/.test(sql)) { const l = leituras.get(p[0]); if (!l || l.entregue_em) return [{ affectedRows: 0 }]; l.entregue_em = 1; return [{ affectedRows: 1 }]; }
    if (/SELECT entregue_em FROM leitor_pc_leituras/.test(sql)) return [[leituras.get(p[0])]];
    if (/SET removido = 1/.test(sql)) { const x = pcs.get(p[0]); if (x) x.removido = 1; return [{}]; }
    throw new Error(`sql? ${sql.slice(0, 70)}`);
  } };
}

test('registrar → código; sem parear não recebe nada; parear com o código; o PC aparece na lista', async () => {
  const pool = poolFalso(); const l = createLeitorPc({ pool, esperaMs: 50 });
  const r = await l.registrar({ nome: 'Lenovo loja' });
  assert.equal(r.token.length, 64); assert.match(r.codigo, /^\d{6}$/);
  assert.ok(![...pool.pcs.values()].some((x) => x.token_hash === r.token), 'o token não fica guardado em texto');
  const h = { 'x-leitor-token': r.token };
  assert.deepEqual(await l.esperar(h), { pareado: false, codigos: [] });
  await assert.rejects(l.parear({ codigo: '000000' === r.codigo ? '111111' : '000000' }), /não encontrado/);
  assert.equal((await l.parear({ codigo: r.codigo, nome: 'Caixa loja' })).pc.nome, 'Caixa loja');
  assert.equal((await l.estado(h)).pareado, true);
  assert.deepEqual((await l.pcs()).pcs, [{ id: 1, nome: 'Caixa loja', online: true, vistoHaSeg: 5 }]);
});

test('enviar: o PC que espera recebe na hora (uma vez só); valor com controle/Enter é recusado', async () => {
  const pool = poolFalso(); const l = createLeitorPc({ pool, esperaMs: 3000 });
  const r = await l.registrar({ nome: 'Nitro' }); await l.parear({ codigo: r.codigo });
  const h = { 'x-leitor-token': r.token };
  const espera = l.esperar(h);
  await new Promise((ok) => setTimeout(ok, 30));
  const env = await l.enviar({ pc: 1, valor: '865643073183577' });
  assert.deepEqual((await espera).codigos, [{ id: 1, valor: '865643073183577' }]);
  assert.equal(env.entregue, true);
  const de2 = await createLeitorPc({ pool, esperaMs: 20 }).esperar(h);
  assert.deepEqual(de2.codigos, [], 'não entrega de novo');
  await assert.rejects(l.enviar({ pc: 1, valor: 'abc\r\nshutdown' }), /Valor inválido/);
  assert.equal(RE_VALOR.test('7891234567895'), true);
  assert.equal(RE_VALOR.test(''), false);
});

test('leitor-pc-unica-v1: duas esperas ao mesmo tempo → a leitura sai uma vez só', async () => {
  const pool = poolFalso(); const l = createLeitorPc({ pool, esperaMs: 300 });
  const r = await l.registrar({ nome: 'Nitro' }); await l.parear({ codigo: r.codigo });
  const h = { 'x-leitor-token': r.token };
  const a = l.esperar(h); const b = l.esperar(h);
  await new Promise((ok) => setTimeout(ok, 30));
  await l.enviar({ pc: 1, valor: '355811588479221' });
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.codigos.length + rb.codigos.length, 1);
});

test('token errado não entra; PC removido para de receber', async () => {
  const pool = poolFalso(); const l = createLeitorPc({ pool, esperaMs: 20 });
  await assert.rejects(l.esperar({ 'x-leitor-token': 'x'.repeat(64) }), /não reconhecido/);
  await assert.rejects(l.esperar({}), /sem token/);
  const r = await l.registrar({ nome: 'PC' }); await l.parear({ codigo: r.codigo });
  await l.remover({ pc: 1 });
  await assert.rejects(l.esperar({ 'x-leitor-token': r.token }), /não reconhecido/);
  await assert.rejects(l.enviar({ pc: 1, valor: '123' }), /PC não encontrado/);
});

test('rotas: as de admin exigem o login de admin; as do PC usam o token', () => {
  const rotas = [];
  createLeitorPc({ pool: poolFalso() }).register({ get: (u, o) => rotas.push(['GET', u, typeof o === 'object' && !!o.preHandler]), post: (u, o) => rotas.push(['POST', u, typeof o === 'object' && !!o.preHandler]) }, { requireAdminBearerToken: () => {} });
  for (const [, u, admin] of rotas) assert.equal(admin, u.startsWith('/admin/'), u);
  assert.equal(rotas.length, 10);
});

test('deploy: 1 linha depois da âncora; rodar de novo não duplica', () => {
  const { patch, ANCHOR, MARK, OLD_LINE, NEW_LINE } = require('../scripts/deploy-leitor-pc.cjs');
  const src = `async function getVpsBearerAuthContext(r) {}\na\n${ANCHOR}\nb\n`;
  const p1 = patch(src);
  assert.ok(p1.includes(`${MARK}`) && p1.includes(`${NEW_LINE}\nb`));
  assert.equal(patch(p1), p1);
  // servidor que já tinha a v1: troca só a linha (passa o login)
  const v1 = `a\n${ANCHOR}\n// ${MARK}: x\n${OLD_LINE}\nb\n`;
  assert.equal(patch(v1), `a\n${ANCHOR}\n// ${MARK}: x\n${NEW_LINE}\nb\n`);
  assert.throws(() => patch('async function getVpsBearerAuthContext(r) {}\nsem ancora'), /âncora 0x/);
});

test('QR do pareamento: link do admin com o código; PC já pareado não gera QR', async () => {
  const { linkParear } = require('../services/leitorPcServer.cjs');
  const pool = poolFalso(); const l = createLeitorPc({ pool, esperaMs: 20 });
  const r = await l.registrar({ nome: 'Nitro' });
  const e = await l.estado({ 'x-leitor-token': r.token });
  assert.equal(e.link, linkParear(r.codigo));
  assert.match(e.link, /\/admin\/leitor-pc\?parear=\d{6}$/);
  const png = await l.qr({ 'x-leitor-token': r.token });
  assert.deepEqual([...png.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  await l.parear({ codigo: r.codigo });
  await assert.rejects(l.qr({ 'x-leitor-token': r.token }), /já está pareado/);
});

test('leitor-pc-campos-v1: etiqueta vai para a tela do mesmo login, cada valor no seu papel', async () => {
  const l = createLeitorPc({ pool: poolFalso(), esperaMs: 200 });
  const ini = await l.telaEsperar('7', { tela: 'pc1' });
  assert.deepEqual(ini.pacotes, [], 'a 1ª chamada não traz o que chegou antes');
  const espera = l.telaEsperar('7', { tela: 'pc1', desde: ini.ultimo });
  const outro = l.telaEsperar('9', { tela: 'pc2', desde: ini.ultimo });
  await new Promise((ok) => setTimeout(ok, 20));
  const env = l.enviarEtiqueta('7', { imei1: '355811588479221', imei2: '359520828479224', serial: ' R5CX ', ean: '' });
  assert.equal(env.telas, 1);
  assert.deepEqual((await espera).pacotes, [{ id: env.id, imei1: '355811588479221', imei2: '359520828479224', serial: 'R5CX' }]);
  assert.deepEqual((await outro).pacotes, [], 'outro login não recebe');
  assert.equal(l.enviarEtiqueta('5', { imei1: '355811588479221' }).telas, 0, 'sem tela aberta');
  assert.throws(() => l.enviarEtiqueta('7', {}), /Nada para mandar/);
  assert.throws(() => l.enviarEtiqueta('7', { serial: 'a\nb' }), /inválido/);
  // leitor-pc-tipo-v1: EAN no IMEI 2 é recusado
  assert.throws(() => l.enviarEtiqueta('7', { imei1: '355811588479221', imei2: '7892509144759' }), /IMEI 2 inválido/);
  assert.throws(() => l.enviarEtiqueta('7', { ean: '355811588479221' }), /EAN inválido/);
  assert.equal(l.enviarEtiqueta('7', { ean: '7892509144759' }).ok, true);
});
