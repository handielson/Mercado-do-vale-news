'use strict';
// texto-curto-v1 (03/12/2026): regra do dono para os avisos dos agentes no WhatsApp — "evite redações, use quebras de linhas".
// Uma ideia por linha, frases curtas. O conferente (emendadas) reprova linha com mais de uma frase ou comprida demais.
const test = require('node:test');
const assert = require('node:assert/strict');
const { frases, linhas, emendadas } = require('../services/agentText.cjs');

test('conferente reprova parágrafo longo e aceita uma ideia por linha', () => {
  const redacao = '📝 Anotei o pedido #1 porque você escreveu "x" na fila do painel, status novo. Também vai como proposta para o Antônio Aplicador. Quem faz é o coordenador; eu não mexo em código.';
  assert.equal(emendadas(redacao).length, 1, 'parágrafo com várias frases é reprovado');
  assert.equal(emendadas('a'.repeat(240)).length, 1, 'linha comprida demais é reprovada');
  assert.deepEqual(emendadas('📝 Anotei o pedido #1.\nPorque você escreveu "isso. Está errado".\n• Setor: estoque.\n\n🔗 https://x.com/a.b. C'), [], 'aspas e link não contam');
  assert.deepEqual(frases('Não refazer a baixa local: o saldo segue o Bling. Conferir a saída no Bling.'), ['Não refazer a baixa local: o saldo segue o Bling.', 'Conferir a saída no Bling.']);
  assert.deepEqual(linhas('❗ ', 'Um. Dois.'), ['❗ Um.', '   Dois.']);
  assert.deepEqual(frases('Garantia de "90 dias. Sim" ok.'), ['Garantia de "90 dias. Sim" ok.'], 'não corta dentro de aspas');
});

test('Miguel do Mercado: primeira mensagem, novidades e resumo do dia sem frase emendada', () => {
  const core = require('../services/marketplaceStockCheckCore.cjs');
  const tipos = Object.keys(core.TYPES);
  const summary = { total: 3, por_tipo: { [tipos[0]]: 2, [tipos[1]]: 1 }, por_canal: { 'Shopee MV': 2, 'Mercado Livre': 1 }, conferidos: { total: 120, por_canal: { 'Shopee MV': 80, 'Mercado Livre': 40 } } };
  const novos = [{ type: tipos[0], diz: 'Shopee MV · Capa X: anúncio acima do estoque. Conferir já', prova: { publicado: 5, real: 1 } }];
  for (const msg of [core.firstMessage(summary), core.newsMessage(novos), core.dailyMessage(summary, { novos: 1, resolvidos: 2 })]) {
    assert.deepEqual(emendadas(msg), [], msg);
  }
  // marketplace-stock-autofix-v1: com a correção automática ligada, o Miguel acerta o que tem número certo e propõe o resto.
  assert.match(core.firstMessage(summary), /• Acerto sozinho o que tem número certo\.\n• O resto eu proponho\./);
  assert.match(core.dailyMessage(summary, { novos: 1, resolvidos: 2 }), /🆕 Novos hoje: \*1\*\n✅ Resolvidos hoje: \*2\*/);
});

test('Estela do Estoque: venda com problema traz cada frase da proposta numa linha', () => {
  const core = require('../services/stockAuditCore.cjs');
  const { summaryMessage } = require('../services/stockAuditServer.cjs');
  const msg = core.saleCheckMessage({ quando: '2026-12-03T12:00:00Z', canal: 'pdv', ref: 'V1', label: 'PDV' }, { status: 'problema', linhas: ['📦 1x Capa'],
    problemas: ['Sem aviso de saída do Bling. O aviso pode ter se perdido.'],
    propostas: ['Não refazer a baixa local: o saldo local segue o Bling. Conferir a saída no Bling e fechar pela conferência Bling.'] }, { link: 'https://x' });
  assert.deepEqual(emendadas(msg), [], msg);
  assert.match(msg, /🛠️ Não refazer a baixa local: o saldo local segue o Bling\.\n   Conferir a saída no Bling/);
  assert.deepEqual(emendadas(summaryMessage({ summary: { total: 2, por_tipo: {} }, novos: 1 })), []);
});

test('propostas aplicadas e etiqueta: motivo de fora quebrado em linhas', () => {
  const { mensagemResultado } = require('../services/stockProposalsCore.cjs');
  const { printMessage } = require('../services/marketplaceSalesGroup.cjs');
  const p = { agente: 'estela', resumo: 'Capa X com saldo errado. Bling diz 2', acao: { texto: 'Baixar 1 no Bling' } };
  const falhou = mensagemResultado(p, { ok: false, erro: 'Bling recusou. Token vencido', aprovacao: { admin: { nome: 'Dono' }, aprovado_em: '2026-12-03T12:00:00Z' } });
  assert.deepEqual(emendadas(falhou), [], falhou);
  assert.match(falhou, /Nada foi repetido\.\nVeja no painel do servidor \(aba Aprovar\)\./);
  const etiqueta = printMessage({ ok: false, label: 'Shopee MV', order: '123', reason: 'Pedido sem etiqueta. Tente de novo em 5 min', instructions: 'Abra a Shopee. Gere a etiqueta' });
  assert.deepEqual(emendadas(etiqueta), [], etiqueta);
});

test('deploy: só módulos, agentText junto, e todo módulo que usa agentText está na lista', () => {
  const fs = require('node:fs'); const path = require('node:path');
  const { patch, MODULES } = require('../scripts/deploy-texto-curto.cjs');
  const src = 'x clara-comandos-v1 stock-auditor-v1 marketplace-sales-group-v1 stock-proposals-v1 marketplace-stock-check-v1';
  assert.equal(patch(src), src, 'server.js não muda');
  assert.throws(() => patch('nada'), /falta/);
  assert.ok(MODULES.includes('services/agentText.cjs'));
  const usam = fs.readdirSync(path.join(__dirname, '..', 'services')).filter((f) => f.endsWith('.cjs') && f !== 'agentText.cjs')
    .filter((f) => fs.readFileSync(path.join(__dirname, '..', 'services', f), 'utf8').includes("agentText.cjs')"));
  // shopee-token-keeper-v1: módulo com deploy próprio que já sobe o agentText junto.
  // vitor-verificacao-v1: o vitorGate sobe pelo deploy do Vítor, que também leva o agentText.
  const proprios = [require('../scripts/deploy-shopee-tokens.cjs').MODULES, require('../scripts/deploy-vitor-verificacao.cjs').MODULES].filter((m) => m.includes('services/agentText.cjs')).flat();
  for (const f of usam) assert.ok(MODULES.includes(`services/${f}`) || proprios.includes(`services/${f}`), `${f} usa agentText e precisa subir junto`);
});
