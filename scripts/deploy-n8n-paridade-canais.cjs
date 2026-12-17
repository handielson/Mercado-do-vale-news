'use strict';

// Dry run by default. Publishes paridade-canais-v1 (17/12/2026): WhatsApp e Facebook/Instagram com as mesmas regras
// (áudio, imagem, textos com o nome do canal, lembrete de 10 min). Ver scripts/n8n-paridade-canais.cjs.
// Publicar ANTES da API (deploy-vps-server-only.cjs --meta-paridade-only): o n8n novo já aceita o áudio que a API nova manda.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('ssh2');
const { getVpsSshConfig } = require('../tmp-tests/vps-ssh-config.cjs');
const { patchWorkflow, NODES_ALTERADOS, REMOVIDOS } = require('./n8n-paridade-canais.cjs');
const { WORKFLOW_ID, MAIN, RUNNER, fingerprint, assertAligned, casSql, callRemote, waitFor } = require('./deploy-n8n-meta-attendance.cjs');

const connection = new Client();
const remote = request => callRemote(connection, request);
const scale = async (service, replicas) => {
  await remote({ mode: 'scale', service, replicas });
  await waitFor(async () => {
    const status = await remote({ mode: 'replicas', service });
    return status.desired === replicas && status.running === replicas;
  }, service);
};
const start = async () => {
  await scale(MAIN, 1);
  await waitFor(async () => (await remote({ mode: 'ready' })).status === 200, 'n8n health');
  await scale(RUNNER, 1);
};

async function main() {
  const apply = process.argv.slice(2).join(' ') === '--apply';
  assert.ok(process.argv.length === 2 || apply, 'Only --apply is supported');
  await new Promise((resolve, reject) => connection.once('ready', resolve).once('error', reject).connect(getVpsSshConfig()));
  let stopped = false, changed = false, before, after, backupPath = null;
  try {
    const snapshot = await remote({ mode: 'inspect' });
    assertAligned(snapshot);
    for (const service of [MAIN, RUNNER]) assert.equal(snapshot.services?.[service]?.replicas, 1);
    before = snapshot.workflow;
    after = patchWorkflow(before);
    const alreadyApplied = fingerprint(before) === fingerprint(after);
    const antes = new Map(before.nodes.map(node => [node.name, JSON.stringify(node)]));
    const changedNodes = after.nodes.filter(node => antes.get(node.name) !== JSON.stringify(node)).map(node => node.name);
    const removedNodes = before.nodes.filter(node => !after.nodes.some(n => n.name === node.name)).map(node => node.name);
    assert.deepEqual([...changedNodes].sort(), alreadyApplied ? [] : [...NODES_ALTERADOS].sort(), 'Unexpected workflow nodes changed');
    assert.deepEqual([...removedNodes].sort(), alreadyApplied ? [] : [...REMOVIDOS].sort(), 'Unexpected workflow nodes removed');
    for (const node of after.nodes) if (node.parameters?.jsCode) new Function('$', '$input', '$json', '$getWorkflowStaticData', '$execution', '$env', 'helpers', node.parameters.jsCode);
    if (alreadyApplied) {
      console.log(JSON.stringify({ workflowId: WORKFLOW_ID, fingerprint: fingerprint(before), alreadyApplied: true, applied: false }));
      return;
    }
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-n8n-paridade-canais-'));
    try {
      const beforeFile = path.join(temp, 'before.json');
      const candidateFile = path.join(temp, 'candidate.json');
      fs.writeFileSync(beforeFile, JSON.stringify(before), { mode: 0o600 });
      fs.writeFileSync(candidateFile, JSON.stringify(after), { mode: 0o600 });
      // o caso real tem de falhar no fluxo atual e passar no candidato
      const focused = (file) => spawnSync(process.execPath, ['--test', 'tmp-tests/n8n-paridade-canais.test.cjs'], {
        cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, MDV_N8N_SALES_SNAPSHOT: file },
      });
      assert.notEqual(focused(beforeFile).status, 0, 'O caso real já passava no fluxo atual');
      const focusedCandidate = focused(candidateFile);
      assert.equal(focusedCandidate.status, 0, `Focused workflow test failed: ${String(focusedCandidate.stderr || focusedCandidate.stdout).slice(0, 300)}`);
      const gate = spawnSync(process.execPath, ['scripts/n8n-sales-regression-gate.cjs', '--snapshot', candidateFile], {
        cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
      });
      assert.equal(gate.status, 0, `Commercial regression gate failed: ${String(gate.stderr || gate.stdout).slice(0, 300)}`);
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
    const summary = { workflowId: WORKFLOW_ID, before: fingerprint(before), after: fingerprint(after), activeVersionId: before.activeVersionId, changedNodes, tested: true };
    if (!apply) { console.log(JSON.stringify({ ...summary, applied: false, dryRun: true })); return; }
    await waitFor(async () => Number((await remote({ mode: 'inspect' })).running) === 0, 'Active executions');
    const backup = await remote({ mode: 'backup' });
    assert.equal(backup.encrypted, true, 'Encrypted backup required');
    backupPath = backup.backupPath;
    stopped = true;
    await scale(MAIN, 0);
    await scale(RUNNER, 0);
    const current = await remote({ mode: 'inspect' });
    assertAligned(current);
    assert.equal(fingerprint(current.workflow), summary.before, 'Workflow changed after validation');
    assert.equal(Number(current.running), 0, 'Execution still running');
    changed = true;
    await remote({ mode: 'sql', sql: casSql(snapshot, before, after) });
    await start();
    const published = await remote({ mode: 'inspect' });
    assertAligned(published);
    assert.equal(fingerprint(published.workflow), summary.after, 'Active workflow differs from candidate');
    stopped = false;
    console.log(JSON.stringify({ ...summary, applied: true, backupPath, entityHistoryAligned: true, servicesHealthy: true }));
  } catch (error) {
    const recoveryErrors = [];
    if (stopped) {
      for (const service of [MAIN, RUNNER]) try { await scale(service, 0); } catch { recoveryErrors.push(service); }
      if (changed) try {
        const current = await remote({ mode: 'inspect' });
        if (fingerprint(current.workflow) === fingerprint(after))
          await remote({ mode: 'sql', sql: casSql({ workflow: after, entity: { nodes: after.nodes, connections: after.connections } }, after, before, { rollback: true }) });
        else if (fingerprint(current.workflow) !== fingerprint(before)) throw Error('Concurrent change');
      } catch { recoveryErrors.push('workflow CAS'); }
      try { await start(); } catch { recoveryErrors.push('service recovery'); }
    }
    console.error(JSON.stringify({ error: String(error.message).split('\n')[0].slice(0, 180), backupPath, recoveryErrors }));
    process.exitCode = 1;
  } finally { connection.end(); }
}

main().catch(error => { console.error(String(error.message).split('\n')[0].slice(0, 180)); process.exitCode = 1; });
