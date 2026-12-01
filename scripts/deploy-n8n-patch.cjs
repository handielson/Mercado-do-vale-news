'use strict';

// Deploy genérico de um patch idempotente do fluxo do robô (mesmo processo do deploy-n8n-photo-video-once.cjs).
// Uso: node scripts/deploy-n8n-patch.cjs --patch scripts/<modulo>.cjs --test tmp-tests/<focado>.test.cjs [--apply]
// Dry run por padrão. O teste focado não pode ser pulado (as variáveis de execução real que ele exige precisam estar definidas).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { Client } = require('ssh2');
const { getVpsSshConfig } = require('../tmp-tests/vps-ssh-config.cjs');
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
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const apply = args.includes('--apply');
  const patchFile = opt('--patch'), testFile = opt('--test');
  assert.ok(patchFile && testFile && args.length === (apply ? 5 : 4), 'Uso: --patch <modulo> --test <teste> [--apply]');
  const { patchWorkflow, NODES } = require(path.resolve(__dirname, '..', patchFile));
  await new Promise((resolve, reject) => connection.once('ready', resolve).once('error', reject).connect(getVpsSshConfig()));
  let stopped = false, changed = false, before, after, backupPath = null;
  try {
    const snapshot = await remote({ mode: 'inspect' });
    assertAligned(snapshot);
    for (const service of [MAIN, RUNNER]) assert.equal(snapshot.services?.[service]?.replicas, 1);
    before = snapshot.workflow;
    after = patchWorkflow(before);
    assert.deepEqual(after.connections, before.connections, 'Workflow graph changed');
    const changedNodes = after.nodes.filter((node, index) => JSON.stringify(node) !== JSON.stringify(before.nodes[index])).map(node => node.name);
    const alreadyApplied = fingerprint(before) === fingerprint(after);
    assert.deepEqual([...changedNodes].sort(), alreadyApplied ? [] : [...NODES].sort(), 'Unexpected workflow nodes changed');
    for (const name of NODES) { const node = after.nodes.find(item => item.name === name); assert.ok(node, `Missing node ${name}`); if (node.type === "n8n-nodes-base.code") assert.equal(typeof node.parameters.jsCode, "string"); }
    if (alreadyApplied) {
      console.log(JSON.stringify({ workflowId: WORKFLOW_ID, fingerprint: fingerprint(before), alreadyApplied: true, applied: false }));
      return;
    }
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mdv-n8n-photo-video-once-'));
    try {
      const beforeFile = path.join(temp, 'before.json');
      const candidateFile = path.join(temp, 'candidate.json');
      fs.writeFileSync(beforeFile, JSON.stringify(before), { mode: 0o600 });
      fs.writeFileSync(candidateFile, JSON.stringify(after), { mode: 0o600 });
      const focused = spawnSync(process.execPath, ['--test', testFile], {
        cwd: path.join(__dirname, '..'), encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
        env: { ...process.env, MDV_N8N_SALES_SNAPSHOT: beforeFile },
      });
      assert.equal(focused.status, 0, `Focused workflow test failed: ${String(focused.stdout || focused.stderr).match(/not ok .*/g)?.join(' | ') || 'see output'}`);
      assert.match(String(focused.stdout), /# skipped 0/, 'Teste focado pulado: defina as variáveis de execução real');
      assert.doesNotMatch(String(focused.stdout), /# pass 0\b/, 'Teste focado sem casos');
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
          await remote({ mode: 'sql', sql: casSql({ workflow: after, entity: { nodes: after.nodes, connections: after.connections } }, after, before) });
        else if (fingerprint(current.workflow) !== fingerprint(before)) throw Error('Concurrent change');
      } catch { recoveryErrors.push('workflow CAS'); }
      try { await start(); } catch { recoveryErrors.push('service recovery'); }
    }
    console.error(JSON.stringify({ error: String(error.message).split('\n')[0].slice(0, 180), backupPath, recoveryErrors }));
    process.exitCode = 1;
  } finally { connection.end(); }
}

main().catch(error => { console.error(String(error.message).split('\n')[0].slice(0, 180)); process.exitCode = 1; });
