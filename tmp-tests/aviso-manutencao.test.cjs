'use strict';
// aviso-manutencao-v1: o deploy avisa o Doutor Davi (CCE) antes de derrubar/reiniciar e manda o fim depois.
// Protege: o comando certo (túnel da VPS → 22017, cotacao@127.0.0.1, script do painel) e que o ssh com erro NÃO derruba o deploy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const aviso = require('../scripts/lib/aviso-manutencao.cjs');

const semChavePadrao = { existe: () => false, ler: () => '', home: '/tmp/ninguem' };

test('monta o comando certo: chave, salto pela VPS, porta 22017, usuário cotacao e o script do painel', () => {
  const c = aviso.montarComando('inicio', 'n8n', { minutos: 10, quem: 'Pedro da Publicação', motivo: "deploy do 'workflow'" }, { ...semChavePadrao, env: { MDV_CCE_SSH_KEY: '/k/id' }, plataforma: 'linux' });
  assert.equal(c.cmd, 'ssh');
  assert.deepEqual(c.args.slice(0, 2), ['-i', '/k/id']);
  const salto = c.args.find((a) => a.startsWith('ProxyCommand='));
  assert.match(salto, /^ProxyCommand=ssh -i "\/k\/id" .*-W %h:%p root@76\.13\.232\.162$/);
  assert.deepEqual(c.args.slice(-4, -1), ['-p', '22017', 'cotacao@127.0.0.1']);
  assert.equal(c.args.at(-1), "node ~/painel-servidor/scripts/manutencao.js inicio 'n8n' 10 'Pedro da Publicação' 'deploy do '\\''workflow'\\'''");
  assert.ok(c.args.includes('BatchMode=yes'), 'nunca pede senha');
  assert.equal(aviso.comandoRemoto('fim', 'mdv-api'), "node ~/painel-servidor/scripts/manutencao.js fim 'mdv-api'");
  assert.match(aviso.comandoRemoto('inicio', 'n8n', { minutos: 300 }), / 60 /, 'máximo 60 min');
  assert.throws(() => aviso.comandoRemoto('inicio', 'rm -rf'), /sistema desconhecido/);
  // sem chave: atalho "ssh servidor" do Nitro; sem nada: null
  const at = aviso.montarComando('fim', 'n8n', {}, { env: {}, existe: (f) => f.endsWith('config'), ler: () => 'Host servidor\n  HostName 127.0.0.1\n', home: '/h' });
  assert.deepEqual(at.args.slice(-2), ['servidor', "node ~/painel-servidor/scripts/manutencao.js fim 'n8n'"]);
  assert.equal(aviso.montarComando('fim', 'n8n', {}, { ...semChavePadrao, env: {} }), null);
});

test('ssh com erro (CCE fora) não derruba o deploy: devolve ok:false e escreve no log', async () => {
  const deps = { ...semChavePadrao, env: { MDV_CCE_SSH_KEY: '/k/id' }, spawn: () => ({ status: 255, stdout: '', stderr: 'Connection timed out' }) };
  assert.equal(aviso.avisar('inicio', 'n8n', {}, deps).ok, false);
  const lanca = { ...deps, spawn: () => { throw new Error('ENOENT ssh'); } };
  assert.equal(aviso.avisar('inicio', 'n8n', {}, lanca).ok, false);
  const r = await aviso.comManutencao('n8n', { motivo: 'teste' }, async () => 'deploy feito', deps);
  assert.equal(r, 'deploy feito', 'o deploy terminou mesmo com o CCE fora');
  assert.equal(aviso.avisar('inicio', 'n8n', {}, { ...semChavePadrao, env: {} }).ok, false, 'sem chave: só avisa no log');
  assert.equal(aviso.avisar('inicio', 'n8n', {}, { env: { MDV_AVISO_MANUTENCAO: '0' } }).ok, false);
});

test('comManutencao: início uma vez, fim no finally (também quando o deploy lança)', async () => {
  const chamadas = [];
  const deps = { ...semChavePadrao, env: { MDV_CCE_SSH_KEY: '/k/id' }, spawn: (_c, args) => { chamadas.push(args.at(-1)); return { status: 0, stdout: 'ok' }; }, esperar: (sis) => { chamadas.push(`esperou ${sis}`); return { ok: true }; } };
  await assert.rejects(aviso.comManutencao('mdv-api', { quem: 'Pedro', motivo: 'deploy da API' }, async () => { aviso.iniciarAteSair('mdv-api', {}, deps); throw new Error('falhou no meio'); }, deps), /falhou no meio/);
  assert.equal(chamadas.length, 3, 'um início (o segundo pedido é o mesmo), a espera e um fim');
  assert.match(chamadas[0], /inicio 'mdv-api' 10 'Pedro' 'deploy da API'$/);
  assert.equal(chamadas[1], 'esperou mdv-api', 'espera a API responder ANTES do fim');
  assert.match(chamadas[2], /fim 'mdv-api'$/);
  assert.equal(aviso._ativos.size, 0);
});

