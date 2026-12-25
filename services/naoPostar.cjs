'use strict';
// nao-postar-pilhas-v1 (dono 25/12/2026: "coloque todas as pilhas e baterias nessa lista, se algum dia colocar outra eu aviso para liberar").
// Pilha e bateria (e os kits delas), de agora e as que forem cadastradas depois, entram sozinhas em marketplace_nao_postar.
// Liberar = liberado 1 na própria linha, para a regra não colocar de novo. Não mexe em anúncio que já existe.
const MOTIVO = 'dono 25/12/2026: pilhas e baterias fora dos marketplaces';
const RE = /^(?:kit\s+(?:com\s+)?(?:\d+\s+)?(?:x\s+)?)?(?:(?:jogo|par|cartela|conjunto)\s+(?:de|com)\s+(?:\d+\s+)?)?(?:pilhas?|baterias?)\b/;
const EXTERNA = /\b(?:externa|portatil|power\s?bank|original it blue)\b|\b(?:[5-9]|[1-9]\d)[.,]?000\s?mah\b(?!.*\b(?:aa|aaa)\b)/;

/** É a própria pilha/bateria (não carregador, adaptador, power bank nem aparelho que usa bateria). Pura. */
function ehPilhaBateria(nome) {
  const t = String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!RE.test(t)) return false;
  return /\bpilhas?\b/.test(t) || !EXTERNA.test(t);
}

let pronto = null;
/** Tabela com a coluna `liberado`. `consulta(sql, args)` devolve as linhas. */
function garantirTabela(consulta) {
  pronto ||= (async () => {
    await consulta(`CREATE TABLE IF NOT EXISTS marketplace_nao_postar (product_id VARCHAR(36) NOT NULL PRIMARY KEY, sku VARCHAR(100) NULL,
      motivo VARCHAR(300) NULL, por VARCHAR(120) NULL, origem VARCHAR(36) NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, liberado TINYINT NOT NULL DEFAULT 0) DEFAULT CHARSET=utf8mb4`);
    const col = await consulta("SHOW COLUMNS FROM marketplace_nao_postar LIKE 'liberado'");
    if (!col.length) await consulta('ALTER TABLE marketplace_nao_postar ADD COLUMN liberado TINYINT NOT NULL DEFAULT 0');
  })().catch((e) => { pronto = null; throw e; });
  return pronto;
}
/** Linhas {product_id} que não podem ser anunciadas, já com as pilhas e baterias novas. */
async function listaNaoPostar(consulta) {
  try {
    await garantirTabela(consulta);
    const [linhas, produtos] = [await consulta('SELECT product_id, liberado FROM marketplace_nao_postar'),
      await consulta("SELECT id, sku, name FROM products WHERE name LIKE '%pilha%' OR name LIKE '%bateria%'")];
    const tem = new Set(linhas.map((x) => String(x.product_id)));
    const fora = linhas.filter((x) => !Number(x.liberado)).map((x) => ({ product_id: String(x.product_id) }));
    for (const p of produtos) {
      if (tem.has(String(p.id)) || !ehPilhaBateria(p.name)) continue;
      fora.push({ product_id: String(p.id) }); // vale já, mesmo se a gravação falhar
      await consulta('INSERT IGNORE INTO marketplace_nao_postar (product_id, sku, motivo, por) VALUES (?,?,?,?)', [String(p.id), p.sku || null, MOTIVO, 'regra das pilhas']).catch(() => {});
    }
    return fora;
  } catch { return consulta('SELECT product_id FROM marketplace_nao_postar').catch(() => []); }
}
module.exports = { ehPilhaBateria, garantirTabela, listaNaoPostar, MOTIVO };
