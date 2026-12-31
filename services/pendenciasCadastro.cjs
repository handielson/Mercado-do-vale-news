'use strict';
// pendencias-cadastro-v1 (30/12/2026). Dono: "crie uma página com essas pendências como se fosse uma planilha no sistema MdV; ao preencher lá já corrige,
// pois vou mandar alguém fazer; se 1 produto tiver mais de uma pendência ele já faz todas ao mesmo tempo"; "ir para os corrigidos"; "se for preciso vamos criar o agente de correção".
// 1. lista(): lê o cadastro e diz o que falta em cada produto (custo, preço, peso, medidas, foto, vídeo, NCM e avisos à mão). Nada é gravado: resolveu, some.
// 2. salvar(): grava no MdV na hora e anota em mdv_pendencias (antes → depois, quem).
// 3. o agente de correção (rodada, 1 min) leva o que foi anotado para o Bling e, no peso e nas medidas, para os anúncios da Shopee e do TikTok; 6 tentativas e avisa.
// Acesso: administrador, ou link próprio de quem vai preencher (só abre esta página; o dono cria e cancela).
const crypto = require('node:crypto');
const { paraPut, temFoto } = require('./blingMidia.cjs');
const MARK = 'pendencias-cadastro-v1';
const CAMPOS = ['custo', 'preco', 'peso', 'medidas', 'foto', 'video', 'ncm', 'outro'];
const NOME_CAMPO = { custo: 'custo', preco: 'preço', peso: 'peso', medidas: 'medidas', foto: 'foto', video: 'vídeo', ncm: 'NCM', outro: 'conferência' };
const NO_BLING = new Set(['custo', 'preco', 'peso', 'medidas', 'foto', 'ncm']);
const MAX_TENTATIVAS = 6;
const HOST_VIDEO = 'https://videos.mercadodovale.com.br/';
const fail = (m, statusCode = 400, code) => Object.assign(new Error(m), { statusCode, code });
const txt = (v, n = 200) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const json = (v, d) => { if (v == null) return d; if (typeof v !== 'string') return v; try { return JSON.parse(v) ?? d; } catch { return d; } };
const num = (v) => { const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/\s/g, '').replace(/^R\$/i, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const espera = (ms) => (ms > 0 ? new Promise((o) => setTimeout(o, ms)) : Promise.resolve());
const medidasDe = (p) => { const d = json(p.dimensions, {}); return { a: Number(d.height_cm) || 0, l: Number(d.width_cm) || 0, c: Number(d.depth_cm) || 0 }; };
const chaveMedidas = (m) => `${m.a}x${m.l}x${m.c}`;
const ordenadas = (m) => [m.a, m.l, m.c].sort((x, y) => x - y);
const PADRAO = ordenadas({ a: 20, l: 14, c: 7 }).join('x');
const PESOS_PADRAO = new Set(['0.1', '0.2', '0.3']);
const reais = (c) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;

/** Valor de hoje do campo, no formato que vai para o histórico. Pura. */
function valorAtual(p, campo) {
  if (campo === 'custo') return Number(p.price_cost) > 0 ? String(Math.round(Number(p.price_cost))) : '';
  if (campo === 'preco') return Number(p.price_retail) > 0 ? String(Math.round(Number(p.price_retail))) : '';
  if (campo === 'peso') return Number(p.weight_kg) > 0 ? String(Number(p.weight_kg)) : '';
  if (campo === 'medidas') { const m = medidasDe(p); return m.a && m.l && m.c ? chaveMedidas(m) : ''; }
  if (campo === 'ncm') return String(p.ncm || '').replace(/\D/g, '');
  if (campo === 'video') return String(p.video_url || '');
  if (campo === 'foto') return String(p.foto || '');
  return '';
}
/** O que falta no produto: { campo: motivo }. ctx: { conferido(id,campo) → último valor aceito, familiaTemVideo, videoQuebrado, pecas, avisos }. Pura. */
function avaliar(p, ctx = {}) {
  const f = {}; const kit = Number(p.is_combo) === 1; const cel = /^(smartphones?|tablets?)$/i.test(String(p.categoria || ''));
  const nome = String(p.name || ''); const ok = (campo) => { const v = ctx.conferido?.(String(p.id), campo); return v != null && v !== '' && v === valorAtual(p, campo); };
  const custo = Number(p.price_cost) || 0; const preco = Number(p.price_retail) || 0;
  if (!kit && !cel && !ctx.custoDasPecas && !Number(p.unidades) && json(p.custom_fields, {})?.inherit_parent_cost !== true) {
    if (!(custo > 0)) f.custo = 'sem custo';
    else if (!ok('custo') && preco > 0) {
      if (custo >= preco) f.custo = custo === preco ? 'custo igual ao preço' : 'custo maior que o preço';
      else if (custo >= preco * 0.9) f.custo = 'custo quase igual ao preço';
      else if (custo <= preco * 0.02) f.custo = 'custo muito baixo';
    }
  }
  if (!(preco > 0) && !Number(p.is_gift)) f.preco = 'sem preço';
  const peso = Number(p.weight_kg) || 0; const pecas = ctx.pecas || [];
  if (!(peso > 0)) { if (!kit || !pecas.length || pecas.some((x) => !(Number(x.peso) > 0))) f.peso = 'sem peso'; }
  else if (!kit && PESOS_PADRAO.has(String(peso)) && !ok('peso')) f.peso = 'peso padrão, conferir na balança';
  const m = medidasDe(p); const o = ordenadas(m); const pelicula = /pel[ií]cula/i.test(nome);
  if (!o[0]) f.medidas = 'sem medidas';
  else if (!ok('medidas')) {
    if (pelicula && !kit && o[0] >= 5) f.medidas = 'medida de caixa em película';
    else if (cel && o[0] < 2.5) f.medidas = 'medida do aparelho, não da caixa';
    else if (kit && pecas.length === 1 && Number(pecas[0].q) >= 2 && !pelicula && !/\bcapa/i.test(nome) && chaveMedidas(medidasDe(pecas[0])) === chaveMedidas(m)) f.medidas = 'medida de uma peça só';
    else if ((!kit || ctx.pausados) && o.join('x') === PADRAO) f.medidas = 'medida padrão, conferir'; // 31/12/2026 (dono: "3 sim"): todos com 20 × 14 × 7, mesmo com o peso já certo
  }
  if (ctx.pausados) for (const c of ['medidas', 'custo']) if (f[c]) f[c] += ` (${ctx.pausados} ${ctx.pausados === 1 ? 'anúncio pausado' : 'anúncios pausados'} até corrigir)`;
  if (!Number(p.fotos) && !String(p.image_url || '').trim()) f.foto = 'sem foto';
  if (String(p.video_url || '').trim()) { if (ctx.videoQuebrado) f.video = 'link do vídeo não abre'; }
  else if (!ctx.familiaTemVideo) f.video = 'sem vídeo';
  if (!kit && !cel && !/mensalidade|servi[cç]o/i.test(`${p.categoria} ${nome}`) && !String(p.ncm || '').replace(/\D/g, '')) f.ncm = 'sem NCM';
  for (const a of ctx.avisos || []) f[a.campo] = a.texto;
  return f;
}
/** Confere o que foi digitado. { novo, aviso? }; aviso = pede "salvar assim mesmo". Lança com texto simples. Pura. */
function validar(campo, valor, p) {
  if (campo === 'custo' || campo === 'preco') {
    const c = Math.round(num(valor) * 100); if (!(c > 0) || c > 5_000_000) throw fail('Valor inválido.');
    const custo = campo === 'custo' ? c : Number(p.price_cost) || 0; const preco = campo === 'preco' ? c : Number(p.price_retail) || 0;
    return { novo: String(c), aviso: custo > 0 && preco > 0 && custo >= preco ? `O custo (${reais(custo)}) não é menor que o preço da loja (${reais(preco)}).` : null };
  }
  if (campo === 'peso') {
    const g = num(valor); if (!(g >= 1) || g > 100000) throw fail('Peso em gramas, de 1 a 100000.');
    const kg = Math.round(g) / 1000; const antes = Number(p.weight_kg) || 0;
    const longe = antes > 0 && !PESOS_PADRAO.has(String(antes)) && (kg > antes * 5 || kg < antes / 5);
    return { novo: String(kg), aviso: kg > 20 ? `São ${String(kg).replace('.', ',')} kg?` : longe ? `Antes eram ${Math.round(antes * 1000)} g e agora ${Math.round(g)} g.` : null };
  }
  if (campo === 'medidas') {
    const m = { a: num(valor?.a), l: num(valor?.l), c: num(valor?.c) };
    if (![m.a, m.l, m.c].every((x) => x >= 0.1 && x <= 300)) throw fail('Medidas em centímetros: altura, largura e comprimento.');
    return { novo: chaveMedidas(m), medidas: m, aviso: Math.max(m.a, m.l, m.c) > 100 ? 'Tem lado com mais de 1 metro.' : null };
  }
  if (campo === 'ncm') { const n = String(valor || '').replace(/\D/g, ''); if (!/^\d{8}$/.test(n) || /^0+$/.test(n)) throw fail('O NCM tem 8 números.'); return { novo: n }; }
  if (campo === 'outro') return { novo: txt(valor, 200) || 'feito' };
  throw fail('Campo inválido.');
}

function createPendencias({ pool, bling, manualCost, enviarArquivo, logger = console, fetchFn = globalThis.fetch, pausaMs = 400, avisar = async () => {}, clientes = null, checarVideo = null } = {}) {
  const q = async (sql, p) => { const [r] = await pool.query(sql, p); return r || []; };
  const LOCAL = () => `http://127.0.0.1:${process.env.PORT || 4000}`;
  let pronto = null;
  const T = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
  const ensure = () => (pronto ||= (async () => {
    await q(`CREATE TABLE IF NOT EXISTS mdv_pendencias (id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id CHAR(36) NOT NULL, sku VARCHAR(100) NULL, campo VARCHAR(12) NOT NULL, antes VARCHAR(500) NULL, depois VARCHAR(500) NULL,
      por VARCHAR(120) NULL, estado VARCHAR(12) NOT NULL DEFAULT 'feito', tentativas INT NOT NULL DEFAULT 0, nota VARCHAR(400) NULL, reaberto TINYINT NOT NULL DEFAULT 0, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY k_prod (product_id, campo), KEY k_estado (estado)) ${T}`);
    await q(`CREATE TABLE IF NOT EXISTS mdv_pendencias_avisos (id BIGINT AUTO_INCREMENT PRIMARY KEY, product_id CHAR(36) NOT NULL, campo VARCHAR(12) NOT NULL, texto VARCHAR(300) NOT NULL, feito_em DATETIME NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, KEY k_prod (product_id)) ${T}`);
    await q(`CREATE TABLE IF NOT EXISTS mdv_pendencias_links (id BIGINT AUTO_INCREMENT PRIMARY KEY, nome VARCHAR(80) NOT NULL, hash CHAR(64) NOT NULL UNIQUE, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, usado_em DATETIME NULL, cancelado_em DATETIME NULL) ${T}`);
    await q(`CREATE TABLE IF NOT EXISTS mdv_video_check (h CHAR(40) NOT NULL PRIMARY KEY, url VARCHAR(500) NOT NULL, existe TINYINT NOT NULL, em DATETIME NOT NULL) ${T}`);
  })().catch((e) => { pronto = null; throw e; }));
  const SQL = `SELECT p.id, p.sku, p.name, p.price_cost, p.price_retail, p.weight_kg, p.dimensions, p.image_url, p.video_url, p.ncm, p.is_combo, p.is_gift, p.stock_quantity, p.sales_count, p.bling_id, p.parent_id, p.custom_fields,
      COALESCE(JSON_LENGTH(p.images), 0) AS fotos, JSON_UNQUOTE(JSON_EXTRACT(p.images, '$[0]')) AS foto, c.name AS categoria, (SELECT COUNT(*) FROM units u WHERE u.product_id = p.id) AS unidades
    FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.status = 'active' AND COALESCE(p.is_parent, 0) <> 1`;
  const envios = new Map(); // `${id}:${campo}` → { estado, erro } (arquivo em andamento)

  async function contexto(ids = null) {
    const so = ids ? ` WHERE product_id IN (${ids.map(() => '?').join(',')})` : '';
    const aceitos = new Map(); for (const r of await q(`SELECT product_id, campo, depois, reaberto FROM mdv_pendencias${so} ORDER BY id`, ids || [])) aceitos.set(`${r.product_id}:${r.campo}`, Number(r.reaberto) ? null : r.depois);
    const avisos = new Map(); for (const r of await q(`SELECT product_id, campo, texto FROM mdv_pendencias_avisos${so ? `${so} AND` : ' WHERE'} feito_em IS NULL`, ids || [])) { const k = String(r.product_id); avisos.set(k, [...(avisos.get(k) || []), r]); }
    const pecas = new Map(); for (const r of await q('SELECT pc.combo_product_id AS kit, pc.quantity AS q, p.id, p.weight_kg AS peso, p.dimensions, p.video_url FROM product_combos pc JOIN products p ON p.id = pc.child_product_id')) { const k = String(r.kit); pecas.set(k, [...(pecas.get(k) || []), r]); }
    const quebrados = new Set((await q('SELECT url FROM mdv_video_check WHERE existe = 0')).map((r) => String(r.url)));
    const kitsBling = new Set((await q('SELECT DISTINCT kit_id FROM mdv_kit_custo_pecas').catch(() => [])).map((r) => String(r.kit_id))); // kit-custo-v1: custo vem da composição do Bling, ninguém digita
    const vivo = (u) => String(u || '').trim() && !quebrados.has(String(u).trim());
    const familia = new Set(); for (const r of await q("SELECT id, parent_id, video_url FROM products WHERE video_url IS NOT NULL AND TRIM(video_url) <> ''")) if (vivo(r.video_url)) { familia.add(String(r.id)); if (r.parent_id) familia.add(String(r.parent_id)); }
    const pausados = new Map(); for (const r of await q("SELECT product_ids FROM mdv_pausa_prejuizo WHERE estado = 'pausado'").catch(() => [])) for (const id of json(r.product_ids, []) || []) pausados.set(String(id), (pausados.get(String(id)) || 0) + 1); // pausa-prejuizo-v1
    return { pausados, conferido: (id, campo) => aceitos.get(`${id}:${campo}`), avisos, pecas, quebrados, kitsBling, vivo, familia };
  }
  function linha(p, c) {
    const id = String(p.id); const pecas = c.pecas.get(id) || []; const m = medidasDe(p);
    const pend = avaliar(p, { conferido: c.conferido, avisos: c.avisos.get(id), pecas, custoDasPecas: c.kitsBling.has(id), pausados: c.pausados.get(id) || 0, videoQuebrado: c.quebrados.has(String(p.video_url || '').trim()),
      familiaTemVideo: (p.parent_id && c.familia.has(String(p.parent_id))) || pecas.some((x) => c.vivo(x.video_url)) });
    const env = {}; for (const campo of ['foto', 'video']) { const e = envios.get(`${id}:${campo}`); if (e) env[campo] = e; }
    return { id, sku: p.sku, nome: p.name, categoria: p.categoria || '', estoque: Number(p.stock_quantity) || 0, vendas: Number(p.sales_count) || 0, pausados: c.pausados.get(id) || 0, foto: p.foto && p.foto !== 'null' ? p.foto : p.image_url || null, kit: Number(p.is_combo) === 1,
      bling: p.bling_id ? `https://www.bling.com.br/produtos.php#edit/${p.bling_id}` : null, custoTravado: Number(p.unidades) > 0 || Number(p.is_combo) === 1 || c.kitsBling.has(id),
      valores: { custo: Number(p.price_cost) || 0, preco: Number(p.price_retail) || 0, peso: Math.round((Number(p.weight_kg) || 0) * 1000), medidas: m, ncm: String(p.ncm || ''), video: p.video_url || '' }, pend, envio: env };
  }
  async function lista() {
    await ensure();
    const [ps, c] = await Promise.all([q(SQL), contexto()]);
    const itens = ps.map((p) => linha(p, c)).filter((x) => Object.keys(x.pend).length || Object.keys(x.envio).length)
      .sort((a, b) => b.pausados - a.pausados || (b.estoque > 0) - (a.estoque > 0) || b.vendas - a.vendas || b.estoque - a.estoque || String(a.nome).localeCompare(String(b.nome)));
    const [[r]] = [await q("SELECT COUNT(DISTINCT product_id) AS n, SUM(estado = 'erro') AS erros FROM mdv_pendencias WHERE reaberto = 0")];
    return { itens, corrigidos: Number(r?.n) || 0, erros: Number(r?.erros) || 0 };
  }
  async function produto(id) { const [p] = await q(`${SQL} AND p.id = ?`, [txt(id, 36)]); if (!p) throw fail('Produto não encontrado.', 404); return p; }
  async function item(id) { return linha(await produto(id), await contexto([txt(id, 36)])); }

  async function registrar(p, campo, antes, depois, por, extra = {}) {
    const estado = extra.estado || (NO_BLING.has(campo) && (p.bling_id || campo === 'peso' || campo === 'medidas') ? 'pendente' : 'feito');
    await q('INSERT INTO mdv_pendencias (product_id, sku, campo, antes, depois, por, estado, nota) VALUES (?,?,?,?,?,?,?,?)', [p.id, p.sku, campo, txt(antes, 500), txt(depois, 500), txt(por, 120), estado, extra.nota || null]);
    await q('UPDATE mdv_pendencias_avisos SET feito_em = NOW() WHERE product_id = ? AND campo = ? AND feito_em IS NULL', [p.id, campo]);
  }
  async function salvar(b = {}, por = 'admin') {
    await ensure();
    const campo = String(b.campo || ''); if (!CAMPOS.includes(campo) || campo === 'foto' || campo === 'video') throw fail('Campo inválido.');
    const p = await produto(b.productId); const antes = valorAtual(p, campo);
    if (b.certo === true) { // "está certo": o valor de hoje foi conferido e fica
      if (!antes && campo !== 'outro') throw fail('Preencha o valor.');
      await registrar(p, campo, antes, antes, por, { estado: 'feito', nota: 'conferido, estava certo' });
      return { item: await item(p.id) };
    }
    const v = validar(campo, b.valor, p);
    if (v.aviso && b.confirmar !== true) throw fail(v.aviso, 409, 'confirmar');
    if (campo === 'custo') {
      const r = await manualCost.updateCost(p.id, { cost_cents: Number(v.novo), expected_cost_cents: p.price_cost == null ? null : Math.round(Number(p.price_cost)), note: `Pendências: ${txt(por, 80)}` }, { context: 'pendencias' });
      if (!r?.ok) throw fail('O custo não foi gravado.', 502);
    } else if (campo === 'preco') {
      const r = await fetchFn(`${LOCAL()}/products/prices-stock`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'x-sync-key': String(process.env.SYNC_SECRET || '') }, body: JSON.stringify([{ id: p.id, price_retail: Number(v.novo) }]) });
      const d = await r.json().catch(() => ({})); if (!r.ok || d.ok === false) throw fail(txt(d.errors?.[0]?.error || 'O preço não foi gravado.'), 502);
    } else if (campo === 'peso') {
      await q("UPDATE products SET weight_kg = ?, specs = IF(JSON_CONTAINS_PATH(COALESCE(specs, JSON_OBJECT()), 'one', '$.weight_kg'), JSON_SET(specs, '$.weight_kg', ?), specs), updated_at = CURRENT_TIMESTAMP WHERE id = ?", [Number(v.novo), Number(v.novo), p.id]);
    } else if (campo === 'medidas') {
      const m = v.medidas; const k = (n) => `$."dimensions.${n}"`;
      await q(`UPDATE products SET dimensions = JSON_OBJECT('height_cm', ?, 'width_cm', ?, 'depth_cm', ?),
        specs = IF(JSON_CONTAINS_PATH(COALESCE(specs, JSON_OBJECT()), 'one', '${k('height_cm')}'), JSON_SET(specs, '${k('height_cm')}', ?, '${k('width_cm')}', ?, '${k('depth_cm')}', ?), specs), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [m.a, m.l, m.c, m.a, m.l, m.c, p.id]);
    } else if (campo === 'ncm') await q('UPDATE products SET ncm = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [v.novo.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1.$2.$3'), p.id]);
    await registrar(p, campo, antes, v.novo, por); // nome do campo e valor aceito: a pendência não volta com o mesmo valor
    agendar();
    return { item: await item(p.id) };
  }

  /** Foto ou vídeo. Responde na hora; o envio do vídeo ao Synology corre por trás e a página pergunta como está. */
  async function arquivo({ productId, campo, buf, tipo }, por = 'admin') {
    await ensure();
    const p = await produto(productId); const k = `${p.id}:${campo}`;
    if (!buf?.length) throw fail('Arquivo vazio.');
    if (envios.get(k)?.estado === 'enviando') throw fail('Este arquivo já está sendo enviado.', 409);
    if (campo === 'foto') {
      const h = buf.subarray(0, 12); const ext = h[0] === 0xff && h[1] === 0xd8 ? 'jpg' : h.toString('latin1', 1, 4) === 'PNG' ? 'png' : h.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
      if (!ext) throw fail('A foto precisa ser JPG, PNG ou WEBP.'); if (buf.length > 15 * 1024 * 1024) throw fail('Foto com mais de 15 MB.');
      const d = await enviarArquivo(`/products/${encodeURIComponent(p.id)}/upload-image`, `foto.${ext}`, `image/${ext === 'jpg' ? 'jpeg' : ext}`, buf);
      if (!d?.url) throw fail('A foto não foi gravada.', 502);
      const [a] = await q('SELECT images FROM products WHERE id = ?', [p.id]); const l = json(a?.images, []); const fotos = [...(Array.isArray(l) ? l : []), String(d.url)];
      await q("UPDATE products SET images = ?, image_url = IF(COALESCE(image_url, '') = '', ?, image_url), updated_at = CURRENT_TIMESTAMP WHERE id = ?", [JSON.stringify(fotos), fotos[0], p.id]);
      await registrar(p, 'foto', valorAtual(p, 'foto'), d.url, por); agendar();
      return { item: await item(p.id) };
    }
    if (campo !== 'video') throw fail('Campo inválido.');
    if (buf.toString('latin1', 4, 8) !== 'ftyp') throw fail('O vídeo precisa ser MP4.');
    const sku = String(p.sku || '').replace(/\s+/g, ''); if (!sku || /[/\\?#]/.test(sku)) throw fail('SKU inválido para o nome do vídeo.');
    envios.set(k, { estado: 'enviando' });
    (async () => {
      try {
        const d = await enviarArquivo('/synology/upload?folder=videos', `${sku}.mp4`, 'video/mp4', buf);
        let s = d; for (let t = 0; t < 200 && s?.status !== 'success'; t++) { if (s?.status === 'error') throw new Error(s.error || 'o Synology recusou'); await espera(pausaMs * 5); const r = await fetchFn(`${LOCAL()}/synology/upload-status?id=${encodeURIComponent(d.uploadId)}`, { headers: { 'x-sync-key': String(process.env.SYNC_SECRET || '') } }); s = await r.json().catch(() => ({})); if (!r.ok) throw new Error(s?.error || `status ${r.status}`); }
        if (s?.status !== 'success') throw new Error('o Synology não confirmou');
        const url = String(s.url || d.url); await q('UPDATE products SET video_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [url, p.id]);
        await q('DELETE FROM mdv_video_check WHERE h = ?', [crypto.createHash('sha1').update(url).digest('hex')]);
        await registrar(p, 'video', valorAtual(p, 'video'), url, por); envios.delete(k);
      } catch (e) { envios.set(k, { estado: 'erro', erro: `Não foi: ${txt(e?.message, 150)}` }); logger.warn?.(`[${MARK}] vídeo ${p.sku}: ${e?.message}`); }
    })();
    return { item: await item(p.id) };
  }

  async function corrigidos(b = {}) {
    await ensure();
    const busca = txt(b.busca, 60); const w = busca ? 'AND (m.sku LIKE ? OR p.name LIKE ?)' : '';
    const rows = await q(`SELECT m.id, m.product_id, m.sku, p.name AS nome, m.campo, m.antes, m.depois, m.por, m.estado, m.nota, DATE_FORMAT(m.criado_em, '%d/%m %H:%i') AS quando FROM mdv_pendencias m LEFT JOIN products p ON p.id = m.product_id
      WHERE m.reaberto = 0 ${w} ORDER BY m.id DESC LIMIT 600`, busca ? [`%${busca}%`, `%${busca}%`] : []);
    const g = new Map(); for (const r of rows) { const k = String(r.product_id); if (!g.has(k)) g.set(k, { id: k, sku: r.sku, nome: r.nome, campos: [] }); g.get(k).campos.push({ id: Number(r.id), campo: r.campo, antes: r.antes, depois: r.depois, por: r.por, estado: r.estado, nota: r.nota, quando: r.quando }); }
    return { itens: [...g.values()] };
  }
  /** Volta para a lista (o valor fica; quem abrir corrige de novo). */
  async function reabrir(b = {}) {
    await ensure(); const [r] = await q('SELECT id, product_id, campo FROM mdv_pendencias WHERE id = ?', [Number(b.id) || 0]); if (!r) throw fail('Correção não encontrada.', 404);
    await q('UPDATE mdv_pendencias SET reaberto = 1 WHERE product_id = ? AND campo = ?', [r.product_id, r.campo]);
    await q('INSERT INTO mdv_pendencias_avisos (product_id, campo, texto) VALUES (?,?,?)', [r.product_id, r.campo, 'reaberto para corrigir']);
    return { ok: true };
  }
  async function tentarDeNovo(b = {}) { await ensure(); await q("UPDATE mdv_pendencias SET estado = 'pendente', tentativas = 0, nota = NULL WHERE id = ? AND estado = 'erro'", [Number(b.id) || 0]); agendar(); return { ok: true }; }

  // ---------- agente de correção ----------
  const okB = (r) => r && r.status >= 200 && r.status < 300;
  const erroB = (r) => { const e = r?.json?.error || {}; return txt([e.description || e.message || `Bling respondeu ${r?.status}`, ...(Array.isArray(e.fields) ? e.fields.map((f) => f?.msg) : [])].filter(Boolean).join(' '), 200); };
  const chamar = async (fn, serve = okB) => { let r; for (let t = 0; t < 4; t++) { await espera(t ? pausaMs * 3 * t : pausaMs); r = await fn(); if (serve(r) || ![429, 200, 500, 502, 503, 504].includes(r?.status)) return r; } return r; };
  /** Campos do Bling a partir do que está HOJE no MdV. Pura. */
  function extraBling(p, campos, d) {
    const x = {}; const m = medidasDe(p); const kg = Number(p.weight_kg) || 0;
    if (campos.has('preco') && Number(p.price_retail) > 0) x.preco = Number(p.price_retail) / 100;
    if (campos.has('peso') && kg > 0) { x.pesoBruto = kg; x.pesoLiquido = kg; }
    if (campos.has('medidas') && m.a) x.dimensoes = { ...(d.dimensoes || {}), altura: m.a, largura: m.l, profundidade: m.c, unidadeMedida: 1 };
    if (campos.has('ncm') && p.ncm) x.tributacao = { ...(d.tributacao || {}), ncm: p.ncm };
    if (campos.has('foto') && p.foto && !temFoto(d)) x.midia = { ...(d.midia?.video ? { video: d.midia.video } : {}), imagens: { imagensURL: [{ link: p.foto }] } }; // 1 foto por produto no Bling
    return x;
  }
  async function levarAoBling(p, campos) {
    const notas = {}; if (!p.bling_id) { for (const c of campos) notas[c] = 'só no MdV (produto sem ligação com o Bling)'; return notas; }
    const doPut = new Set([...campos].filter((c) => c !== 'custo'));
    if (doPut.size) {
      const g = await chamar(() => bling.get(`produtos/${p.bling_id}`), (r) => okB(r) && r.json?.data?.id); const d = g?.json?.data;
      if (!d?.id) throw new Error(`não li o produto: ${erroB(g)}`);
      const x = extraBling(p, doPut, d);
      if (Object.keys(x).length) { const r = await chamar(() => bling.put(`produtos/${p.bling_id}`, paraPut(d, x))); if (!okB(r)) throw new Error(erroB(r)); }
      for (const c of doPut) notas[c] = 'gravado no Bling';
    }
    if (campos.has('custo')) { // o custo do Bling mora no fornecedor do produto; o preço de compra é do dono e não muda
      const g = await chamar(() => bling.get(`produtos/fornecedores?idProduto=${p.bling_id}`)); if (!okB(g)) throw new Error(erroB(g));
      const l = Array.isArray(g.json?.data) ? g.json.data : []; const f = l.find((y) => y.padrao) || l[0];
      if (!f) notas.custo = 'só no MdV (sem fornecedor no Bling)';
      else {
        const r = await chamar(() => bling.put(`produtos/fornecedores/${f.id}`, { descricao: f.descricao || '', codigo: f.codigo || '', precoCusto: Number(p.price_cost) / 100, precoCompra: Number(f.precoCompra) || 0, padrao: f.padrao !== false, produto: { id: Number(p.bling_id) }, fornecedor: { id: Number(f.fornecedor?.id) || 0 }, ...(f.garantia != null ? { garantia: f.garantia } : {}) }));
        if (!okB(r)) throw new Error(erroB(r)); notas.custo = 'gravado no Bling';
      }
    }
    return notas;
  }
  /** Peso e medidas nos anúncios do próprio produto (Shopee nas duas contas e TikTok). */
  async function levarAosAnuncios(p, campos) {
    if (!campos.has('peso') && !campos.has('medidas')) return null;
    const cl = clientes || (clientes = (() => { const k = require('./kitPesoAuto.cjs'); return { shopee: k.clienteShopee({ fetchImpl: fetchFn }), tiktok: k.clienteTikTok({ pool, fetchImpl: fetchFn }) }; })());
    const kg = Number(p.weight_kg) || 0; const m = medidasDe(p); const cm = (n) => Math.max(1, Math.ceil(n)); let n = 0; const erros = [];
    for (const s of await q("SELECT connection_id AS conta, shopee_item_id AS item FROM shopee_products WHERE product_id = ? AND shopee_item_id > 0 AND COALESCE(shopee_model_id, 0) = 0 AND COALESCE(status, '') <> 'deleted'", [p.id])) {
      try { await espera(pausaMs); const conta = String(s.conta || 'primary'); const it = await cl.shopee.ler(conta, s.item); if (!it || !/^(NORMAL|UNLIST)$/.test(it.item_status || 'NORMAL')) continue;
        await cl.shopee.editar(conta, it, { ...(campos.has('peso') && kg ? { weight: kg } : {}), ...(campos.has('medidas') && m.a ? { dimension: { package_height: cm(m.a), package_width: cm(m.l), package_length: cm(m.c) } } : {}) }); n++; } catch (e) { erros.push(e.message); }
    }
    for (const t of await q("SELECT tiktok_product_id AS id FROM tiktok_shop_products WHERE product_id = ? AND tiktok_product_id IS NOT NULL AND UPPER(COALESCE(status, '')) IN ('ACTIVATE', 'SELLER_DEACTIVATED')", [p.id])) {
      try { await espera(pausaMs); await cl.tiktok('POST', `/product/202309/products/${encodeURIComponent(String(t.id))}/partial_edit`, { ...(campos.has('peso') && kg ? { package_weight: { unit: 'KILOGRAM', value: String(kg) } } : {}),
        ...(campos.has('medidas') && m.a ? { package_dimensions: { unit: 'CENTIMETER', height: String(cm(m.a)), width: String(cm(m.l)), length: String(cm(m.c)) } } : {}) }); n++; } catch (e) { erros.push(e.message); }
    }
    if (erros.length) throw new Error(txt(erros[0], 200));
    return n;
  }
  let rodando = false; let relogio = null;
  async function rodada() {
    if (rodando) return { pulou: true }; rodando = true; const res = { produtos: 0, erros: [] };
    try {
      await ensure();
      const rows = await q("SELECT id, product_id, sku, campo, tentativas FROM mdv_pendencias WHERE estado = 'pendente' ORDER BY id LIMIT 200");
      const g = new Map(); for (const r of rows) { const k = String(r.product_id); g.set(k, [...(g.get(k) || []), r]); }
      for (const [id, ls] of g) {
        const campos = new Set(ls.map((l) => l.campo)); const ids = ls.map((l) => l.id); const marca = (sql, a) => q(`UPDATE mdv_pendencias SET ${sql} WHERE id IN (${ids.map(() => '?').join(',')})`, [...a, ...ids]);
        try {
          const p = await produto(id); const notas = await levarAoBling(p, campos); const n = await levarAosAnuncios(p, campos);
          for (const l of ls) await q("UPDATE mdv_pendencias SET estado = 'feito', nota = ? WHERE id = ?", [txt(`${notas[l.campo] || 'gravado'}${n && (l.campo === 'peso' || l.campo === 'medidas') ? ` e em ${n} anúncio(s)` : ''}`, 400), l.id]);
          res.produtos++;
        } catch (e) {
          const t = Math.max(...ls.map((l) => Number(l.tentativas) || 0)) + 1; const acabou = t >= MAX_TENTATIVAS || e?.statusCode === 404;
          await marca('tentativas = ?, nota = ?, estado = ?', [t, txt(e?.message, 380), acabou ? 'erro' : 'pendente']);
          if (acabou) res.erros.push({ sku: ls[0].sku, campos: [...campos].map((c) => NOME_CAMPO[c]).join(', '), erro: txt(e?.message, 160) });
        }
      }
      if (res.erros.length) await avisar('precisa', ['📥 *Precisa de você*', '', '🧾 *Correção que não entrou no Bling ou no anúncio*', ...res.erros.slice(0, 10).flatMap((x) => ['', x.sku, `Campo: ${x.campos}`, `Motivo: ${x.erro}`]), '', 'No MdV já está certo.', 'Correção: abra Pendências › Corrigidos e toque em Tentar de novo.']);
      return res;
    } finally { rodando = false; }
  }
  const tic = () => rodada().catch((e) => logger.warn?.(`[${MARK}] ${e?.message || e}`));
  function agendar() { if (process.env.MDV_TESTE || relogio) return; relogio = setTimeout(() => { relogio = null; tic(); }, 8000); relogio.unref?.(); } // junta o que a pessoa preenche em seguida

  /** Vídeos cadastrados que não abrem (404). Erro de rede não conta. */
  async function conferirVideos() {
    await ensure(); const ver = checarVideo || require('./videoUrlCheck.cjs').createVideoUrlChecker({ fetchImpl: fetchFn, timeoutMs: 8000 });
    const urls = (await q("SELECT DISTINCT TRIM(video_url) AS u FROM products WHERE status = 'active' AND video_url LIKE ?", [`${HOST_VIDEO}%`])).map((r) => String(r.u)); let i = 0; let fora = 0;
    await Promise.all([1, 2, 3, 4].map(async () => { while (i < urls.length) { const u = urls[i++]; const r = await ver(u); if (r.transient || r.invalid) continue; if (!r.exists) fora++;
      await q('INSERT INTO mdv_video_check (h, url, existe, em) VALUES (?,?,?,NOW()) ON DUPLICATE KEY UPDATE existe = VALUES(existe), em = NOW()', [crypto.createHash('sha1').update(u).digest('hex'), u, r.exists ? 1 : 0]); } }));
    await q('DELETE FROM mdv_video_check WHERE em < NOW() - INTERVAL 3 DAY'); return { vistos: urls.length, fora };
  }

  // ---------- link de quem vai preencher ----------
  const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
  async function criarLink(b = {}) { await ensure(); const nome = txt(b.nome, 80); if (nome.length < 2) throw fail('Informe o nome de quem vai preencher.'); const t = crypto.randomBytes(24).toString('base64url'); await q('INSERT INTO mdv_pendencias_links (nome, hash) VALUES (?,?)', [nome, hash(t)]); return { nome, codigo: t }; }
  async function links() { await ensure(); return { links: await q("SELECT id, nome, DATE_FORMAT(criado_em, '%d/%m/%Y') AS criado, DATE_FORMAT(usado_em, '%d/%m %H:%i') AS usado FROM mdv_pendencias_links WHERE cancelado_em IS NULL ORDER BY id DESC") }; }
  async function cancelarLink(b = {}) { await ensure(); await q('UPDATE mdv_pendencias_links SET cancelado_em = NOW() WHERE id = ?', [Number(b.id) || 0]); return links(); }
  async function doLink(t) { if (!/^[\w-]{32}$/.test(String(t || ''))) return null; await ensure(); const [r] = await q('SELECT id, nome FROM mdv_pendencias_links WHERE hash = ? AND cancelado_em IS NULL', [hash(t)]); if (!r) return null; q('UPDATE mdv_pendencias_links SET usado_em = NOW() WHERE id = ?', [r.id]).catch(() => {}); return r.nome; }

  function register(fastify, { requireAdminBearerToken } = {}) {
    if (typeof requireAdminBearerToken !== 'function') throw new Error(`${MARK}: falta a trava de administrador`);
    const admin = { preHandler: requireAdminBearerToken };
    const quemPode = { preHandler: async (req, reply) => { const nome = await doLink(req.headers['x-pendencias']).catch(() => null); if (nome) { req.pendPor = nome; return undefined; } if (req.headers['x-pendencias']) return reply.code(401).send({ error: 'Este link não vale mais. Peça um novo.' }); return requireAdminBearerToken(req, reply); } };
    const r = (fn) => async (req, reply) => { reply.header('Cache-Control', 'no-store'); try { return await fn(req); } catch (e) { const st = e?.statusCode || 500; if (st >= 500) logger.error?.(`[${MARK}] ${e?.message || e}`); return reply.code(st).send({ error: e?.statusCode ? e.message : 'Não consegui agora. Tente de novo.', ...(e?.code === 'confirmar' ? { confirmar: true } : {}) }); } };
    const por = (req) => req.pendPor || 'dono';
    fastify.get('/pendencias/lista', quemPode, r(async (req) => ({ ...(await lista()), quem: req.pendPor || null })));
    fastify.get('/pendencias/item', quemPode, r(async (req) => ({ item: await item(req.query?.productId) })));
    fastify.get('/pendencias/corrigidos', quemPode, r((req) => corrigidos(req.query || {})));
    fastify.post('/pendencias/salvar', quemPode, r((req) => salvar(req.body || {}, por(req))));
    fastify.post('/pendencias/reabrir', quemPode, r((req) => reabrir(req.body || {})));
    fastify.post('/pendencias/tentar', quemPode, r((req) => tentarDeNovo(req.body || {})));
    fastify.post('/pendencias/arquivo', quemPode, r(async (req) => { const f = await req.file({ limits: { fileSize: 200 * 1024 * 1024, files: 1 } }); if (!f) throw fail('Escolha o arquivo.'); let buf; try { buf = await f.toBuffer(); } catch { throw fail('Arquivo grande demais (até 200 MB).', 413); } return arquivo({ productId: req.query?.productId, campo: req.query?.campo, buf }, por(req)); }));
    fastify.get('/admin/pendencias/links', admin, r(links));
    fastify.post('/admin/pendencias/links', admin, r((req) => criarLink(req.body || {})));
    fastify.post('/admin/pendencias/links/cancelar', admin, r((req) => cancelarLink(req.body || {})));
    if (!process.env.MDV_TESTE && !register.on) {
      register.on = true; const v = () => conferirVideos().catch((e) => logger.warn?.(`[${MARK}] vídeos: ${e?.message}`));
      setInterval(tic, 60e3).unref?.(); setTimeout(v, 60e3).unref?.(); setInterval(v, 12 * 3600e3).unref?.();
    }
  }
  return { lista, item, salvar, arquivo, corrigidos, reabrir, tentarDeNovo, rodada, conferirVideos, criarLink, links, cancelarLink, doLink, register, envios, ensure };
}
module.exports = { MARK, avaliar, validar, valorAtual, createPendencias };
