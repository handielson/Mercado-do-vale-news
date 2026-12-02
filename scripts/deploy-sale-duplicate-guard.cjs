'use strict';
// sale-duplicate-guard-v1: trava de venda duplicada na API.
// - /sales/similar-recent (aviso de venda parecida no PDV, só leitura);
// - /sales/finalize-serialized marca a repetição da mesma chave com idempotent_replay;
// - /table-data/sales: mesmo id devolve a venda já criada (inclusive na corrida ER_DUP_ENTRY);
// - /table-data/sale_items(/bulk): aparelho de outra venda paga é recusado (409).
// Uso: node deploy-vps-server-only.cjs --sale-duplicate-guard-only   (ou --sale-duplicate-guard-check)
const MARK = 'sale-duplicate-guard-v1';
const GUARD = "require('./services/saleDuplicateGuard.cjs')";

const EDITS = [
  {
    name: 'rota de aviso',
    anchor: "fastify.post('/sales/finalize-serialized', { preHandler: requireSyncKeyOrAdmin }, async (req, reply) => {",
    place: (a) => `// ${MARK}: aviso de venda parecida recente (só leitura).\n${GUARD}.registerSaleDuplicateRoutes(fastify, { pool, preHandler: requireSyncKeyOrAdmin });\n\n${a}`,
  },
  {
    name: 'replay da venda com IMEI',
    anchor: '  return result.sale;\n});',
    place: () => `  // ${MARK}: mesma chave de novo devolve a venda já criada, marcada para o PDV não repetir efeitos.\n  return result.replay ? { ...result.sale, idempotent_replay: true } : result.sale;\n});`,
  },
  {
    name: 'insert individual',
    anchor: "  if (pk === 'id' && !insertBody.id) insertBody.id = crypto.randomUUID();\n",
    place: (a) => `${a}  // ${MARK}: mesma chave (id) devolve a venda já criada; aparelho de outra venda paga é recusado.\n  if (name === 'sales' || name === 'sale_items') {\n    const saleGuardResult = await ${GUARD}.guardTableInsert(pool, name, [insertBody]);\n    if (saleGuardResult) return reply.code(saleGuardResult.statusCode).send(saleGuardResult.body);\n  }\n`,
  },
  {
    name: 'corrida do insert',
    anchor: "  } else {\n    await pool.query(\n      `INSERT INTO \\`${name}\\` (${colList}) VALUES (${placeholders})`,\n      vals\n    );\n  }\n",
    place: () => "  } else {\n    try {\n      await pool.query(\n        `INSERT INTO \\`${name}\\` (${colList}) VALUES (${placeholders})`,\n        vals\n      );\n    } catch (insertError) {\n"
      + `      // ${MARK}: dois envios da mesma venda ao mesmo tempo: o segundo recebe a venda já criada.\n`
      + `      if (name !== 'sales' || insertError?.code !== 'ER_DUP_ENTRY') throw insertError;\n`
      + `      const saleGuardRace = await ${GUARD}.guardTableInsert(pool, name, [insertBody]);\n`
      + "      if (!saleGuardRace) throw insertError;\n      return reply.code(saleGuardRace.statusCode).send(saleGuardRace.body);\n    }\n  }\n",
  },
  {
    name: 'insert em massa',
    anchor: "    if (pk === 'id' && !next.id) next.id = crypto.randomUUID();\n    return next;\n  });\n",
    place: (a) => `${a}  // ${MARK}: venda repetida ou aparelho de outra venda paga não entram pelo insert em massa.\n  if (name === 'sales' || name === 'sale_items') {\n    const saleGuardResult = await ${GUARD}.guardTableInsert(pool, name, insertRows, { bulk: true });\n    if (saleGuardResult) return reply.code(saleGuardResult.statusCode).send(saleGuardResult.body);\n  }\n`,
  },
];

function patch(source) {
  const next = String(source).replace(/\r\n/g, '\n');
  if (next.includes(MARK)) return next;
  let out = next;
  for (const edit of EDITS) {
    const n = out.split(edit.anchor).length - 1;
    if (n !== 1) throw Error(`${MARK}: âncora "${edit.name}" encontrada ${n} vezes`);
    out = out.replace(edit.anchor, () => edit.place(edit.anchor));
  }
  return out;
}

function deploy(ctx) {
  return require('./deploy-openai-finance.cjs').deploy({
    ...ctx,
    patchSource: patch,
    moduleFiles: ['services/saleDuplicateGuard.cjs', 'services/serializedSaleFinalization.cjs'],
    backupSlug: 'sale-duplicate-guard',
  });
}

module.exports = { patch, deploy, MARK };
