'use strict';
// fix-554-v1: teste focado do deploy (scripts/deploy-n8n-patch.cjs roda com MDV_N8N_SALES_SNAPSHOT = fluxo ATUAL).
// Aplica o patch no fluxo atual e roda o teste da correção (tmp-tests/n8n-fix-554.test.cjs) no candidato: tem que passar.
// No fluxo atual, sem o patch, o teste da correção tem que falhar (prova que ele pega o erro).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { patchWorkflow, MARK } = require('../scripts/n8n-fix-554.cjs');

const snapshot = process.env.MDV_N8N_SALES_SNAPSHOT;
// sem NODE_TEST_CONTEXT: senão o node --test de dentro responde para este teste e sai sempre com 0
const envFilho = (arquivo) => { const e = { ...process.env, MDV_N8N_SALES_SNAPSHOT: arquivo }; delete e.NODE_TEST_CONTEXT; return e; };
const rodar = (arquivo) => spawnSync(process.execPath, ['--test', path.join(__dirname, 'n8n-fix-554.test.cjs')], {
  encoding: 'utf8', env: envFilho(arquivo), maxBuffer: 16 * 1024 * 1024 });

test('#554: no fluxo atual o teste falha; com o patch passa (parcelas quinzenais da PayJoy)', { skip: !snapshot && 'sem snapshot do n8n' }, () => {
  const atual = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const cand = patchWorkflow(atual);
  assert.ok(JSON.stringify(cand).includes(MARK));
  assert.deepEqual(patchWorkflow(cand), cand, 'idempotente');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fix554-'));
  try {
    const f = path.join(dir, 'cand.json');
    fs.writeFileSync(f, JSON.stringify(cand), { mode: 0o600 });
    const c = rodar(f);
    assert.equal(c.status, 0, String(c.stdout).match(/not ok .*/g)?.join(' | ') || 'falhou');
    if (!JSON.stringify(atual).includes(MARK)) assert.notEqual(rodar(snapshot).status, 0, 'o teste não pega o erro no fluxo atual');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
