// payjoy-link-own-message-v1: teste com ENTRADA REAL — "Pagamento - Politica" da execução 79422 (04/12 17:03, cliente respondeu "Ss"
// ao "Quer que eu envie o link?"), com o mesmo nó antes e depois do patch. Exige MDV_N8N_SALES_SNAPSHOT (fluxo antes do patch) e
// MDV_N8N_EXEC_PAYJOY_LINK (runData reduzido, JSON local).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { runNode } = require('./n8n-run-node.cjs');
const m = require('../scripts/n8n-payjoy-link-own-message.cjs');
const { MDV_N8N_SALES_SNAPSHOT: snapshot, MDV_N8N_EXEC_PAYJOY_LINK: execFile } = process.env;
const skip = !(snapshot && execFile) && 'sem snapshot/execução real';

test('79422 "Ss": antes o link vinha junto do texto; depois sai numa mensagem só dele, inteiro', { skip }, () => {
  const before = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
  const after = m.patchWorkflow(before);
  const rd = JSON.parse(fs.readFileSync(execFile, 'utf8')).runData;
  const real = rd[m.PAGAMENTO][0].data.main[0][0].json.output;
  const jid = rd['Controle Bot - Aplicar Controle'][0].data.main[0][0].json.remoteJid;
  // estado da conversa naquela hora: o robô tinha oferecido o link ("Quer que eu envie o link...?")
  const store = () => ({ payjoyByJid: { [jid]: { status: 'awaiting_link_confirmation', updatedAt: rd[m.PAGAMENTO][0].startTime - 60000 } } });
  const old = runNode(before, m.PAGAMENTO, rd, { store: store() })[0].output;
  // a resposta real (antes do v1.2.963) só tinha a frase da outra loja a mais
  assert.equal(old.split('|||')[0], real.split('|||')[0], 'o nó antigo reproduz a 1ª mensagem real');
  assert.match(old, /👇\|\|https:\/\/www\.payjoy\.com\//);
  const out = runNode(after, m.PAGAMENTO, rd, { store: store() })[0].output;
  const msgs = out.split('|||');
  const at = msgs.findIndex((x) => /^https:\/\/www\.payjoy\.com\//.test(x));
  assert.ok(at > 0, out);
  assert.match(msgs[at], /^https:\/\/www\.payjoy\.com\/br\/pfsh-valueprop\?\S+$/);
  assert.match(msgs[at - 1], /^Claro! 😊.*pelo link abaixo: 👇$/);
  assert.equal(out.replace('👇|||https', '👇||https'), old, 'só muda a separação do link');
  assert.deepEqual(m.patchWorkflow(after), after);
});
