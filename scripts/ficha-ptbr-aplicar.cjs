'use strict';
// ficha-ptbr-v1 (07/12/2026): traduz para pt-BR os textos em inglês já gravados, com o dicionário determinístico
// services/fichaPtBr.cjs. Nome, SKU, preço, estoque, EAN, cor, Bling e marketplaces não são tocados; updated_at fica
// como estava (não dispara sincronização com marketplace/Bling).
// Roda na VPS (em /var/www/mdv-api):
//   node scripts/ficha-ptbr-aplicar.cjs [modo]                 -> simulação (nada grava)
//   node scripts/ficha-ptbr-aplicar.cjs [modo] --apply         -> backup das linhas tocadas em backups/ficha-ptbr[-modo]-<ts>.json + grava
//   node scripts/ficha-ptbr-aplicar.cjs --undo <backup.json>   -> volta o valor antigo (só onde ainda está igual ao gravado)
// Modos:
//   (nenhum)     ficha: products.specs e models.template_values (dicionário inteiro)
//   --descricao  ficha-ptbr-descricao-v1: descrição longa (products.description, models.description), só Type-C -> Tipo-C
//   --slot-gpu   cadastro errado: nome de GPU no campo "Slot para cartão" (celular_slot_para_cartao) fica vazio
const path = require('node:path');
const fs = require('node:fs');
const API = process.env.MDV_API_DIR || '/var/www/mdv-api';
require(path.join(API, 'node_modules/dotenv')).config({ path: path.join(API, '.env'), quiet: true });
const mysql = require(path.join(API, 'node_modules/mysql2/promise'));
const dicPath = [process.env.FICHA_PTBR_DIC, path.join(__dirname, '../services/fichaPtBr.cjs'), path.join(API, 'services/fichaPtBr.cjs')].find((p) => p && fs.existsSync(p));
const dic = require(dicPath);

const parse = (v) => { if (v == null) return null; if (typeof v === 'object') return v; try { return JSON.parse(v); } catch { return null; } };
const RE_GPU = /^\s*(?:ARM\s+)?(?:Mali|Adreno|PowerVR|IMG)\b/i;

const MODOS = {
  ficha: {
    alvos: [{ tabela: 'products', coluna: 'specs', tipo: 'json' }, { tabela: 'models', coluna: 'template_values', tipo: 'json' }],
    converter: (antes) => {
      if (!antes || typeof antes !== 'object' || Array.isArray(antes)) return null;
      const depois = dic.traduzirFichaPtBr(antes);
      return depois === antes ? null : { depois };
    },
  },
  descricao: {
    alvos: [{ tabela: 'products', coluna: 'description', tipo: 'texto' }, { tabela: 'models', coluna: 'description', tipo: 'texto' }],
    converter: (antes) => {
      if (typeof antes !== 'string' || !antes) return null;
      const r = dic.traduzirDescricaoDetalhe(antes);
      return { depois: r.texto, trocas: r.trocas, pulados: r.pulados };
    },
  },
  'slot-gpu': {
    alvos: [{ tabela: 'products', coluna: 'specs', tipo: 'json' }, { tabela: 'models', coluna: 'template_values', tipo: 'json' }],
    converter: (antes) => {
      if (!antes || typeof antes !== 'object' || Array.isArray(antes)) return null;
      const slot = antes.celular_slot_para_cartao;
      if (typeof slot !== 'string' || !RE_GPU.test(slot)) return null;
      return { depois: { ...antes, celular_slot_para_cartao: '' } };
    },
  },
};

