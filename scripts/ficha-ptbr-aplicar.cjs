'use strict';
// ficha-ptbr-v1 (07/12/2026): traduz para pt-BR os textos em inglês da ficha já gravada (products.specs e
// models.template_values) com o dicionário determinístico services/fichaPtBr.cjs. Só essas duas colunas;
// nome, SKU, preço, estoque, EAN, cor, Bling e marketplaces não são tocados; updated_at fica como estava
// (não dispara sincronização com marketplace/Bling).
// Roda na VPS:
//   node ficha-ptbr-aplicar.cjs                  -> simulação (nada grava)
//   node ficha-ptbr-aplicar.cjs --apply          -> backup das linhas tocadas em /var/www/mdv-api/backups/ficha-ptbr-<ts>.json + grava
//   node ficha-ptbr-aplicar.cjs --undo <backup>  -> volta o valor antigo (só onde a ficha ainda está igual à traduzida)
const path = require('node:path');
const fs = require('node:fs');
const API = process.env.MDV_API_DIR || '/var/www/mdv-api';
require(path.join(API, 'node_modules/dotenv')).config({ path: path.join(API, '.env'), quiet: true });
const mysql = require(path.join(API, 'node_modules/mysql2/promise'));
const dicPath = [process.env.FICHA_PTBR_DIC, path.join(__dirname, '../services/fichaPtBr.cjs'), path.join(API, 'services/fichaPtBr.cjs')].find((p) => p && fs.existsSync(p));
const { traduzirFichaPtBr } = require(dicPath);

const ALVOS = [
  { tabela: 'products', coluna: 'specs' },
  { tabela: 'models', coluna: 'template_values' },
];
const parse = (v) => { if (v == null) return null; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const undoIdx = args.indexOf('--undo');
  const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  try {
    if (undoIdx >= 0) {
      const backup = JSON.parse(fs.readFileSync(args[undoIdx + 1], 'utf8'));
      let voltou = 0; const pulou = [];
      await db.beginTransaction();
      for (const r of backup.linhas) {
        const alvo = ALVOS.find((a) => a.tabela === r.tabela && a.coluna === r.coluna);
        if (!alvo) throw Error('linha de backup inválida');
        const [[atual]] = await db.query(`SELECT ${alvo.coluna} AS v FROM ${alvo.tabela} WHERE id=? FOR UPDATE`, [r.id]);
        if (!atual || !igual(parse(atual.v), r.depois)) { pulou.push(r.id); continue; }
        await db.query(`UPDATE ${alvo.tabela} SET ${alvo.coluna}=?, updated_at=updated_at WHERE id=?`, [JSON.stringify(r.antes), r.id]);
        voltou++;
      }
      await db.commit();
      console.log(JSON.stringify({ undo: true, voltou, pulou_porque_mudou_depois: pulou }));
      return;
    }
    const linhas = [];
    for (const alvo of ALVOS) {
      const [rows] = await db.query(`SELECT id, ${alvo.coluna} AS v FROM ${alvo.tabela}`);
      for (const row of rows) {
        const antes = parse(row.v);
        if (!antes || typeof antes !== 'object' || Array.isArray(antes)) continue;
        const depois = traduzirFichaPtBr(antes);
        if (depois === antes) continue;
        const campos = Object.keys(depois).filter((k) => depois[k] !== antes[k]);
        linhas.push({ tabela: alvo.tabela, coluna: alvo.coluna, id: row.id, campos, antes, depois });
      }
    }
    const resumo = { produtos: linhas.filter((l) => l.tabela === 'products').length, modelos: linhas.filter((l) => l.tabela === 'models').length,
      campos: linhas.reduce((n, l) => n + l.campos.length, 0) };
    if (!apply) { console.log(JSON.stringify({ simulacao: true, ...resumo })); return; }
    const arquivo = path.join(API, 'backups', `ficha-ptbr-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(arquivo, JSON.stringify({ marca: 'ficha-ptbr-v1', criado_em: new Date().toISOString(),
      desfazer: `node ficha-ptbr-aplicar.cjs --undo ${arquivo}`, ...resumo, linhas }, null, 1));
    let gravou = 0;
    await db.beginTransaction();
    for (const l of linhas) {
      const [[atual]] = await db.query(`SELECT ${l.coluna} AS v FROM ${l.tabela} WHERE id=? FOR UPDATE`, [l.id]);
      if (!atual || !igual(parse(atual.v), l.antes)) continue; // mudou no meio: não mexe
      await db.query(`UPDATE ${l.tabela} SET ${l.coluna}=?, updated_at=updated_at WHERE id=?`, [JSON.stringify(l.depois), l.id]);
      gravou++;
    }
    await db.commit();
    console.log(JSON.stringify({ aplicado: true, ...resumo, gravou, backup: arquivo }));
  } catch (e) {
    try { await db.rollback(); } catch {}
    throw e;
  } finally { await db.end(); }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
