'use strict';
// kits-auto-v1 (08/12/2026): SIMULAÇÃO dos kits automáticos. Só lê (banco + taxas do ML); não cria produto, não publica.
// Uso (na VPS, em /var/www/mdv-api): node scripts/kits-simulacao.cjs /tmp/kits-simulacao.csv [--sem-ml] [--escada=2:5,3:7,5:10,10:15]
// Saída: CSV com ";" e vírgula decimal (abre direto no Excel em português), uma linha por produto × tamanho × canal,
// mais as linhas "não compensa" (com o motivo) e um resumo no terminal.
const path = require('node:path');
const fs = require('node:fs');
const raiz = path.resolve(__dirname, '..');
require(path.join(raiz, 'node_modules/dotenv')).config({ path: path.join(raiz, '.env'), quiet: true });
const mysql = require(path.join(raiz, 'node_modules/mysql2/promise'));
const { createKitAuto } = require(path.join(raiz, 'services/kitAutoServer.cjs'));
const { createInsumosEnvio } = require(path.join(raiz, 'services/insumosEnvio.cjs'));
const { createAgentMlDraft } = require(path.join(raiz, 'services/agentMercadoLivreDraft.cjs'));
const { CANAIS } = require(path.join(raiz, 'services/kitAutoCore.cjs'));

const brl = (c) => (c == null ? '' : (Number(c) / 100).toFixed(2).replace('.', ','));
const pct = (v) => (v == null ? '' : String(v).replace('.', ','));
const cel = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

async function main() {
  const saida = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '/tmp/kits-simulacao.csv';
  const semMl = process.argv.includes('--sem-ml');
  const escada = (process.argv.find((a) => a.startsWith('--escada=')) || '').slice(9) || undefined;
  const pool = mysql.createPool({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME, connectionLimit: 3 });
  const request = async (resource, options = {}) => {
    const { mlRequest } = require(path.join(raiz, 'services/mercadoLivreServer.cjs'));
    const r = await mlRequest(pool, resource, { ...options, signal: AbortSignal.timeout(20000) });
    return r.status === 204 ? null : r.json();
  };
  const insumos = createInsumosEnvio({ pool, logger: console, tickMs: 0 });
  const mlDraft = semMl ? null : createAgentMlDraft({ pool, request });
  const kits = createKitAuto({ pool, mlDraft, insumos });
  const r = await kits.sugestoes({ limite: 0, escada, ml: !semMl });
  const cab = ['situacao', 'produto', 'sku', 'categoria', 'estoque', 'prejuizos_90d', 'kit_n', 'kits_possiveis', 'canal', 'preco_avulso', 'custo_unidade',
    'preco_kit', 'preco_unidade_kit', 'desconto_escada_pct', 'desconto_real_pct', 'limitado_pela_margem', 'lucro_kit', 'margem_kit_pct_sobre_custo',
    'lucro_unidade_kit', 'lucro_unidade_avulsa', 'ganho_kit_vs_N_avulsas', 'comissao', 'taxa_fixa', 'frete_vendedor', 'frete_estimado', 'imposto', 'envio', 'caixa_kit', 'aviso', 'motivo'];
  const linhas = [cab.join(';')];
  const resumo = { produtos: 0, kits: 0, porTamanho: {}, naoCompensa: 0 };
  for (const it of r.itens) {
    resumo.produtos++;
    for (const k of it.kits) {
      resumo.kits++; resumo.porTamanho[k.n] = (resumo.porTamanho[k.n] || 0) + 1;
      for (const [canal, x] of Object.entries(k.canais)) {
        if (!x) { linhas.push([`não fecha em ${CANAIS[canal]}`, it.nome, it.sku, it.categoriaMdv, it.estoque, it.prejuizos, k.n, k.estoqueKits, CANAIS[canal], brl(it.precoAvulsoCents), brl(it.custoCents), '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ((it.naoCompensa[canal] || []).find((m) => m.n === k.n || m.n == null) || {}).motivo || (canal.startsWith('ml_') && it.ml?.erro ? `ML: ${it.ml.erro}` : '')].map(cel).join(';')); continue; }
        linhas.push([canal === it.base ? 'CRIA (proposta)' : 'informação', it.nome, it.sku, it.categoriaMdv, it.estoque, it.prejuizos, k.n, k.estoqueKits, CANAIS[canal], brl(it.precoAvulsoCents), brl(it.custoCents),
          brl(x.precoCents), brl(x.unidade.precoCents), pct(x.descontoEscadaPct), pct(x.descontoRealPct), x.limitadoPelaMargem ? 'sim' : 'não', brl(x.lucroCents), pct(x.margemPct),
          brl(x.vsAvulsa.lucroUnitKitCents), brl(x.vsAvulsa.lucroUnitAvulsaCents), brl(x.vsAvulsa.ganhoKitCents), brl(x.comissaoCents), brl(x.fixaCents), brl(x.freteCents), x.freteEstimado ? 'sim' : '',
          brl(x.impostoCents), brl(x.envioCents), k.envio?.caixa || '', k.envio?.aviso || '', ''].map(cel).join(';'));
      }
    }
  }
  for (const it of r.naoCompensa) {
    resumo.naoCompensa++;
    const motivos = [...new Set(Object.entries(it.naoCompensa).flatMap(([canal, l]) => l.map((m) => `${CANAIS[canal]}${m.n ? ` kit ${m.n}` : ''}: ${m.motivo}${m.margemSemDescontoPct != null ? ` (sem desconto: ${pct(m.margemSemDescontoPct)}%)` : ''}`)))].join(' | ');
    linhas.push(['NÃO COMPENSA', it.nome, it.sku, it.categoriaMdv, it.estoque, it.prejuizos, '', '', '', brl(it.precoAvulsoCents), brl(it.custoCents), '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', it.ml?.erro ? `ML: ${it.ml.erro}` : '', motivos].map(cel).join(';'));
  }
  fs.writeFileSync(saida, `﻿${linhas.join('\r\n')}\r\n`);
  console.log(JSON.stringify({ saida, ...resumo, candidatos: r.total, fora: r.fora, imposto: r.insumos, escada: r.config.escada, margemMinima: r.config.margemMinima }));
  await pool.end();
}
main().catch((e) => { console.error('ERRO', e?.message || e); process.exit(1); });