test('deploys usam o aviso: n8n (callRemote, scale para 0) e API (antes de todo pm2 restart mdv-api)', () => {
  const raiz = path.join(__dirname, '..');
  const meta = fs.readFileSync(path.join(raiz, 'scripts', 'deploy-n8n-meta-attendance.cjs'), 'utf8');
  assert.match(meta, /require\('\.\/lib\/aviso-manutencao\.cjs'\)/);
  assert.match(meta, /iniciarAteSair\('n8n'/);
  assert.match(meta, /encerrar\('n8n'\)/);
  const n8n = fs.readdirSync(path.join(raiz, 'scripts')).filter((f) => /^deploy-n8n-.*\.cjs$/.test(f));
  for (const f of n8n) {
    const t = fs.readFileSync(path.join(raiz, 'scripts', f), 'utf8');
    const derruba = /mode:\s*'scale'|service update --force n8n|service scale/.test(t);
    if (derruba) assert.match(t, /callRemote/, `${f} reinicia o n8n sem passar pelo callRemote (sem aviso de manutenção)`);
  }
  const api = [...fs.readdirSync(path.join(raiz, 'scripts')).filter((f) => /^deploy-.*\.cjs$/.test(f)).map((f) => path.join('scripts', f)), 'deploy-vps-server-only.cjs'];
  for (const f of api) {
    const t = fs.readFileSync(path.join(raiz, f), 'utf8');
    if (!/pm2 (restart|reload) mdv-api/.test(t)) continue;
    assert.match(t, /aviso-manutencao\.cjs/, `${f} reinicia a API sem avisar o Davi`);
    const linhas = t.split('\n');
    linhas.forEach((l, i) => {
      if (!/exec\(['"`]pm2 (restart|reload) mdv-api/.test(l)) return;
      const antes = linhas.slice(Math.max(0, i - 3), i + 1).join('\n');
      assert.match(antes, /iniciarAteSair\('mdv-api'/, `${f}:${i + 1} reinicia a API sem avisar o Davi antes`);
    });
  }
});

test('scripts que param o n8n fora dos deploy-n8n: aviso antes do primeiro scale para 0 e fim no finally', () => {
  const raiz = path.join(__dirname, '..');
  for (const f of ['n8n-memory-recovery.cjs', 'pin-n8n-stack-version.cjs']) {
    const t = fs.readFileSync(path.join(raiz, 'scripts', f), 'utf8');
    assert.match(t, /require\('\.\/lib\/aviso-manutencao\.cjs'\)/, f);
    const aviso = t.indexOf("avisoManutencao.iniciarAteSair('n8n'");
    const parar = t.search(/scale\(conn, MAIN, 0\)|service scale \$\{RUNNER_SERVICE\}=0/);
    assert.ok(aviso > 0 && parar > 0 && aviso < parar, `${f}: o aviso tem de vir antes de parar o n8n`);
    assert.match(t, /\} finally \{\n\s+avisoManutencao\.encerrar\('n8n'\);/, `${f}: o fim tem de estar no finally`);
  }
});

test('espera o sistema responder antes do fim (até 60 s): health certo por sistema; sem resposta manda o fim assim mesmo', () => {
  assert.equal(aviso.SAUDE.n8n, 'https://n8n.mercadodovale.com.br/healthz');
  assert.equal(aviso.SAUDE['mdv-api'], 'https://api.xiaomipetrolina.com.br/status');
  const vistos = [];
  const ok = aviso.esperarNoAr('mdv-api', { spawn: (cmd, args, o) => { vistos.push({ cmd, args, o }); return { status: 0 }; } });
  assert.equal(ok.ok, true);
  assert.equal(vistos[0].cmd, process.execPath);
  assert.deepEqual(vistos[0].args.slice(-2), ['https://api.xiaomipetrolina.com.br/status', '60000']);
  assert.ok(vistos[0].o.timeout >= 60000);
  assert.equal(aviso.esperarNoAr('n8n', { spawn: () => ({ status: 1 }) }).ok, false, 'não voltou: ok false, mas não lança');
  assert.equal(aviso.esperarNoAr('cotacao', { spawn: () => { throw new Error('não devia chamar'); } }).ok, true, 'sem health: não espera');
  // o código da espera roda de verdade: URL que não responde dá saída 1 dentro do prazo curto
  const { spawnSync } = require('node:child_process');
  const r = aviso.esperarNoAr('n8n', { timeoutMs: 1500, spawn: (c, a, o) => spawnSync(c, [...a.slice(0, -2), 'http://127.0.0.1:9/', '1500'], o) });
  assert.equal(r.ok, false);
});

test('início que não chegou ao CCE: não espera nem manda fim', async () => {
  let esperou = 0;
  const deps = { ...semChavePadrao, env: { MDV_CCE_SSH_KEY: '/k/id' }, spawn: () => ({ status: 255 }), esperar: () => { esperou++; return { ok: true }; } };
  await aviso.comManutencao('evolution', {}, async () => 1, deps);
  assert.equal(esperou, 0);
  assert.equal(aviso._ativos.size, 0);
});
