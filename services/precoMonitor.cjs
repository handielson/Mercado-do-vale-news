'use strict';
// preco-monitor-v1 (19/12/2026, dono: "consigo fazer um agente para monitorar um preço de um produto em tempo real igual a muse ai faz?"
// → "vamos criar uma página de acompanhamento de preços" → "quero uma página separada"; Admin do MdV; Mercado Livre, Shopee,
// Amazon/outras lojas, fornecedores e AliExpress; avisar em qualquer mudança e abaixo de um valor).
// Aqui: o cadastro dos links e o histórico (MySQL), a página do admin (/admin/precos) e as rotas do agente 💲 (painel do servidor de casa).
// Quem confere: o agente no servidor de casa (internet de casa + navegador de verdade). O Mercado Livre bloqueia a página para robô,
// então o preço do ML sai pela API oficial (rota /agent/monitor/precos/ml, com o token da loja).
const MARK = 'preco-monitor-v1';
const crypto = require('node:crypto');

/** Site do link e o intervalo de conferência (min). Pura. */
function siteDoLink(url) {
  let u; try { u = new URL(String(url || '').trim()); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  if (/mercadoli(vre|bre)\.com|mlstatic|meli\.la/.test(h)) return { site: 'mercadolivre', intervalo: 5 };
  if (/shopee\.com|shope\.ee/.test(h)) return { site: 'shopee', intervalo: 30 };
  if (/amazon\.|amzn\./.test(h)) return { site: 'amazon', intervalo: 30 };
  if (/aliexpress\.|s\.click\.aliexpress/.test(h)) return { site: 'aliexpress', intervalo: 360 }; // v1.2.1271: AliExpress de 6 em 6 h (captcha)
  return { site: 'outro', intervalo: 30 };
}
/** Id do Mercado Livre no link: item (MLB-123) ou produto de catálogo (/p/MLB123). Pura. */
function idMercadoLivre(url) {
  const s = String(url || '');
  const p = /\/p\/(MLB\d{5,})/i.exec(s); if (p) return { tipo: 'produto', id: p[1].toUpperCase() };
  const i = /(MLB)-?(\d{6,})/i.exec(s); if (i) return { tipo: 'item', id: `MLB${i[2]}` };
  const w = /[?&#](?:wid|item_id)=(MLB\d{6,})/i.exec(s); if (w) return { tipo: 'item', id: w[1].toUpperCase() };
  return null;
}
const cents = (v) => { const n = Number(String(v ?? '').replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) && n > 0 && n < 1e6 ? Math.round(n * 100) : null; };
const txt = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
/** Chave do anúncio para não repetir (id do item no AliExpress; senão o link sem parâmetros). Pura. */
function chaveDoLink(url) {
  const s = String(url || ''); const ae = /aliexpress\.[a-z.]+\/item\/(\d+)/i.exec(s); if (ae) return `ae:${ae[1]}`;
  const amz = /amazon\.[a-z.]+\/(?:[^?#]*\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(s); if (amz) return `amz:${amz[1].toUpperCase()}`;
  return s.split(/[?#]/)[0].slice(0, 80);
}
/** O que avisar depois de uma leitura nova. Pura. */
function avaliar(antes, agora, alvoCents) {
  const mudou = antes != null && agora != null && antes !== agora;
  const alvo = alvoCents > 0 && agora != null && agora <= alvoCents && !(antes != null && antes <= alvoCents);
  const pct = mudou && antes ? Math.round(((agora - antes) / antes) * 1000) / 10 : null;
  return { mudou, alvo, pct };
}

function createPrecoMonitor({ pool, mlRequest, logger = console }) {
  const fail = (m, statusCode = 400) => Object.assign(new Error(m), { statusCode });
  let pronto = null;
  const garantir = () => (pronto ||= (async () => {
    await pool.query(`CREATE TABLE IF NOT EXISTS preco_monitor_itens (id INT AUTO_INCREMENT PRIMARY KEY, url VARCHAR(1000) NOT NULL, site VARCHAR(20) NOT NULL,
      apelido VARCHAR(160) NULL, titulo VARCHAR(255) NULL, product_id VARCHAR(36) NULL, alvo_cents INT NULL, ativo TINYINT NOT NULL DEFAULT 1,
      intervalo_min INT NOT NULL DEFAULT 30, preco_cents INT NULL, preco_anterior_cents INT NULL, conferido_em DATETIME NULL, mudou_em DATETIME NULL,
      proximo_em DATETIME NULL, erro VARCHAR(300) NULL, erros_seguidos INT NOT NULL DEFAULT 0, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, criado_por VARCHAR(120) NULL,
      KEY idx_proximo (ativo, proximo_em)) DEFAULT CHARSET=utf8mb4`);
    await pool.query(`CREATE TABLE IF NOT EXISTS preco_monitor_historico (id BIGINT AUTO_INCREMENT PRIMARY KEY, item_id INT NOT NULL, preco_cents INT NOT NULL,
      em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY idx_item (item_id, em)) DEFAULT CHARSET=utf8mb4`);
    // preco-monitor-v2 (dono 19/12: "coloque a foto do anúncio e vamos colocar o valor do frete e dos impostos")
    const [cols] = await pool.query(`SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preco_monitor_itens'`);
    const tem = new Set(cols.map((x) => x.c));
    const novas = [['foto_url', 'VARCHAR(600) NULL'], ['frete_cents', 'INT NULL'], ['impostos_cents', 'INT NULL'], ['frete_info', 'VARCHAR(160) NULL']].filter(([c]) => !tem.has(c));
    if (novas.length) await pool.query(`ALTER TABLE preco_monitor_itens ${novas.map(([c, t]) => `ADD COLUMN ${c} ${t}`).join(', ')}`);
    // preco-monitor-v3 (dono 19/12: "vamos criar o histórico ao clicar"): histórico guarda também frete e impostos
    const [ch] = await pool.query(`SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preco_monitor_historico'`);
    const temH = new Set(ch.map((x) => x.c));
    const novasH = [['frete_cents', 'INT NULL'], ['impostos_cents', 'INT NULL']].filter(([c]) => !temH.has(c));
    if (novasH.length) await pool.query(`ALTER TABLE preco_monitor_historico ${novasH.map(([c, t]) => `ADD COLUMN ${c} ${t}`).join(', ')}`);
    // preco-monitor-v4 (dono 19/12: "crie o campo para o aliexpress, e deixe a opção de excluir, pois pode não ser o mesmo,
    // coloque a opção de colocar link de anúncio semelhante"): pesquisa no AliExpress feita pela Pietra no servidor de casa.
    await pool.query(`CREATE TABLE IF NOT EXISTS preco_buscas (id INT AUTO_INCREMENT PRIMARY KEY, termo VARCHAR(160) NOT NULL, site VARCHAR(20) NOT NULL DEFAULT 'aliexpress',
      product_id VARCHAR(36) NULL, status VARCHAR(12) NOT NULL DEFAULT 'pendente', erro VARCHAR(300) NULL, pedida_em DATETIME NULL, concluida_em DATETIME NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, criado_por VARCHAR(120) NULL) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await pool.query(`CREATE TABLE IF NOT EXISTS preco_busca_resultados (id INT AUTO_INCREMENT PRIMARY KEY, busca_id INT NOT NULL, chave VARCHAR(80) NOT NULL, url VARCHAR(1000) NOT NULL,
      titulo VARCHAR(255) NULL, foto_url VARCHAR(600) NULL, preco_cents INT NULL, frete_info VARCHAR(120) NULL, vendidos VARCHAR(40) NULL, nota VARCHAR(10) NULL,
      situacao VARCHAR(12) NOT NULL DEFAULT 'novo', origem VARCHAR(10) NOT NULL DEFAULT 'busca', item_id INT NULL, posicao INT NULL,
      criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, visto_em DATETIME NULL, UNIQUE KEY uq_busca_chave (busca_id, chave), KEY idx_busca (busca_id)) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    // v1.2.1265 (dono 19/12: "coloque no card o valor final, com o frete mais impostos"): a Pietra abre cada anúncio e traz frete e impostos
    const [cr] = await pool.query(`SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preco_busca_resultados'`);
    const temR = new Set(cr.map((x) => x.c));
    const novasR = [['det_preco_cents', 'INT NULL'], ['det_frete_cents', 'INT NULL'], ['det_impostos_cents', 'INT NULL'], ['det_frete_info', 'VARCHAR(120) NULL'],
      ['det_em', 'DATETIME NULL'], ['det_pedido_em', 'DATETIME NULL'], ['det_erro', 'VARCHAR(200) NULL']].filter(([c]) => !temR.has(c));
    if (novasR.length) await pool.query(`ALTER TABLE preco_busca_resultados ${novasR.map(([c, t]) => `ADD COLUMN ${c} ${t}`).join(', ')}`);
    // v1.2.1269 (dono 19/12: "coloca pesquise aqui, aí ele pesquisa em todos os sites cadastrados, e coloque a opção de cadastrar mais";
    // "ao pesquisar, mostra a pesquisa separado por site"): sites cadastrados e o site de cada resultado
    await pool.query(`CREATE TABLE IF NOT EXISTS preco_sites (id INT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(60) NOT NULL, chave VARCHAR(20) NOT NULL,
      url_busca VARCHAR(500) NOT NULL, ativo TINYINT NOT NULL DEFAULT 1, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    const [[nSites]] = await pool.query('SELECT COUNT(*) n FROM preco_sites');
    if (!Number(nSites?.n)) await pool.query(`INSERT INTO preco_sites (nome, chave, url_busca) VALUES ('AliExpress', 'aliexpress', 'https://pt.aliexpress.com/w/wholesale-{termo}.html'),
      ('Amazon', 'amazon', 'https://www.amazon.com.br/s?k={termo}')`);
    const temR2 = new Set((await pool.query(`SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preco_busca_resultados'`))[0].map((x) => x.c));
    const novasR2 = [['site_id', 'INT NULL'], ['site_nome', 'VARCHAR(60) NULL']].filter(([c]) => !temR2.has(c));
    if (novasR2.length) await pool.query(`ALTER TABLE preco_busca_resultados ${novasR2.map(([c, t]) => `ADD COLUMN ${c} ${t}`).join(', ')}`);
    const temB = new Set((await pool.query(`SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'preco_buscas'`))[0].map((x) => x.c));
    if (!temB.has('sites_status')) await pool.query('ALTER TABLE preco_buscas ADD COLUMN sites_status TEXT NULL');
  })().catch((e) => { pronto = null; throw e; }));
  const q = async (sql, args) => { await garantir(); const [r] = await pool.query(sql, args); return r; };

  async function listar() {
    // v1.2.1268 (dono: "as fotos não estão vindo em todos os anúncios"): sem foto lida ainda → usa a foto do cartão da pesquisa
    const itens = await q(`SELECT i.*, COALESCE(i.foto_url, (SELECT r.foto_url FROM preco_busca_resultados r WHERE r.item_id = i.id AND r.foto_url IS NOT NULL ORDER BY r.id DESC LIMIT 1)) AS foto_url,
      COALESCE(i.titulo, (SELECT r.titulo FROM preco_busca_resultados r WHERE r.item_id = i.id AND r.titulo IS NOT NULL ORDER BY r.id DESC LIMIT 1)) AS titulo, p.sku AS product_sku, p.name AS product_name, p.price_retail AS product_price_cents
      FROM preco_monitor_itens i LEFT JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = i.product_id COLLATE utf8mb4_unicode_ci ORDER BY i.ativo DESC, i.mudou_em DESC, i.id DESC LIMIT 500`);
    const ids = itens.map((x) => x.id);
    const hist = ids.length ? await q(`SELECT item_id, preco_cents, em FROM preco_monitor_historico WHERE item_id IN (${ids.map(() => '?').join(',')})
      AND em > NOW() - INTERVAL 30 DAY ORDER BY em`, ids) : [];
    const porItem = new Map(); for (const h of hist) { if (!porItem.has(h.item_id)) porItem.set(h.item_id, []); porItem.get(h.item_id).push({ preco: h.preco_cents, em: h.em }); }
    return { itens: itens.map((x) => ({ ...x, historico: porItem.get(x.id) || [] })) };
  }
  async function criar(b = {}, quem = 'admin') {
    const url = txt(b.url, 1000); const s = siteDoLink(url);
    if (!s) throw fail('Cole o link completo do produto (https://...).');
    const [dup] = await q('SELECT id FROM preco_monitor_itens WHERE url = ? LIMIT 1', [url]);
    if (dup) throw fail(`Esse link já está no acompanhamento (#${dup.id}).`, 409);
    let productId = null;
    if (b.sku) { const [p] = await q('SELECT id FROM products WHERE sku = ? LIMIT 1', [txt(b.sku, 60)]); if (!p) throw fail('SKU não encontrado no MdV.'); productId = p.id; }
    const alvo = b.alvoReais != null && b.alvoReais !== '' ? cents(b.alvoReais) : null;
    const r = await q(`INSERT INTO preco_monitor_itens (url, site, apelido, product_id, alvo_cents, intervalo_min, proximo_em, criado_por) VALUES (?,?,?,?,?,?,NOW(),?)`,
      [url, s.site, txt(b.apelido, 160) || null, productId, alvo, s.intervalo, txt(quem, 120)]);
    return { ok: true, id: r.insertId, site: s.site };
  }
  async function editar(id, b = {}) {
    const sets = []; const args = [];
    if ('alvoReais' in b) { sets.push('alvo_cents = ?'); args.push(b.alvoReais === '' || b.alvoReais == null ? null : cents(b.alvoReais)); }
    if ('apelido' in b) { sets.push('apelido = ?'); args.push(txt(b.apelido, 160) || null); }
    if ('ativo' in b) { sets.push('ativo = ?'); args.push(b.ativo ? 1 : 0); }
    if ('sku' in b) {
      let pid = null; if (b.sku) { const [p] = await q('SELECT id FROM products WHERE sku = ? LIMIT 1', [txt(b.sku, 60)]); if (!p) throw fail('SKU não encontrado no MdV.'); pid = p.id; }
      sets.push('product_id = ?'); args.push(pid);
    }
    if (b.conferirAgora) sets.push('proximo_em = NOW()');
    if (!sets.length) throw fail('Nada para mudar.');
    await q(`UPDATE preco_monitor_itens SET ${sets.join(', ')} WHERE id = ?`, [...args, Number(id)]);
    return { ok: true };
  }
  async function historico(id) {
    const [it] = await q(`SELECT id, url, site, apelido, titulo, foto_url, preco_cents, frete_cents, impostos_cents, frete_info, alvo_cents, criado_em, conferido_em
      FROM preco_monitor_itens WHERE id = ?`, [Number(id)]);
    if (!it) throw fail('Item não encontrado.', 404);
    const pontos = await q('SELECT preco_cents, frete_cents, impostos_cents, em FROM preco_monitor_historico WHERE item_id = ? ORDER BY em DESC, id DESC LIMIT 2000', [it.id]);
    return { item: it, pontos };
  }
  // ---- pesquisa no AliExpress (preco-monitor-v4) ----
  async function buscas() {
    const bs = await q(`SELECT b.*, p.sku AS product_sku FROM preco_buscas b LEFT JOIN products p ON p.id COLLATE utf8mb4_unicode_ci = b.product_id COLLATE utf8mb4_unicode_ci
      ORDER BY b.id DESC LIMIT 50`);
    const ids = bs.map((b) => b.id);
    const rs = ids.length ? await q(`SELECT r.*, i.preco_cents AS mon_preco_cents, i.frete_cents AS mon_frete_cents, i.impostos_cents AS mon_impostos_cents
      FROM preco_busca_resultados r LEFT JOIN preco_monitor_itens i ON i.id = r.item_id WHERE r.busca_id IN (${ids.map(() => '?').join(',')})
      ORDER BY (r.origem = 'manual') DESC, r.preco_cents IS NULL, r.preco_cents, r.id`, ids) : [];
    const por = new Map(ids.map((id) => [id, []])); for (const r of rs) por.get(r.busca_id)?.push(r);
    return { buscas: bs.map((b) => ({ ...b, resultados: por.get(b.id) || [] })) };
  }
  // ---- sites cadastrados (v1.2.1269) ----
  function chaveDoSite(url) { const h = (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    return /aliexpress/.test(h) ? 'aliexpress' : /amazon\./.test(h) ? 'amazon' : /mercadoli(vre|bre)/.test(h) ? 'mercadolivre' : /shopee/.test(h) ? 'shopee' : 'generico'; }
  async function sites() { return { sites: await q('SELECT id, nome, chave, url_busca, ativo FROM preco_sites ORDER BY id') }; }
  function validarUrlBusca(u) {
    const url = txt(u, 500);
    if (!/^https:\/\/[^\s]+$/i.test(url)) throw fail('Cole o link de busca completo (https://...).');
    if (!url.includes('{termo}')) throw fail('No link de busca, troque o que você pesquisou por {termo}. Ex.: https://www.loja.com.br/busca?q={termo}');
    return url;
  }
  async function criarSite(b = {}) {
    const nome = txt(b.nome, 60); if (nome.length < 2) throw fail('Dê um nome para o site.');
    const url = validarUrlBusca(b.urlBusca);
    const r = await q('INSERT INTO preco_sites (nome, chave, url_busca) VALUES (?, ?, ?)', [nome, chaveDoSite(url), url]);
    return { ok: true, id: r.insertId };
  }
  async function editarSite(id, b = {}) {
    const sets = []; const args = [];
    if ('ativo' in b) { sets.push('ativo = ?'); args.push(b.ativo ? 1 : 0); }
    if ('nome' in b) { const n = txt(b.nome, 60); if (n.length < 2) throw fail('Dê um nome para o site.'); sets.push('nome = ?'); args.push(n); }
    if ('urlBusca' in b) { const u = validarUrlBusca(b.urlBusca); sets.push('url_busca = ?', 'chave = ?'); args.push(u, chaveDoSite(u)); }
    if (!sets.length) throw fail('Nada para mudar.');
    await q(`UPDATE preco_sites SET ${sets.join(', ')} WHERE id = ?`, [...args, Number(id)]); return { ok: true };
  }
  async function apagarSite(id) { await q('DELETE FROM preco_sites WHERE id = ?', [Number(id)]); return { ok: true }; }
  async function criarBusca(b = {}, quem = 'admin') {
    const termo = txt(b.termo, 160); if (termo.length < 3) throw fail('Escreva o nome do produto para pesquisar (3 letras ou mais).');
    const [rodando] = await q(`SELECT id, termo FROM preco_buscas WHERE status IN ('pendente', 'procurando') LIMIT 1`);
    if (rodando) throw fail(`Uma pesquisa por vez: espere "${rodando.termo}" terminar.`, 409);
    let productId = null;
    if (b.sku) { const [p] = await q('SELECT id FROM products WHERE sku = ? LIMIT 1', [txt(b.sku, 60)]); if (!p) throw fail('SKU não encontrado no MdV.'); productId = p.id; }
    const [[ativos]] = await q('SELECT COUNT(*) n FROM preco_sites WHERE ativo = 1').then((r) => [r]);
    if (!Number(ativos?.n)) throw fail('Nenhum site ligado. Ligue ou cadastre um site para pesquisar.');
    const r = await q(`INSERT INTO preco_buscas (termo, site, product_id, status, pedida_em, criado_por) VALUES (?, 'todos', ?, 'pendente', NOW(), ?)`, [termo, productId, txt(quem, 120)]);
    return { ok: true, id: r.insertId };
  }
  async function refazerBusca(id) {
    const [rodando] = await q(`SELECT id, termo FROM preco_buscas WHERE status IN ('pendente', 'procurando') AND id <> ? LIMIT 1`, [Number(id)]);
    if (rodando) throw fail(`Uma pesquisa por vez: espere "${rodando.termo}" terminar.`, 409);
    await q(`UPDATE preco_buscas SET status = 'pendente', erro = NULL, pedida_em = NOW() WHERE id = ?`, [Number(id)]); return { ok: true }; }
  async function apagarBusca(id) { await q('DELETE FROM preco_busca_resultados WHERE busca_id = ?', [Number(id)]); await q('DELETE FROM preco_buscas WHERE id = ?', [Number(id)]); return { ok: true }; }
  async function acompanharUrl(url, apelido, productId, quem, extra = {}) {
    const [ja] = await q('SELECT id FROM preco_monitor_itens WHERE url = ? LIMIT 1', [url]);
    if (ja) { if (extra.foto) await q('UPDATE preco_monitor_itens SET foto_url = COALESCE(foto_url, ?) WHERE id = ?', [extra.foto, ja.id]); return ja.id; }
    const s = siteDoLink(url); if (!s) throw fail('Link inválido. Cole o link completo (https://...).');
    const r = await q(`INSERT INTO preco_monitor_itens (url, site, apelido, titulo, foto_url, product_id, intervalo_min, proximo_em, criado_por) VALUES (?,?,?,?,?,?,?,NOW(),?)`,
      [url, s.site, txt(apelido, 160) || null, txt(extra.titulo, 255) || null, extra.foto || null, productId || null, s.intervalo, txt(quem, 120)]);
    return r.insertId;
  }
  async function acaoResultado(rid, b = {}, quem = 'admin') {
    const [r] = await q('SELECT r.*, b.product_id, b.termo FROM preco_busca_resultados r JOIN preco_buscas b ON b.id = r.busca_id WHERE r.id = ?', [Number(rid)]);
    if (!r) throw fail('Resultado não encontrado.', 404);
    if (b.acao === 'excluir') { await q(`UPDATE preco_busca_resultados SET situacao = 'excluido' WHERE id = ?`, [r.id]); return { ok: true }; }
    if (b.acao === 'voltar') { await q(`UPDATE preco_busca_resultados SET situacao = IF(item_id IS NULL, 'novo', 'acompanhando') WHERE id = ?`, [r.id]); return { ok: true }; }
    if (b.acao === 'acompanhar') {
      const itemId = await acompanharUrl(r.url, null, r.product_id, quem, { titulo: r.titulo || r.termo, foto: r.foto_url });
      await q(`UPDATE preco_busca_resultados SET situacao = 'acompanhando', item_id = ? WHERE id = ?`, [itemId, r.id]);
      return { ok: true, itemId };
    }
    throw fail('Ação inválida.');
  }
  async function semelhante(buscaId, b = {}, quem = 'admin') {
    const [bu] = await q('SELECT * FROM preco_buscas WHERE id = ?', [Number(buscaId)]); if (!bu) throw fail('Pesquisa não encontrada.', 404);
    const url = txt(b.url, 1000); const s = siteDoLink(url); if (!s) throw fail('Cole o link completo do anúncio (https://...).');
    const itemId = await acompanharUrl(url, txt(b.apelido, 160) || `Semelhante: ${bu.termo}`, bu.product_id, quem);
    await q(`INSERT INTO preco_busca_resultados (busca_id, chave, url, titulo, situacao, origem, item_id) VALUES (?, ?, ?, ?, 'acompanhando', 'manual', ?)
      ON DUPLICATE KEY UPDATE situacao = 'acompanhando', item_id = VALUES(item_id)`, [bu.id, chaveDoLink(url), url, txt(b.apelido, 160) || null, itemId]);
    return { ok: true, itemId };
  }
  async function filaBuscas() {
    const bs = await q(`SELECT id, termo, site FROM preco_buscas WHERE status = 'pendente' OR (status = 'procurando' AND pedida_em < NOW() - INTERVAL 15 MINUTE) ORDER BY pedida_em LIMIT 1`); // v1.2.1267: uma pesquisa por vez
    if (bs.length) await q(`UPDATE preco_buscas SET status = 'procurando', pedida_em = NOW(), sites_status = NULL WHERE id IN (${bs.map(() => '?').join(',')})`, bs.map((x) => x.id));
    const ss = bs.length ? await q('SELECT id, nome, chave, url_busca FROM preco_sites WHERE ativo = 1 ORDER BY id') : [];
    return { buscas: bs.map((b) => ({ ...b, sites: ss })) };
  }
  async function resultadoBusca(b = {}) {
    const [bu] = await q('SELECT * FROM preco_buscas WHERE id = ?', [Number(b.id)]); if (!bu) throw fail('Pesquisa não encontrada.', 404);
    // v1.2.1269: o agente manda um site por vez ({siteId, siteNome}) e no fim {fim: true}; sem siteId é o jeito antigo (pesquisa inteira)
    if (b.fim) {
      const st = (() => { try { return JSON.parse(bu.sites_status || '{}'); } catch { return {}; } })();
      const [[n]] = await q("SELECT COUNT(*) n FROM preco_busca_resultados WHERE busca_id = ? AND situacao <> 'excluido'", [bu.id]).then((r) => [r]);
      const erros = Object.values(st).filter((v) => v && v.erro).length;
      await q(`UPDATE preco_buscas SET status = ?, erro = ?, concluida_em = NOW() WHERE id = ?`,
        [Number(n?.n) ? 'pronta' : 'erro', Number(n?.n) ? null : (erros ? 'nenhum site respondeu' : 'nenhum anúncio encontrado'), bu.id]);
      return { ok: true };
    }
    const lista = Array.isArray(b.resultados) ? b.resultados.slice(0, 60) : [];
    const porSite = b.siteId != null;
    if (porSite) {
      const st = (() => { try { return JSON.parse(bu.sites_status || '{}'); } catch { return {}; } })();
      st[String(b.siteId)] = { nome: txt(b.siteNome, 60), n: lista.length, erro: lista.length ? null : txt(b.erro || 'nenhum anúncio', 200) };
      await q('UPDATE preco_buscas SET sites_status = ? WHERE id = ?', [JSON.stringify(st), bu.id]);
      bu.sites_status = JSON.stringify(st);
    } else if (b.erro && !lista.length) { await q(`UPDATE preco_buscas SET status = 'erro', erro = ?, concluida_em = NOW() WHERE id = ?`, [txt(b.erro, 300), bu.id]); return { ok: true, novos: 0 }; }
    let novos = 0;
    // v1.2.1263 (dono: "não está captando a foto do produto"): tira o selo "Choice"/"Marcas+" (/110x42.png) que ficou como foto
    await q(`UPDATE preco_busca_resultados SET foto_url = NULL WHERE busca_id = ? AND foto_url REGEXP '/[0-9]+x[0-9]+[.](png|jpe?g|webp|gif)$'`, [bu.id]);
    for (const [i, r] of lista.entries()) {
      const url = txt(r.url, 1000); if (!siteDoLink(url)) continue;
      const foto = /^https:\/\//.test(String(r.fotoUrl || '')) && !/\/\d+x\d+\.(png|jpe?g|webp|gif)$/i.test(String(r.fotoUrl)) ? txt(r.fotoUrl, 600) : null;
      const pc = Number.isInteger(r.precoCents) && r.precoCents > 0 ? r.precoCents : null;
      // Amazon e outros já trazem o frete na busca: aí o valor final sai sem abrir o anúncio
      const frete = centsOuNull(r.freteCents); const imp = r.freteCents != null ? (centsOuNull(r.impostosCents) ?? 0) : null;
      const temDet = pc != null && frete != null;
      const x = await q(`INSERT INTO preco_busca_resultados (busca_id, chave, url, titulo, foto_url, preco_cents, frete_info, vendidos, nota, posicao, site_id, site_nome,
        det_preco_cents, det_frete_cents, det_impostos_cents, det_frete_info, det_em, visto_em) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,${temDet ? 'NOW()' : 'NULL'},NOW())
        ON DUPLICATE KEY UPDATE det_em = IF(VALUES(preco_cents) IS NULL OR VALUES(preco_cents) <=> preco_cents, det_em, NULL), titulo = VALUES(titulo), foto_url = COALESCE(VALUES(foto_url), IF(foto_url REGEXP '/[0-9]+x[0-9]+[.](png|jpe?g|webp|gif)$', NULL, foto_url)), preco_cents = COALESCE(VALUES(preco_cents), preco_cents),
        frete_info = VALUES(frete_info), vendidos = VALUES(vendidos), nota = VALUES(nota), posicao = VALUES(posicao), site_id = COALESCE(VALUES(site_id), site_id), site_nome = COALESCE(VALUES(site_nome), site_nome),
        det_preco_cents = IF(VALUES(det_em) IS NULL, det_preco_cents, VALUES(det_preco_cents)), det_frete_cents = IF(VALUES(det_em) IS NULL, det_frete_cents, VALUES(det_frete_cents)),
        det_impostos_cents = IF(VALUES(det_em) IS NULL, det_impostos_cents, VALUES(det_impostos_cents)), det_frete_info = IF(VALUES(det_em) IS NULL, det_frete_info, VALUES(det_frete_info)),
        visto_em = NOW()`,
        [bu.id, chaveDoLink(url), url, txt(r.titulo, 255) || null, foto, pc, txt(r.freteInfo, 120) || null, txt(r.vendidos, 40) || null, txt(r.nota, 10) || null, i + 1,
          porSite ? Number(b.siteId) : null, porSite ? txt(b.siteNome, 60) || null : null,
          temDet ? pc : null, temDet ? frete : null, temDet ? imp : null, temDet ? txt(r.freteInfo, 120) || null : null]);
      if (x.affectedRows === 1) novos++;
    }
    if (!porSite) await q(`UPDATE preco_buscas SET status = 'pronta', erro = ?, concluida_em = NOW() WHERE id = ?`, [lista.length ? null : 'nenhum anúncio encontrado', bu.id]);
    return { ok: true, novos, total: lista.length };
  }
  async function filaDetalhes(query = {}) {
    const lim = Math.min(Math.max(Number(query.limite) || 5, 1), 20);
    const rs = await q(`SELECT r.id, r.url FROM preco_busca_resultados r JOIN preco_buscas b ON b.id = r.busca_id
      WHERE r.det_em IS NULL AND r.situacao <> 'excluido' AND (r.det_pedido_em IS NULL OR r.det_pedido_em < NOW() - INTERVAL 15 MINUTE)
      ORDER BY b.id DESC, r.preco_cents IS NULL, r.preco_cents LIMIT ?`, [lim]);
    if (rs.length) await q(`UPDATE preco_busca_resultados SET det_pedido_em = NOW() WHERE id IN (${rs.map(() => '?').join(',')})`, rs.map((x) => x.id));
    return { resultados: rs };
  }
  async function detalheResultado(b = {}) {
    const [r] = await q('SELECT id, foto_url FROM preco_busca_resultados WHERE id = ?', [Number(b.id)]); if (!r) throw fail('Resultado não encontrado.', 404);
    const preco = Number.isInteger(b.precoCents) && b.precoCents > 0 ? b.precoCents : null;
    const foto = !r.foto_url && /^https:\/\//.test(String(b.fotoUrl || '')) && !/\/\d+x\d+\.(png|jpe?g|webp|gif)$/i.test(String(b.fotoUrl)) ? txt(b.fotoUrl, 600) : r.foto_url;
    await q(`UPDATE preco_busca_resultados SET det_preco_cents = ?, det_frete_cents = ?, det_impostos_cents = ?, det_frete_info = ?, det_erro = ?, det_em = NOW(), foto_url = ? WHERE id = ?`,
      [preco, centsOuNull(b.freteCents), centsOuNull(b.impostosCents), txt(b.freteInfo, 120) || null, preco ? null : txt(b.erro || 'não li o preço', 200), foto, r.id]);
    return { ok: true };
  }
  async function apagar(id) { await q('DELETE FROM preco_monitor_historico WHERE item_id = ?', [Number(id)]); await q('DELETE FROM preco_monitor_itens WHERE id = ?', [Number(id)]); return { ok: true }; }

  // ---- agente (servidor de casa) ----
  async function fila(query = {}) {
    const lim = Math.min(Math.max(Number(query.limite) || 20, 1), 100);
    const itens = await q(`SELECT id, url, site FROM preco_monitor_itens WHERE ativo = 1 AND (proximo_em IS NULL OR proximo_em <= NOW())
      ORDER BY (site = 'mercadolivre') DESC, proximo_em LIMIT ?`, [lim]);
    return { itens };
  }
  async function precoMl(b = {}) {
    const [it] = await q('SELECT id, url FROM preco_monitor_itens WHERE id = ?', [Number(b.id)]);
    if (!it) throw fail('Item não encontrado.', 404);
    const ml = idMercadoLivre(it.url);
    if (!ml) return { precoCents: null, erro: 'não achei o código MLB no link' };
    // v1.2.1270: o ML responde 403 para anúncio de outro vendedor (só libera o nosso e o vencedor do catálogo); vira status em vez de erro
    const get = async (p) => { try { const r = await mlRequest(p); const j = await r.json().catch(() => ({})); return { status: r.status, j }; }
      catch (e) { const m = /API (\d{3})/.exec(String(e?.message || '')); if (m) return { status: Number(m[1]), j: {} }; throw e; } };
    const SEM_ACESSO = 'o Mercado Livre não libera para o sistema o preço de anúncio de outro vendedor (só o do vencedor do catálogo)';
    if (ml.tipo === 'produto') {
      const { status, j } = await get(`/products/${ml.id}`);
      if (status !== 200) return { precoCents: null, erro: `ML respondeu ${status}` };
      const w = j.buy_box_winner; const foto = txt(j.pictures?.[0]?.secure_url || j.pictures?.[0]?.url, 600) || null;
      if (w?.price) return { precoCents: Math.round(w.price * 100), titulo: txt(j.name, 255), erro: null, fotoUrl: foto, ...freteMl(w?.shipping) };
      // sem vencedor: tenta o anúncio que veio no link (pdp_filters=item_id:MLB...)
      const iid = /item_id(?::|%3A|=)(MLB\d{6,})/i.exec(it.url)?.[1];
      if (iid) { const x = await get(`/items/${iid}`); if (x.status === 200 && x.j.price) return { precoCents: Math.round(x.j.price * 100), titulo: txt(x.j.title || j.name, 255), erro: null, fotoUrl: foto, ...freteMl(x.j.shipping) }; }
      return { precoCents: null, titulo: txt(j.name, 255), fotoUrl: foto, erro: `catálogo sem vencedor agora e ${SEM_ACESSO}` };
    }
    const { status, j } = await get(`/items/${ml.id}`);
    if (status === 403) return { precoCents: null, erro: SEM_ACESSO };
    if (status !== 200) return { precoCents: null, erro: `ML respondeu ${status}` };
    const extra = { fotoUrl: txt(j.pictures?.[0]?.secure_url || j.pictures?.[0]?.url || j.thumbnail, 600) || null, ...freteMl(j.shipping) };
    if (j.status && j.status !== 'active') return { precoCents: j.price ? Math.round(j.price * 100) : null, titulo: txt(j.title, 255), erro: `anúncio ${j.status}`, ...extra };
    return { precoCents: j.price ? Math.round(j.price * 100) : null, titulo: txt(j.title, 255), erro: null, ...extra };
  }
  // ML não tem imposto (compra nacional). Frete: grátis = 0; pago depende do CEP de quem compra, então fica sem valor.
  function freteMl(sh) { return sh?.free_shipping ? { freteCents: 0, impostosCents: 0, freteInfo: 'Frete grátis' } : { freteCents: null, impostosCents: 0, freteInfo: sh ? 'frete pago (depende do CEP)' : null }; }
  const centsOuNull = (v) => (Number.isInteger(v) && v >= 0 && v < 1e8 ? v : null);
  async function resultado(b = {}) {
    const [it] = await q('SELECT * FROM preco_monitor_itens WHERE id = ?', [Number(b.id)]);
    if (!it) throw fail('Item não encontrado.', 404);
    const agora = Number.isInteger(b.precoCents) && b.precoCents > 0 ? b.precoCents : null;
    const titulo = txt(b.titulo, 255) || it.titulo;
    if (agora == null) {
      const n = Number(it.erros_seguidos || 0) + 1;
      // erro: tenta de novo no intervalo normal; depois de 6 seguidos, espaça para 3 h
      const fotoE = /^https:\/\//.test(String(b.fotoUrl || '')) ? txt(b.fotoUrl, 600) : null; // v1.2.1270: sem preço, mas a foto e o nome entram
      await q(`UPDATE preco_monitor_itens SET erro = ?, erros_seguidos = ?, conferido_em = NOW(), titulo = ?, foto_url = COALESCE(foto_url, ?), proximo_em = NOW() + INTERVAL ? MINUTE WHERE id = ?`,
        [txt(b.erro || 'não consegui ler o preço', 300), n, titulo, fotoE, n >= 6 ? 180 : it.intervalo_min, it.id]);
      return { ok: true, erro: true, errosSeguidos: n, item: { id: it.id, url: it.url, site: it.site, apelido: it.apelido, titulo } };
    }
    const av = avaliar(it.preco_cents, agora, it.alvo_cents);
    const primeira = it.preco_cents == null;
    const frete = centsOuNull(b.freteCents); const impostos = centsOuNull(b.impostosCents);
    const foto = /^https:\/\//.test(String(b.fotoUrl || '')) ? txt(b.fotoUrl, 600) : it.foto_url;
    await q('UPDATE preco_monitor_itens SET foto_url = ?, frete_cents = ?, impostos_cents = ?, frete_info = ? WHERE id = ?',
      [foto || null, frete, impostos, txt(b.freteInfo, 160) || null, it.id]);
    const totalCents = agora + (frete || 0) + (impostos || 0);
    await q(`UPDATE preco_monitor_itens SET preco_anterior_cents = IF(? , preco_cents, preco_anterior_cents), preco_cents = ?, conferido_em = NOW(),
      mudou_em = IF(?, NOW(), mudou_em), erro = NULL, erros_seguidos = 0, titulo = ?, proximo_em = NOW() + INTERVAL ? MINUTE WHERE id = ?`,
      [av.mudou ? 1 : 0, agora, av.mudou || primeira ? 1 : 0, titulo, it.intervalo_min, it.id]);
    // grava no histórico quando muda o preço, o frete ou os impostos (o que se sabe; vazio não conta como mudança)
    const mudouExtra = (frete != null && frete !== it.frete_cents) || (impostos != null && impostos !== it.impostos_cents);
    if (av.mudou || primeira || mudouExtra) await q('INSERT INTO preco_monitor_historico (item_id, preco_cents, frete_cents, impostos_cents) VALUES (?, ?, ?, ?)', [it.id, agora, frete, impostos]);
    let nosso = null;
    if (it.product_id) { const [p] = await q('SELECT sku, price_retail FROM products WHERE id = ?', [it.product_id]); if (p) nosso = { sku: p.sku, precoCents: Number(p.price_retail) || null }; }
    if (av.mudou || av.alvo) logger.info?.(`[${MARK}] #${it.id} ${it.site}: ${it.preco_cents} → ${agora}${av.alvo ? ' (alvo)' : ''}`);
    return { ok: true, ...av, primeira, antes: it.preco_cents, agora, alvoCents: it.alvo_cents, nosso, freteCents: frete, impostosCents: impostos, totalCents,
      item: { id: it.id, url: it.url, site: it.site, apelido: it.apelido, titulo } };
  }

  function register(fastify, { requireAdminBearerToken, getAuth }) {
    const responder = (fn) => async (req, reply) => {
      try { return await fn(req); } catch (e) { if (!e.statusCode) logger.error?.(`[${MARK}] ${e.message}`); return reply.code(e.statusCode || 500).send({ error: e.statusCode ? e.message : 'Falha no acompanhamento de preços.' }); }
    };
    const opts = { preHandler: requireAdminBearerToken };
    const quem = async (req) => { try { const a = await getAuth?.(req); return a?.email || a?.name || 'admin'; } catch { return 'admin'; } };
    fastify.get('/admin/precos', opts, responder(() => listar()));
    fastify.post('/admin/precos', opts, responder(async (req) => criar(req.body || {}, await quem(req))));
    fastify.post('/admin/precos/:id', opts, responder((req) => editar(req.params.id, req.body || {})));
    fastify.post('/admin/precos/:id/apagar', opts, responder((req) => apagar(req.params.id)));
    fastify.get('/admin/precos/:id/historico', opts, responder((req) => historico(req.params.id)));
    fastify.get('/admin/precos/buscas', opts, responder(() => buscas()));
    fastify.get('/admin/precos/sites', opts, responder(() => sites()));
    fastify.post('/admin/precos/sites', opts, responder((req) => criarSite(req.body || {})));
    fastify.post('/admin/precos/sites/:id', opts, responder((req) => editarSite(req.params.id, req.body || {})));
    fastify.post('/admin/precos/sites/:id/apagar', opts, responder((req) => apagarSite(req.params.id)));
    fastify.post('/admin/precos/buscas', opts, responder(async (req) => criarBusca(req.body || {}, await quem(req))));
    fastify.post('/admin/precos/buscas/:id/refazer', opts, responder((req) => refazerBusca(req.params.id)));
    fastify.post('/admin/precos/buscas/:id/apagar', opts, responder((req) => apagarBusca(req.params.id)));
    fastify.post('/admin/precos/buscas/:id/semelhante', opts, responder(async (req) => semelhante(req.params.id, req.body || {}, await quem(req))));
    fastify.post('/admin/precos/resultados/:rid', opts, responder(async (req) => acaoResultado(req.params.rid, req.body || {}, await quem(req))));
    const chave = (req) => {
      const certa = Buffer.from(String(process.env.MDV_MONITOR_KEY || '')); const veio = Buffer.from(String(req.headers['x-agent-key'] || ''));
      return certa.length > 0 && veio.length === certa.length && crypto.timingSafeEqual(veio, certa);
    };
    const agente = (fn) => responder(async (req) => { if (!chave(req)) throw fail('chave inválida', 401); return fn(req); });
    fastify.get('/agent/monitor/precos/fila', agente((req) => fila(req.query || {})));
    fastify.post('/agent/monitor/precos/ml', agente((req) => precoMl(req.body || {})));
    fastify.post('/agent/monitor/precos/resultado', agente((req) => resultado(req.body || {})));
    fastify.get('/agent/monitor/precos/buscas/fila', agente(() => filaBuscas()));
    fastify.post('/agent/monitor/precos/buscas/resultado', agente((req) => resultadoBusca(req.body || {})));
    fastify.get('/agent/monitor/precos/buscas/detalhes/fila', agente((req) => filaDetalhes(req.query || {})));
    fastify.post('/agent/monitor/precos/buscas/detalhes', agente((req) => detalheResultado(req.body || {})));
  }
  return { listar, criar, editar, apagar, historico, buscas, sites, criarSite, editarSite, apagarSite, criarBusca, refazerBusca, apagarBusca, acaoResultado, semelhante, filaBuscas, resultadoBusca, filaDetalhes, detalheResultado, fila, precoMl, resultado, register };
}

module.exports = { MARK, createPrecoMonitor, siteDoLink, idMercadoLivre, chaveDoLink, avaliar, cents };