const ler = (tipo, v) => (tipo === 'json' ? parse(v) : (v == null ? null : String(v)));
const escrever = (tipo, v) => (tipo === 'json' ? JSON.stringify(v) : v);
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const undoIdx = args.indexOf('--undo');
  const modo = args.includes('--descricao') ? 'descricao' : args.includes('--slot-gpu') ? 'slot-gpu' : 'ficha';
  const db = await mysql.createConnection({ host: process.env.DB_HOST, user: process.env.DB_USER, password: process.env.DB_PASS, database: process.env.DB_NAME });
  try {
    if (undoIdx >= 0) {
      const backup = JSON.parse(fs.readFileSync(args[undoIdx + 1], 'utf8'));
      const todos = Object.values(MODOS).flatMap((m) => m.alvos);
      let voltou = 0; const pulou = [];
      await db.beginTransaction();
      for (const r of backup.linhas) {
        const alvo = todos.find((a) => a.tabela === r.tabela && a.coluna === r.coluna);
        if (!alvo) throw Error('linha de backup inválida');
        const tipo = r.tipo || alvo.tipo;
        const [[atual]] = await db.query(`SELECT ${alvo.coluna} AS v FROM ${alvo.tabela} WHERE id=? FOR UPDATE`, [r.id]);
        if (!atual || !igual(ler(tipo, atual.v), r.depois)) { pulou.push(r.id); continue; }
        await db.query(`UPDATE ${alvo.tabela} SET ${alvo.coluna}=?, updated_at=updated_at WHERE id=?`, [escrever(tipo, r.antes), r.id]);
        voltou++;
      }
      await db.commit();
      console.log(JSON.stringify({ undo: true, voltou, pulou_porque_mudou_depois: pulou }));
      return;
    }
    const { alvos, converter } = MODOS[modo];
    const linhas = [];
    for (const alvo of alvos) {
      const [rows] = await db.query(`SELECT id, ${alvo.coluna} AS v FROM ${alvo.tabela}`);
      for (const row of rows) {
        const antes = ler(alvo.tipo, row.v);
        const r = converter(antes);
        if (!r) continue;
        if (r.pulados?.length) linhas.push({ tabela: alvo.tabela, coluna: alvo.coluna, tipo: alvo.tipo, id: row.id, so_pulados: true, pulados: r.pulados });
        if (igual(r.depois, antes)) continue;
        linhas.push({ tabela: alvo.tabela, coluna: alvo.coluna, tipo: alvo.tipo, id: row.id, antes, depois: r.depois, trocas: r.trocas, pulados: r.pulados });
      }
    }
    const mudam = linhas.filter((l) => !l.so_pulados);
    const pulados = linhas.filter((l) => l.so_pulados).flatMap((l) => l.pulados.map((p) => `${l.tabela} ${l.id}: ${p}`));
    const resumo = { modo, produtos: mudam.filter((l) => l.tabela === 'products').length, modelos: mudam.filter((l) => l.tabela === 'models').length,
      trocas: mudam.reduce((n, l) => n + (l.trocas || 0), 0), pulados };
    if (!apply) { console.log(JSON.stringify({ simulacao: true, ...resumo })); return; }
    const sufixo = modo === 'ficha' ? '' : `-${modo}`;
    const arquivo = path.join(API, 'backups', `ficha-ptbr${sufixo}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(arquivo, JSON.stringify({ marca: modo === 'descricao' ? 'ficha-ptbr-descricao-v1' : 'ficha-ptbr-v1', criado_em: new Date().toISOString(),
      desfazer: `cd ${API} && node scripts/ficha-ptbr-aplicar.cjs --undo ${arquivo}`, ...resumo, linhas: mudam }, null, 1));
    let gravou = 0;
    await db.beginTransaction();
    for (const l of mudam) {
      const [[atual]] = await db.query(`SELECT ${l.coluna} AS v FROM ${l.tabela} WHERE id=? FOR UPDATE`, [l.id]);
      if (!atual || !igual(ler(l.tipo, atual.v), l.antes)) continue; // mudou no meio: não mexe
      await db.query(`UPDATE ${l.tabela} SET ${l.coluna}=?, updated_at=updated_at WHERE id=?`, [escrever(l.tipo, l.depois), l.id]);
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
