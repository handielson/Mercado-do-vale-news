'use strict';
// status-agente-v1: fila do agente que posta o Status do WhatsApp pelo celular do CCE.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createStatusAgent, escolherEnvio, ativo } = require('../services/whatsappStatusAgent.cjs');

function fakePool() {
  const jobs = new Map();
  const q = async (sql, p = []) => {
    if (/^CREATE TABLE/.test(sql)) return [[]];
    if (/^INSERT INTO whatsapp_status_agent_jobs/.test(sql)) {
      jobs.set(p[0], { id: p[0], media_type: p[1], media_url: p[2], caption: p[3], label: p[4], status: 'pending', claimed: 0, created: jobs.size });
      return [{ affectedRows: 1 }];
    }
    if (/^SELECT status,note FROM/.test(sql)) return [[jobs.get(p[0]) ? { status: jobs.get(p[0]).status, note: jobs.get(p[0]).note } : undefined].filter(Boolean)];
    if (/SET status='cancelled'/.test(sql)) {
      const j = jobs.get(p[0]); if (j && j.status === 'pending') { j.status = 'cancelled'; return [{ affectedRows: 1 }]; } return [{ affectedRows: 0 }];
    }
    if (/SET status='failed',finished_at=NOW\(\),note='Agente parou/.test(sql)) return [{ affectedRows: 0 }];
    if (/^SELECT id,media_type/.test(sql)) {
      const j = [...jobs.values()].filter((x) => x.status === 'pending').sort((a, b) => a.created - b.created)[0];
      return [j ? [j] : []];
    }
    if (/SET status='claimed'/.test(sql)) { jobs.get(p[0]).status = 'claimed'; return [{ affectedRows: 1 }]; }
    if (/SET status=\?,finished_at=NOW\(\),note=\?,print_ref=\?/.test(sql)) {
      const j = jobs.get(p[3]); if (j && j.status === 'claimed') { j.status = p[0]; j.note = p[1]; return [{ affectedRows: 1 }]; } return [{ affectedRows: 0 }];
    }
    throw new Error('SQL inesperado: ' + sql.slice(0, 60));
  };
  const conn = { query: q, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release: () => {} };
  return { jobs, query: q, getConnection: async () => conn };
}

function relogio() {
  let t = 0;
  return { now: () => t, sleep: async (ms) => { t += ms; await new Promise((r) => setImmediate(r)); } };
}

const env = { STORY_WHATSAPP_VIA: 'agente', MDV_MONITOR_KEY: 'k', STATUS_AGENTE_INTERVALO_MS: '1000', STATUS_AGENTE_PEGAR_MS: '10000', STATUS_AGENTE_ESPERA_MS: '60000' };

test('liga só com STORY_WHATSAPP_VIA=agente', () => {
  assert.equal(ativo({ STORY_WHATSAPP_VIA: 'agente' }), true);
  assert.equal(ativo({ STORY_WHATSAPP_VIA: ' Agente ' }), true);
  assert.equal(ativo({}), false);
  assert.equal(ativo({ STORY_WHATSAPP_VIA: 'waha' }), false);
});

test('sem a chave, o envio continua pelo WAHA', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env: {}, ...r });
  const envio = escolherEnvio(agent, async () => ({ id: 'waha' }), {});
  assert.deepEqual(await envio({ type: 'image', mediaUrl: 'https://x/a.jpg' }), { id: 'waha' });
  assert.equal(pool.jobs.size, 0);
});

test('agente pega, posta e confirma → publicado com id da tarefa', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  const espera = agent.postarEsperando({ type: 'video', mediaUrl: 'https://x/v.mp4', caption: 'Redmi', label: 'Redmi - azul' });
  await new Promise((res) => setImmediate(res));
  const { job } = await agent.fila();
  assert.equal(job.tipo, 'video'); assert.equal(job.legenda, 'Redmi'); assert.equal(job.url, 'https://x/v.mp4');
  assert.deepEqual(await agent.fila(), { job: null }, 'só uma tarefa por vez');
  assert.deepEqual(await agent.resultado({ id: job.id, ok: true }), { atualizado: true });
  const res = await espera;
  assert.equal(res.id, job.id); assert.equal(res.publicationId, job.id);
});

