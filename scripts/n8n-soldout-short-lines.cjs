'use strict';
// Junta soldout-wording-v1 e short-lines-v1 (regras do dono de 03/12 13:04–13:06) num só deploy do fluxo do robô.
const soldout = require('./n8n-soldout-wording.cjs');
const shortLines = require('./n8n-short-lines.cjs');
const NODES = [...new Set([...soldout.NODES, ...shortLines.NODES])];
const patchWorkflow = (workflow) => shortLines.patchWorkflow(soldout.patchWorkflow(workflow));
module.exports = { MARK: soldout.MARK + '+' + shortLines.MARK, NODES, patchWorkflow };
