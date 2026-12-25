'use strict';
// agent-ml-publish-v1 (07/12/2026, decisão do dono): a Lia do Lançamento (painel do CCE, Parte B) publica no Mercado Livre
// o anúncio que o dono APROVOU, em dois tipos: clássico (gold_special) e premium (gold_pro). Mesma chave do monitor (x-agent-key).
// - POST /agent/monitor/ml/publicar  body {propostaId, listingType, productId, sku, payload, descricao, aprovacao:{por, em}}
// - POST /agent/monitor/ml/descricao/aplicar body {propostaId, itemId, descricao, aprovacao} (Débora: só texto, só anúncio ligado ao MdV)
// - POST /agent/monitor/ml/fotos/aplicar body {productId, itemId, complementares?, simular?, propostaId, aprovacao} (agent-ml-fotos-v1, 08/12/2026:
//   regra do dono "foto nova do cadastro vai para o anúncio": as fotos do produto no MdV + as complementares; nunca menos fotos que o anúncio tem;
//   só anúncio ligado AO MESMO produto; catálogo não; simular = só conta MdV × ML, sem escrever)
// Decisões do dono: publica na hora em que aprova; entra ATIVO; frete Mercado Envios (me2); os dois tipos dividem o estoque
// (os agentes de estoque cuidam). Conta: a principal (mercado_livre_settings), a mesma das vendas.
// Travas (cada uma reprova antes de qualquer escrita no ML):
// - sem aprovação registrada (quem e quando) não publica;
// - produto ativo, SKU igual, vendável (não pai/virtual/brinde/kit), com estoque; nunca celular, tablet, IMEI ou serial
//   (mesmo motivoExclusao da Parte A);
// - preço nunca abaixo do preço da loja nem do custo; quantidade nunca acima do estoque do MdV;
// - /items/validate antes do POST;
// - um registro por proposta + tipo (agent_ml_publications): repetir devolve o mesmo anúncio; envio que caiu sem resposta
//   NÃO é reenviado sozinho (pode ter criado o anúncio): fica para conferir na conta;
// - mesmo produto + tipo já publicado por outra proposta = recusa (evita anúncio repetido).
// Depois do POST: liga o anúncio ao produto (mercado_livre_products, para a sincronização de estoque) e grava a descrição.
const { atributosParaMl, motivoExclusao, faltaParaAnunciar, travaSoMl } = require('./agentMercadoLivreDraft.cjs');
const { listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1: lê marketplace_nao_postar
const { comboColunasSql, estoqueEfetivo } = require('./mercadoLivrePublication.cjs'); // kit-um-produto-v1

const TIPOS = ['gold_special', 'gold_pro'];
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const centavos = (v) => Math.round(Number(v) * 100);
const texto = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function ensureSchema(db) {
  await db.query(`CREATE TABLE IF NOT EXISTS agent_ml_publications (
    proposta_id VARCHAR(80) NOT NULL, listing_type VARCHAR(20) NOT NULL, product_id CHAR(36) NOT NULL, sku VARCHAR(255) NOT NULL,
    status VARCHAR(20) NOT NULL, item_id VARCHAR(40) NULL, permalink VARCHAR(500) NULL, aprovado_por VARCHAR(200) NOT NULL,
    aprovado_em VARCHAR(40) NOT NULL, erro VARCHAR(500) NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (proposta_id, listing_type), KEY idx_agent_ml_pub_produto (product_id, listing_type)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  // ml-teto-v1: teto do anúncio no vínculo (MySQL 8 não tem ADD COLUMN IF NOT EXISTS)
  try { await db.query('ALTER TABLE mercado_livre_products ADD COLUMN max_quantity INT NULL'); } catch (e) { if (!/Duplicate column/i.test(String(e?.message))) throw e; }
}
// ml-teto-v1 (09/12/2026, dono: combos "no máximo 3 por cor"): anúncio de combo de VÁRIOS produtos (película + capa) nasce com teto;
// a atualização de estoque do Bling (mercadoLivreServer) e o Miguel respeitam. Padrão 3 (MDV_COMBOS_MAX_ML).
const TETO_COMBO = (() => { const n = Number.parseInt(process.env.MDV_COMBOS_MAX_ML, 10); return n >= 1 && n <= 1000 ? n : 3; })();

function createAgentMlPublish({ pool, request }) {
  let pronto = null;
  const schema = () => (pronto ||= ensureSchema(pool).catch((e) => { pronto = null; throw e; }));

  async function conferir(body) {
    const propostaId = texto(body.propostaId, 80);
    if (!propostaId) throw fail('Falta a proposta.');
    const listingType = String(body.listingType || '');
    if (!TIPOS.includes(listingType)) throw fail('Tipo de anúncio inválido (gold_special ou gold_pro).');
    const por = texto(body.aprovacao?.por, 200), em = texto(body.aprovacao?.em, 40);
    if (!por || !em || Number.isNaN(Date.parse(em))) throw fail('Sem a aprovação do dono (quem e quando) não publica.');
    const productId = String(body.productId || '');
    if (!/^[a-f0-9-]{36}$/i.test(productId)) throw fail('Produto inválido.');
    const p = body.payload;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw fail('Falta o anúncio.');
    const [[produto]] = await pool.query(`SELECT id, sku, name, status, is_parent, is_virtual, is_gift, is_combo, stock_quantity, ${comboColunasSql('products')},
      price_retail, price_cost, category_id, specs, images, image_url FROM products WHERE id = ? LIMIT 1`, [productId]);
    if (!produto) throw fail('Produto não encontrado.', 404);
    if (!produto.sku || produto.sku !== body.sku) throw fail('O SKU do produto mudou desde o rascunho.', 409);
    const [cats] = await pool.query('SELECT id, name, parent_id FROM categories');
    const [[uni]] = await pool.query('SELECT COUNT(*) AS n FROM units WHERE product_id = ?', [productId]);
    const naoPostar = new Set((await listaNaoPostar(async (sql, args) => (await pool.query(sql, args))[0] || [])).map((x) => String(x.product_id))); // nao-postar-v1
    const exclusao = motivoExclusao(produto, { categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map([[String(productId), Number(uni?.n || 0)]]), naoPostar }) || travaSoMl(produto);
    if (exclusao) throw fail(`Não publica: ${exclusao}.`);
    const falta = faltaParaAnunciar(produto);
    if (falta) throw fail(`Não publica: ${falta}.`);
    const precoCent = centavos(p.price);
    if (!(precoCent > 0)) throw fail('Preço inválido.');
    if (precoCent < Number(produto.price_retail)) throw fail('Preço abaixo do preço da loja.');
    if (precoCent <= Number(produto.price_cost)) throw fail('Preço não cobre o custo.');
    const estoque = Math.trunc(estoqueEfetivo(produto)); // kit-um-produto-v1: kit de um produto = avulsas ÷ N
    const quantidade = Math.max(1, Math.min(estoque, Math.trunc(Number(p.available_quantity) || 1)));
    const titulo = texto(p.title, 120), categoria = String(p.category_id || '');
    if (!titulo) throw fail('Falta o título.');
    if (!/^MLB\d+$/.test(categoria)) throw fail('Categoria inválida.');
    const fotos = (Array.isArray(p.pictures) ? p.pictures : []).map((f) => String(f?.source || '')).filter((u) => /^https:\/\//.test(u)).slice(0, 12);
    if (!fotos.length) throw fail('Sem foto não publica.');
    const atributos = atributosParaMl(p.attributes).filter((a) => a && /^[A-Z0-9_]{1,60}$/.test(String(a.id || '')) && a.id !== 'SELLER_SKU');
    const payload = {
      title: titulo, category_id: categoria, price: precoCent / 100, currency_id: 'BRL', available_quantity: quantidade,
      buying_mode: 'buy_it_now', condition: p.condition === 'used' ? 'used' : 'new', listing_type_id: listingType,
      pictures: fotos.map((source) => ({ source })),
      attributes: [...atributos, { id: 'SELLER_SKU', value_name: produto.sku }],
      shipping: { mode: 'me2', local_pick_up: false, free_shipping: precoCent >= 7900 },
    };
    return { propostaId, listingType, por, em, produto, payload, descricao: texto(body.descricao, 50000) };
  }

  async function descricaoNoMl(itemId, descricao) {
    if (!descricao) return;
    let atual = null;
    try { atual = await request(`/items/${itemId}/description`); } catch (e) { if (e?.remoteStatus !== 404) throw e; }
    if (atual?.plain_text === descricao) return;
    await request(`/items/${itemId}/description`, { method: atual?.plain_text ? 'PUT' : 'POST', body: JSON.stringify({ plain_text: descricao }) });
  }

  async function publicar(body = {}) {
    await schema();
    const c = await conferir(body);
    const conn = await pool.getConnection();
    let travado = false;
    try {
      const [l] = await conn.query("SELECT GET_LOCK('mdv_agent_ml_publish', 0) AS acquired");
      travado = Number(l?.[0]?.acquired) === 1;
      if (!travado) throw fail('Outra publicação está em andamento. Tente de novo em instantes.', 409);
      const [[reg]] = await conn.query('SELECT status, item_id, permalink FROM agent_ml_publications WHERE proposta_id = ? AND listing_type = ? LIMIT 1', [c.propostaId, c.listingType]);
      if (reg?.status === 'publicado') return { itemId: reg.item_id, permalink: reg.permalink, listingType: c.listingType, jaPublicado: true };
      if (reg && !reg.item_id) throw fail('Um envio anterior desta proposta ficou sem resposta do ML: confira a conta antes de tentar de novo.', 409);
      let itemId = reg?.item_id || null, permalink = reg?.permalink || null;
      if (!itemId) {
        const [outro] = await conn.query('SELECT item_id FROM agent_ml_publications WHERE product_id = ? AND listing_type = ? AND proposta_id <> ? AND item_id IS NOT NULL', [c.produto.id, c.listingType, c.propostaId]);
        if (outro.length) throw fail(`Este produto já tem anúncio ${c.listingType === 'gold_pro' ? 'premium' : 'clássico'} publicado pela equipe (${outro[0].item_id}).`, 409);
        // Conta no modelo novo do ML (tag user_product_seller): family_name no lugar do title (mesma regra do validar da Parte A
        // e do modeOf da publicação). Sem isso o ML responde body.required_fields (caso real #204, 07/12).
        const eu = await request('/users/me').catch(() => null);
        if (Array.isArray(eu?.tags) && eu.tags.includes('user_product_seller')) { const { title, ...resto } = c.payload; c.payload = { ...resto, family_name: title }; }
        await request('/items/validate', { method: 'POST', body: JSON.stringify(c.payload) });
        await conn.query(`INSERT INTO agent_ml_publications (proposta_id, listing_type, product_id, sku, aprovado_por, aprovado_em, status)
          VALUES (?, ?, ?, ?, ?, ?, 'enviando')`, [c.propostaId, c.listingType, c.produto.id, c.produto.sku, c.por, c.em]);
        // A partir daqui, um timeout não pode gerar um segundo POST automático.
        const criado = await request('/items', { method: 'POST', body: JSON.stringify(c.payload) });
        if (!/^MLB\d+$/.test(String(criado?.id || ''))) throw fail('Resposta inconclusiva do ML: confira a conta.', 502);
        itemId = criado.id;
        permalink = /^https:\/\//.test(String(criado.permalink || '')) ? criado.permalink : `https://produto.mercadolivre.com.br/MLB-${itemId.slice(3)}`;
        await conn.query('UPDATE agent_ml_publications SET status = ?, item_id = ?, permalink = ? WHERE proposta_id = ? AND listing_type = ?', ['criado', itemId, permalink, c.propostaId, c.listingType]);
      }
      await conn.query("INSERT IGNORE INTO mercado_livre_products (product_id, item_id, variation_id, seller_sku) VALUES (?, ?, '', ?)", [c.produto.id, itemId, c.produto.sku]);
      if (Number(c.produto.is_combo) === 1 && Number(c.produto.combo_filhos) > 1) // ml-teto-v1
        await conn.query("UPDATE mercado_livre_products SET max_quantity = ? WHERE product_id = ? AND item_id = ? AND variation_id = ''", [TETO_COMBO, c.produto.id, itemId]);
      await descricaoNoMl(itemId, c.descricao);
      await conn.query('UPDATE agent_ml_publications SET status = ?, item_id = ?, permalink = ? WHERE proposta_id = ? AND listing_type = ?', ['publicado', itemId, permalink, c.propostaId, c.listingType]);
      return { itemId, permalink, listingType: c.listingType, jaPublicado: false };
    } finally {
      if (travado) await conn.query("SELECT RELEASE_LOCK('mdv_agent_ml_publish')").catch(() => {});
      conn.release();
    }
  }
  // Débora da Descrição: descrição nova aprovada pelo dono num anúncio JÁ publicado (só o texto; nada de preço, título ou estoque).
  async function aplicarDescricao(body = {}) {
    const propostaId = texto(body.propostaId, 80), itemId = String(body.itemId || ''), descricao = texto(body.descricao, 50000);
    const por = texto(body.aprovacao?.por, 200), em = texto(body.aprovacao?.em, 40);
    if (!propostaId) throw fail('Falta a proposta.');
    if (!por || !em || Number.isNaN(Date.parse(em))) throw fail('Sem a aprovação do dono (quem e quando) não aplica.');
    if (!/^MLB\d+$/.test(itemId)) throw fail('Anúncio inválido.');
    if (!descricao) throw fail('Descrição vazia.');
    const [ligado] = await pool.query('SELECT product_id FROM mercado_livre_products WHERE item_id = ? LIMIT 1', [itemId]);
    if (!ligado.length) throw fail('Este anúncio não está ligado a um produto do MdV: não mexo.', 409);
    // Anúncio de catálogo: o ML não deixa mudar a descrição (caso real #219, 07/12: virava 502 a cada tentativa).
    const item = await request(`/items/${itemId}?attributes=id,catalog_listing`);
    if (item?.catalog_listing === true) throw fail('Anúncio de catálogo: o ML não deixa mudar a descrição dele.', 409);
    await descricaoNoMl(itemId, descricao);
    return { itemId, aplicada: true };
  }
  // agent-ml-fotos-v1: fotos do cadastro do MdV no anúncio já publicado (o dono subiu foto nova no MdV).
  async function aplicarFotos(body = {}) {
    const productId = String(body.productId || ''), itemId = String(body.itemId || '');
    if (!/^[a-f0-9-]{36}$/i.test(productId)) throw fail('Produto inválido.');
    if (!/^MLB\d+$/.test(itemId)) throw fail('Anúncio inválido.');
    const [ligado] = await pool.query('SELECT product_id FROM mercado_livre_products WHERE item_id = ? LIMIT 5', [itemId]);
    if (!ligado.some((x) => String(x.product_id) === productId)) throw fail('Este anúncio não está ligado a este produto do MdV: não mexo.', 409);
    const [[produto]] = await pool.query('SELECT id, images, image_url FROM products WHERE id = ? LIMIT 1', [productId]);
    if (!produto) throw fail('Produto não encontrado.', 404);
    let lista = [];
    try { lista = typeof produto.images === 'string' ? JSON.parse(produto.images || '[]') : (produto.images || []); } catch { lista = []; }
    const fotos = [...new Set((Array.isArray(lista) ? lista : []).filter((u) => typeof u === 'string' && /^https:\/\//.test(u)))];
    if (!fotos.length && /^https:\/\//.test(String(produto.image_url || ''))) fotos.push(produto.image_url);
    const comp = (Array.isArray(body.complementares) ? body.complementares : []).filter((u) => typeof u === 'string' && /^https:\/\//.test(u) && !fotos.includes(u)).slice(0, 4);
    const item = await request(`/items/${itemId}?attributes=id,catalog_listing,pictures`);
    const ml = Array.isArray(item?.pictures) ? item.pictures.length : 0;
    if (body.simular === true) return { itemId, mdv: fotos.length, ml, simular: true };
    const por = texto(body.aprovacao?.por, 200), em = texto(body.aprovacao?.em, 40);
    if (!por || !em || Number.isNaN(Date.parse(em))) throw fail('Sem a aprovação (quem e quando) não troca as fotos.');
    if (item?.catalog_listing === true) throw fail('Anúncio de catálogo: as fotos são do catálogo do ML.', 409);
    const novas = [...fotos, ...comp].slice(0, 10);
    if (!fotos.length) throw fail('O produto não tem foto no MdV.', 409);
    if (novas.length < ml) throw fail(`O anúncio ficaria com menos fotos (${novas.length} de ${ml}): não troco.`, 409);
    await request(`/items/${itemId}`, { method: 'PUT', body: JSON.stringify({ pictures: novas.map((source) => ({ source })) }) });
    return { itemId, fotos: novas.length, antes: ml, aplicada: true };
  }
  return { publicar, conferir, aplicarDescricao, aplicarFotos };
}

function registerAgentMlPublishRoutes(fastify, { pool, authorize, request }) {
  if (typeof authorize !== 'function') throw new Error('agent-ml-publish: falta authorize');
  const api = createAgentMlPublish({ pool, request });
  fastify.post('/agent/monitor/ml/publicar', async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    reply.header('Cache-Control', 'no-store');
    try { return await api.publicar(req.body || {}); }
    catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      if (error?.remoteStatus) return reply.code(502).send({ error: `O Mercado Livre não respondeu (status ${Number(error.remoteStatus) || 0}): ${String(error.message || '').slice(0, 200)}` });
      console.error('[agent-ml-publish] falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha ao publicar no ML.' });
    }
  });
  fastify.post('/agent/monitor/ml/descricao/aplicar', async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    reply.header('Cache-Control', 'no-store');
    try { return await api.aplicarDescricao(req.body || {}); }
    catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      if (error?.remoteStatus) return reply.code(502).send({ error: `O Mercado Livre não respondeu (status ${Number(error.remoteStatus) || 0}).` });
      console.error('[agent-ml-publish] descrição falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha ao aplicar a descrição no ML.' });
    }
  });
  fastify.post('/agent/monitor/ml/fotos/aplicar', async (req, reply) => { // agent-ml-fotos-v1
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    reply.header('Cache-Control', 'no-store');
    try { return await api.aplicarFotos(req.body || {}); }
    catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      if (error?.remoteStatus) return reply.code(502).send({ error: `O Mercado Livre não respondeu (status ${Number(error.remoteStatus) || 0}): ${String(error.message || '').slice(0, 200)}` });
      console.error('[agent-ml-publish] fotos falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha ao trocar as fotos no ML.' });
    }
  });
  return api;
}

module.exports = { TIPOS, createAgentMlPublish, registerAgentMlPublishRoutes };