test('agente não conseguiu → falha sem repetir', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  const espera = agent.postarEsperando({ type: 'image', mediaUrl: 'https://x/a.jpg' });
  await new Promise((res) => setImmediate(res));
  const { job } = await agent.fila();
  await agent.resultado({ id: job.id, ok: false, nota: 'botão Enviar não apareceu' });
  await assert.rejects(espera, (e) => e.code === 'STATUS_AGENTE_FALHOU' && /Enviar não apareceu/.test(e.message) && /não duplicar/.test(e.message));
});

test('ninguém pegou a tarefa → cancela e pede nova tentativa (nada foi postado)', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  await assert.rejects(agent.postarEsperando({ type: 'image', mediaUrl: 'https://x/a.jpg' }), (e) => e.code === 'WAHA_STATUS_PREFLIGHT_UNAVAILABLE');
  assert.equal([...pool.jobs.values()][0].status, 'cancelled');
  assert.deepEqual(await agent.fila(), { job: null }, 'tarefa cancelada não volta para o agente');
});

test('pegou e sumiu → tempo esgotado, sem repetir', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  const espera = agent.postarEsperando({ type: 'image', mediaUrl: 'https://x/a.jpg' });
  await new Promise((res) => setImmediate(res));
  await agent.fila();
  await assert.rejects(espera, (e) => e.code === 'STATUS_AGENTE_SEM_RESPOSTA');
});

test('mídia sem https não entra na fila', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  await assert.rejects(agent.postarEsperando({ type: 'image', mediaUrl: 'http://x/a.jpg' }), (e) => e.code === 'SOCIAL_STORY_MEDIA_UNAVAILABLE');
  assert.equal(pool.jobs.size, 0);
});

test('resultado de tarefa que não está pega não muda nada', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  await assert.rejects(agent.resultado({ id: 'x' }), /id inválido/);
  assert.deepEqual(await agent.resultado({ id: '00000000-0000-0000-0000-000000000000', ok: true }), { atualizado: false });
});

test('rotas do agente exigem a chave', async () => {
  const pool = fakePool(); const r = relogio();
  const agent = createStatusAgent({ pool, env, ...r });
  const rotas = {};
  agent.register({ get: (p, h) => { rotas['GET ' + p] = h; }, post: (p, h) => { rotas['POST ' + p] = h; } });
  assert.ok(rotas['GET /agent/monitor/status-wpp/fila']); assert.ok(rotas['POST /agent/monitor/status-wpp/resultado']);
  let code = 200; const reply = { code(c) { code = c; return this; }, send: (b) => b };
  await rotas['GET /agent/monitor/status-wpp/fila']({ headers: { 'x-agent-key': 'errada' } }, reply);
  assert.equal(code, 401);
  code = 200;
  assert.deepEqual(await rotas['GET /agent/monitor/status-wpp/fila']({ headers: { 'x-agent-key': 'k' } }, reply), { job: null });
  assert.equal(code, 200);
});

test('deploy: patch troca o envio do Story e registra as rotas uma vez só', () => {
  const { patch, ENVIO_ANTIGO, MARK } = require('../scripts/deploy-status-agente.cjs');
  const fonte = `registerMarketingCampaignRoutes(fastify, {\n  ${ENVIO_ANTIGO}\n});\n// combos-auto-v1: Cora dos Combos\nfoo();\n`;
  const out = patch(fonte);
  assert.ok(!out.includes(ENVIO_ANTIGO));
  assert.match(out, /escolherEnvio\(require\('\.\/services\/whatsappStatusAgent\.cjs'\)\.statusAgentDe\(pool\), sendWhatsAppStandaloneStoryMediaVps\)\(args\)/);
  assert.match(out, /statusAgentDe\(pool\)\.register\(fastify\);\n\/\/ combos-auto-v1/);
  assert.equal(patch(out), out, 'idempotente');
  assert.ok(out.includes(MARK));
  assert.throws(() => patch('nada aqui'), /âncora/);
  assert.throws(() => patch('// combos-auto-v1: Cora dos Combos\n'), /linha do envio/);
});

test('deploy-vps-server-only conhece a opção --status-agente-only', () => {
  const fs = require('fs'); const path = require('path');
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'deploy-vps-server-only.cjs'), 'utf8');
  assert.match(fonte, /process\.argv\.includes\('--status-agente-only'\)/);
  assert.match(fonte, /process\.argv\.includes\('--status-agente-check'\)/);
});
