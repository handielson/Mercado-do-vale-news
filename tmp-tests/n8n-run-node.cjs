// Roda um nó Code do fluxo com a entrada real de uma execução (modelo: n8n-run-pos-lista.cjs).
// runNode(workflow, nome, runData, { json, nodes, store, now }) → itens json. runData = parse(execution_data).resultData.runData.
const out = (rd, name) => rd[name]?.[0]?.data?.main?.[0] || [];
function runNode(workflow, name, rd, opts = {}) {
  const node = workflow.nodes.find((n) => n.name === name);
  if (!node) throw new Error('nó ausente: ' + name);
  const nodes = opts.nodes || {};
  const $ = (n) => ({ first: () => (n in nodes ? { json: nodes[n] } : (out(rd, n)[0] || (() => { throw new Error('nó não executado: ' + n); })())),
    all: () => (n in nodes ? [{ json: nodes[n] }] : out(rd, n)), isExecuted: n in nodes || Boolean(rd[n]) });
  const src = rd[name]?.[0]?.source?.[0] || {};
  const prevItems = (rd[src.previousNode]?.[src.previousNodeRun || 0]?.data?.main?.[src.previousNodeOutput || 0] || []).map((item) => item.json);
  const json = opts.json || prevItems[0] || {};
  const allJson = opts.json ? [opts.json] : (prevItems.length ? prevItems : [json]);
  const store = opts.store || {};
  const realNow = Date.now;
  const t0 = opts.now || rd[name]?.[0]?.startTime;
  if (t0) { const started = realNow(); Date.now = () => t0 + (realNow() - started); }
  try {
    const fn = new Function('$', '$json', '$getWorkflowStaticData', '$execution', '$input', node.parameters.jsCode);
    const res = fn($, json, () => store, { id: '1' }, { first: () => ({ json }), all: () => allJson.map((item) => ({ json: item })), item: { json } });
    return (Array.isArray(res) ? res : []).map((i) => i.json);
  } finally { Date.now = realNow; }
}
module.exports = { runNode, out };
