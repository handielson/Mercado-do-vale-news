// roda "Vendas - Verificar Pos Lista" com a entrada real de uma execução
const fs = require('fs');
const parse = require('./n8n-flatted-parse.cjs');
module.exports = async function runPosLista(workflow, execFile, opts = {}) {
  const ex = parse(fs.readFileSync(execFile, 'utf8'));
  const rd = ex.resultData.runData; if (opts.mutate) opts.mutate(rd);
  const node = workflow.nodes.find((n) => n.name === 'Vendas - Verificar Pos Lista');
  const out = (name) => rd[name]?.[0]?.data?.main?.[0] || [];
  const prev = rd['Vendas - Verificar Pos Lista'][0].source[0].previousNode;
  const input = out(prev);
  const $ = (name) => ({ first: () => out(name)[0] || { json: {} }, all: () => out(name), item: out(name)[0], isExecuted: Boolean(rd[name]) });
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const staticData = opts.staticData || {};
  const ctl = out('Controle Bot - Aplicar Controle')[0]?.json?.n8nBotControl?.conversation_state || {};
  const jid = out('Parse Classificacao')[0]?.json?.remoteJid;
  if (ctl.salesPostList && jid) { const st = JSON.parse(JSON.stringify(ctl.salesPostList));  staticData.salesPostList = { [jid]: st }; }
  const helpers = opts.helpers || { httpRequest: async (o) => { const r = await fetch(o.url + (o.qs ? '?' + new URLSearchParams(o.qs) : ''), { method: o.method || 'GET', headers: o.headers, body: o.body && typeof o.body !== 'string' ? JSON.stringify(o.body) : o.body });
    const txt = o.method === 'HEAD' ? '' : await r.text(); let body = txt; try { body = JSON.parse(txt); } catch {}
    if (!r.ok && !o.ignoreHttpStatusErrors) { const e = new Error('HTTP ' + r.status); e.httpCode = r.status; throw e; }
    return o.returnFullResponse ? { statusCode: r.status, headers: Object.fromEntries(r.headers), body } : body; } };
  const t0 = rd['Vendas - Verificar Pos Lista'][0].startTime; const realNow = Date.now; Date.now = () => t0 + (realNow() - started); const started = realNow();
  const fn = new AsyncFunction('$input', '$', '$json', '$getWorkflowStaticData', '$runIndex', 'helpers', '$items', '$node', '$workflow', node.parameters.jsCode);
  try { return await fn({ all: () => input, first: () => input[0], item: input[0] }, $, input[0].json, () => staticData, 0, helpers, () => input, {}, { id: workflow.id }); } finally { Date.now = realNow; }
};
