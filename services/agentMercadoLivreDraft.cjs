'use strict';

// agent-ml-draft-v1 (06/12/2026): rotas do monitor ML para a equipe de anúncios do painel do CCE (Parte A: só rascunho).
// Aprovado pelo dono. Mesma chave do monitor (MDV_MONITOR_KEY no cabeçalho x-agent-key).
// - GET  /agent/monitor/ml/candidatos?limite=20 → produtos do MdV que podem virar anúncio no ML
// - GET  /agent/monitor/ml/base?productId=     → rascunho base do cadastro (porta do createDraft de mercadoLivrePreparation.ts)
// - POST /agent/monitor/ml/categoria           → preditor de categoria do ML + atributos obrigatórios
// - GET  /agent/monitor/ml/referencia?q=&categoria= → anúncios parecidos do catálogo e dos mais vendidos (máx. 10);
//   sem preço nenhum → 200 com {itens: [], aviso} (agent-ml-draft-v2)
// - POST /agent/monitor/ml/custos              → comissão, taxa fixa, frete do vendedor e líquido
// - POST /agent/monitor/ml/validar             → só /items/validate (nunca publica)
// agent-ml-draft-v4 (07/12/2026, decisões do dono):
// - custos aceita {precos: [...]} (até 12) e responde {opcoes, limites, listingType}; cache de 10 min por preço na rota.
//   Por quê: o Paulo testa vários preços (subir R$ 1 pode mudar a faixa do ML) sem martelar o ML.
// - categoria traz `compatibilidade` (atributos COMPATIBLE_* opcionais e editáveis). Por quê: a marca do aparelho vai lá, não na marca do produto.
// - base traz `original` (specs.original no cadastro). Por quê: marca famosa no atributo Marca só com o produto marcado como original.
// agent-ml-certificacao-v1 (09/12/2026, dono): "só podemos postar o que não precisa de certificação (Anatel, Inmetro, Anvisa), a não ser que tenhamos".
// - categoria traz `certificacoes`: os atributos de certificação que a categoria mostra (Anatel/Inmetro/Anvisa), mesmo sem a tag required.
//   Por quê: o ML não exige na publicação, mas derruba e penaliza depois (caso do dono 08/12).
// - base traz `certificacoes` do cadastro (specs.certificacoes.{anatel|inmetro|anvisa} = {numero, fonte}) e já põe o número no atributo do ML.
// - POST /agent/monitor/ml/certificacao grava o número achado (agentMercadoLivreCertificacao.cjs). Mesmo registro: o deploy leva junto.
// agent-ml-video-v1 (07/12/2026): base traz `video` ({url, sku, origem} ou null) pelo agentMercadoLivreVideo.cjs (só leitura).
// Regras do dono:
// - Conta: a principal (a de mercado_livre_settings, a mesma das vendas).
// - Nada é publicado: este módulo só faz GET e POST /items/validate. Nunca POST /items (tmp-tests/agent-ml-draft.test.cjs prova).
// - Celular, tablet e item com IMEI ou unidade serializada ficam fora, pela regra do sistema
//   (components/products/productCardStatus.js: categorias Smartphones/Tablet/Tablets e IMEI/serial no cadastro;
//   services/products.ts: categoria com CELULAR/SMARTPHONE/TABLET/RECEPTOR; tabela units) e, por segurança,
//   pelos filhos dessas categorias e pelo nome. Na dúvida, exclui.
// - Decisão do dono (06/12): o filtro pelo NOME (redmi, iphone, galaxy...) só vale fora das categorias de acessório
//   (ACCESSORY_CATEGORY_IDS), para "Capinha Redmi Note 15" entrar. As outras barreiras valem também no acessório.
// - Sem dado de cliente: as consultas só leem produto, categoria, unidade (contagem), vínculo e quantidade vendida.
// - Dinheiro: o banco guarda centavos; as rotas recebem e devolvem reais (número, 2 casas).

const { publicProduct, catalogMeasures, officialFees, createPublicationHandlers, comboFixo, estoqueEfetivo, comboColunasSql } = require('./mercadoLivrePublication.cjs');
const { listaNaoPostar } = require('./naoPostar.cjs'); // nao-postar-pilhas-v1: lê marketplace_nao_postar
const { createVideoResolver } = require('./agentMercadoLivreVideo.cjs');
const { brandWarrantySql } = require('./brandWarranty.cjs'); // brand-warranty-phone-v1

const MARK = 'agent-ml-draft-v1';
// Aparelhos vendidos por unidade (IMEI/serial). Igual a components/products/productCardStatus.js (tablet-as-phone-v1).
const SERIALIZED_DEVICE_CATEGORY_IDS = new Set([
  '8b7c4852-c195-4527-8fd7-c3cc2debda42', // Smartphones
  'fd2b4b01-e8d7-4085-848e-18176aa58a66', // Tablet
  '4397aa39-99c3-48a5-aecf-0b04d9d12016', // Tablets
]);
// services/products.ts → isSerializedProductCategory (nome da categoria do produto).
const SERIALIZED_CATEGORY_KEYWORDS = ['CELULAR', 'SMARTPHONE', 'TABLET', 'RECEPTOR'];
// Categorias de ACESSÓRIO da árvore do MdV (ids reais, 06/12/2026). Nelas o nome pode citar o aparelho (capinha, película...).
// Configurável: createAgentMlDraft({ categoriasAcessorio }) ou edite esta lista. Uma categoria filha de uma destas também conta.
// Não entram aqui: Smartphones/Tablet/Tablets (e filhas, como Canetas) nem categorias cujo nome tem CELULAR/SMARTPHONE/TABLET/RECEPTOR
// ("Suporte para Celulares", "Acessorios para Receptores"): essas continuam barradas pela regra de products.ts.
const ACCESSORY_CATEGORY_IDS = new Set([
  '0cf32f52-d562-4df8-b3bb-5be890a8fd22', // Capinhas
  '99757fa4-25a6-4cf7-9ae3-3db676c61c59', // Películas
  '8102ec6e-dd0b-4219-9831-a399aca69718', // Carregadores
  'e4af288a-0168-4297-98a1-ad1cc0bada40', // Cabo de carregamento e dados
  '065fe688-9e5e-445b-a37f-ebcd57175470', // Cabo | Adaptador OTG
  '4633f6f6-4095-4f1b-a792-7441a492d810', // Cabos | Adaptadores Auxiliares
  'f36d58fc-6b26-4ce4-806d-35ef78b0134b', // Adaptadores
  'bee5811f-3876-444e-82a6-15615e102f75', // Bateria Externa
  '64d34f92-259b-43c1-85b8-6bc3576fdc07', // Fone de Ouvido Bluetooth
  '91934cc4-e1a6-4b33-a2a4-bfd547477631', // Fone de ouvido com fio
  '8de58c62-ed9e-486d-b02c-dbc84951e043', // Microfones
  'e9f1d3cb-59a8-43e0-9cd3-b4df42e5b486', // Pochete | Braçadeiras
  '34015e17-1fc6-4ab6-9fda-3103f6e0987c', // Display (tela de reposição)
  '9cef68a1-bb9f-4bda-bd30-e9f90eb35276', // Chip de operadora
  'f48b7e18-c56a-42ce-bcf4-9605bb61ec1a', // Acessórios para Smartwatch
  'b6d2bd54-c710-4787-8a41-9f5007ad877e', // Cabo HDMI
  '11d4acb7-aa97-47f9-ab91-26a9116b4f07', // Outros Cabos
  '67e3b0b1-9a57-4cb5-9b47-380482d35190', // Cabo de Rede
  'f413ac0e-d9f1-4965-b482-e85055a4bea7', // Headset
  '215fb619-928f-46b2-98ae-e9b7912f167c', // Fontes
  'a62ff822-0586-4ab4-a249-d464214854b2', // Fontes para PC | Notebook
]);
// Filtro extra do plano (por segurança), no nome do produto, sem acento e sem caixa.
const NOME_DE_APARELHO = /\b(celular(es)?|smartphones?|tablets?|iphones?|redmi|poco|galaxy)\b/;
const SERIAL_SPECS = ['imei', 'imei1', 'imei2', 'imei_1', 'imei_2', 'serial', 'serial_number'];
// Categoria do ML que não pode receber anúncio do MdV (nome da folha).
const CATEGORIA_ML_BLOQUEADA = /^(celulares( e smartphones)?|smartphones?|tablets?|tablets e ipads?|ipads?)$/;
const FRETE_VENDEDOR_A_PARTIR = 79; // R$: abaixo disso o comprador paga o frete no ML
// agent-ml-draft-v4: limites de preço conhecidos do ML (faixas da taxa fixa e o frete do vendedor a partir de R$ 79).
// O Paulo testa os 2 lados de cada um. Mudou a regra do ML? Acrescente aqui (o painel lê da resposta).
const LIMITES_PRECO = [12.5, 29, 50, FRETE_VENDEDOR_A_PARTIR];
const MAX_PRECOS_LOTE = 12;
const CACHE_CUSTOS_MS = 10 * 60e3;
const LISTING_TYPES = ['gold_special', 'gold_pro'];
const LIMITE_PADRAO = 20;
const LIMITE_MAXIMO = 50;

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const plain = (v) => v && typeof v === 'object' && !Array.isArray(v);
const semAcento = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const reais = (centavos) => Number((Math.round(Number(centavos)) / 100).toFixed(2));
const centavos = (v) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n) : 0; };
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const json = (v, fallback) => { if (v == null) return fallback; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return fallback; } };
const mysqlUtc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const texto = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
/** agent-ml-draft-v4: produto marcado como original no cadastro (specs.original: true, 1 ou "sim"). */
const originalDe = (row) => { const v = json(row?.specs, {})?.original; return v === true || v === 1 || /^(sim|true|1|s)$/i.test(String(v ?? '').trim()); };

/** agent-ml-certificacao-v1: atributo de certificação do ML → órgão. */
const CERT_ATRIB = Object.freeze({ ANATEL_HOMOLOGATION_NUMBER: 'anatel', INMETRO_CERTIFICATION_REGISTRATION_NUMBER: 'inmetro',
  ANVISA_PRODUCT_REGISTRATION_NUMBER: 'anvisa', ANVISA_PRIOR_NOTIFICATION_COMMUNICATION_DOCUMENT_NUMBER: 'anvisa' });
const ATRIB_DO_ORGAO = Object.freeze({ anatel: 'ANATEL_HOMOLOGATION_NUMBER', inmetro: 'INMETRO_CERTIFICATION_REGISTRATION_NUMBER', anvisa: 'ANVISA_PRODUCT_REGISTRATION_NUMBER' });
const NUMERO_CERT = /^[0-9][0-9A-Za-z.\-\/ ]{3,39}$/;
/** specs.certificacoes do cadastro → { anatel: {numero, fonte}, ... } (só número válido). */
function certificacoesDe(row) {
  const c = json(row?.specs, {})?.certificacoes;
  const out = {};
  if (!plain(c)) return out;
  for (const o of ['anatel', 'inmetro', 'anvisa']) {
    const v = plain(c[o]) ? c[o] : typeof c[o] === 'string' ? { numero: c[o] } : null;
    const numero = texto(v?.numero, 40);
    if (numero && NUMERO_CERT.test(numero)) out[o] = { numero, ...(https(v.fonte) ? { fonte: String(v.fonte).slice(0, 500) } : {}) };
  }
  return out;
}

/** ml-anatel-digitos-v1 (25/12/2026, #1436 CA15-2): o ML só aceita a homologação da Anatel com 12 dígitos, sem traço (o cadastro guarda 07723-22-13363). */
const atributosParaMl = (lista) => (Array.isArray(lista) ? lista : []).map((a) => (a?.id === 'ANATEL_HOMOLOGATION_NUMBER' && /\d/.test(String(a.value_name || ''))
  ? { ...a, value_name: String(a.value_name).replace(/\D/g, '') } : a));

/** validGtin de mercadoLivrePreparation.ts. */
function validGtin(value) {
  const v = String(value || '').trim();
  if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(v)) return false;
  let sum = 0;
  for (let i = v.length - 2, weight = 3; i >= 0; i--, weight = weight === 3 ? 1 : 3) sum += Number(v[i]) * weight;
  return (10 - (sum % 10)) % 10 === Number(v.at(-1));
}

function fotosDe(row) {
  const lista = json(row.images, []);
  const fotos = (Array.isArray(lista) ? lista : []).filter((u) => typeof u === 'string' && https(u));
  if (!fotos.length && https(row.image_url)) fotos.push(row.image_url);
  return fotos;
}

/** Motivo para o produto NÃO virar anúncio (celular, tablet, IMEI...) ou '' se pode.
 *  ctx = {categorias: Map, unidades: Map, acessorios?: Set de ids de categoria de acessório}. */
function motivoExclusao(row, { categorias = new Map(), unidades = new Map(), acessorios = ACCESSORY_CATEGORY_IDS, naoPostar = new Set() } = {}) {
  // nao-postar-v1 (dono 17/12/2026: "não vamos postar, quero que coloque na lista que não vai postar nos marketplaces"): lista do dono
  if (naoPostar.has(String(row.id)) || (row.parent_id && naoPostar.has(String(row.parent_id)))) return 'na lista do dono: não postar nos marketplaces';
  { const m = require('./agentMarcaProibida.cjs').motivoMarca(row.name, row.brand_name); if (m) return m; } // marca-proibida-v1 + marca-bloqueada-v1 (JBL)
  if (Number(unidades.get(String(row.id)) || 0) > 0) return 'unidade serializada (IMEI/serial)';
  const specs = json(row.specs, {}) || {};
  if (plain(specs) && SERIAL_SPECS.some((k) => String(specs[k] || '').trim())) return 'IMEI/serial no cadastro';
  const propria = categorias.get(String(row.category_id || ''));
  let atual = propria; const vistos = new Set(); let acessorio = acessorios.has(String(row.category_id || ''));
  if (SERIALIZED_DEVICE_CATEGORY_IDS.has(String(row.category_id || ''))) return 'categoria de celular/tablet';
  while (atual && !vistos.has(atual.id)) {
    vistos.add(atual.id);
    if (SERIALIZED_DEVICE_CATEGORY_IDS.has(String(atual.id))) return 'categoria de celular/tablet';
    if (acessorios.has(String(atual.id))) acessorio = true;
    atual = atual.parent_id ? categorias.get(String(atual.parent_id)) : null;
  }
  const nomeCategoria = String(propria?.name || '').toUpperCase();
  if (SERIALIZED_CATEGORY_KEYWORDS.some((k) => nomeCategoria.includes(k))) return 'categoria de aparelho serializado';
  if (!acessorio && NOME_DE_APARELHO.test(semAcento(row.name))) return 'nome de celular/tablet fora de categoria de acessório';
  return '';
}

// ml-trava-kit-pelicula-capa-v1 (dono 17/12/2026, "3 ok"): o ML marcou "produto falsificado" em 12 anúncios de kit
// película + capa (15–17/12, Modelo = modelo do celular com marca Genérica). Só no ML, até a correção do Modelo ser conferida:
// kit com película e capa não vira anúncio novo. Liberar: ML_LIBERA_KIT_PELICULA_CAPA=1 no .env.
function travaSoMl(row) {
  if (String(process.env.ML_LIBERA_KIT_PELICULA_CAPA || '') === '1') return '';
  const n = semAcento(row?.name || '').toLowerCase();
  if ((Number(row?.is_combo) === 1 || /^kit\b/.test(n)) && /pelicula/.test(n) && /\bcapa|capinha/.test(n)) return 'kit película + capa parado no ML pelo dono (infrações de 15–17/12)';
  return '';
}

/** Produto vendável (mesma trava do buildPublication) com estoque, foto, preço e custo (custo menor que o preço). */
function faltaParaAnunciar(row) {
  if (String(row.status || '') !== 'active') return 'inativo';
  // kit-um-produto-v1 (08/12, dono): kit de UM produto só (componente fixo, ex.: o kit da fase 2) passa, com estoque = avulsas ÷ N;
  // combo de vários produtos diferentes (ou com escolha) continua fora.
  if (Number(row.is_parent) || Number(row.is_virtual) || Number(row.is_gift)) return 'pai, virtual, brinde ou kit';
  if (Number(row.is_combo) && !comboFixo(row)) return 'pai, virtual, brinde ou kit com escolha'; // combos-auto-v1: combo fixo de vários produtos passa
  if (!(estoqueEfetivo(row) > 0)) return 'sem estoque';
  if (!(centavos(row.price_retail) > 0)) return 'sem preço';
  if (!(centavos(row.price_cost) > 0)) return 'sem custo';
  // Decisão 07/12 (por segurança; o dono pode mudar): custo >= preço não vira anúncio (cadastro suspeito ou venda no prejuízo).
  if (Number(row.price_cost) >= Number(row.price_retail)) return 'custo igual ou maior que o preço';
  if (!fotosDe(row).length) return 'sem foto';
  return '';
}

const MARCA_SQL = `COALESCE((SELECT b.name FROM brands b WHERE b.id = p.brand_id LIMIT 1),
    (SELECT b.name FROM brands b WHERE CAST(b.id AS CHAR) = p.brand OR b.name = p.brand LIMIT 1), NULLIF(p.brand, '')) AS brand_name,
  (SELECT m.name FROM models m WHERE m.id = p.model_id LIMIT 1) AS model_name`;
const PRODUTO_SQL = `p.id, p.sku, p.name, p.ean, p.price_retail, p.price_cost, p.stock_quantity, p.status, p.is_parent, p.is_virtual,
  p.is_gift, p.is_combo, ${comboColunasSql('p')}, p.category_id, p.images, p.image_url, p.specs, ${MARCA_SQL}`;

function createAgentMlDraft({ pool, request, now = () => Date.now(), categoriasAcessorio = ACCESSORY_CATEGORY_IDS, headVideo } = {}) {
  const acessorios = new Set([...categoriasAcessorio].map(String));
  if (!pool || typeof pool.query !== 'function') throw new Error('agent-ml-draft: falta pool');
  if (typeof request !== 'function') throw new Error('agent-ml-draft: falta request do ML');
  const consulta = async (sql, params) => { const [rows] = await pool.query(sql, params); return rows || []; };
  const videos = createVideoResolver({ pool, now, ...(headVideo ? { head: headVideo } : {}) }); // agent-ml-video-v1
  // Reaproveita o preditor e a ficha da categoria do serviço de publicação, sem o diário (nada é gravado aqui).
  const publication = createPublicationHandlers({ pool, request, listingRows: () => [],
    settings: async () => { throw fail('Não usado nas rotas do monitor.', 500); },
    journal: { read: async () => null, write: async () => { throw fail('Rotas do monitor não gravam.', 500); } } });

  const cacheCustos = new Map(); // chave → { em, v } (10 min; no máx. 500)
  const doCache = async (chave, fn) => {
    const c = cacheCustos.get(chave);
    if (c && now() - c.em < CACHE_CUSTOS_MS) return c.v;
    const v = await fn();
    if (cacheCustos.size >= 500) cacheCustos.delete(cacheCustos.keys().next().value);
    cacheCustos.set(chave, { em: now(), v });
    return v;
  };

  async function seller() {
    const rows = await consulta('SELECT user_id FROM mercado_livre_settings WHERE id = 1 LIMIT 1');
    const id = String(rows[0]?.user_id || '');
    if (!/^\d+$/.test(id)) throw fail('Conecte a conta principal do Mercado Livre.', 409);
    return id;
  }
  async function contexto() {
    const cats = await consulta('SELECT id, name, parent_id FROM categories');
    const uni = await consulta('SELECT product_id, COUNT(*) AS n FROM units GROUP BY product_id');
    const np = await listaNaoPostar(consulta); // nao-postar-v1
    return { acessorios, categorias: new Map(cats.map((c) => [String(c.id), c])), unidades: new Map(uni.map((u) => [String(u.product_id), Number(u.n)])), naoPostar: new Set(np.map((x) => String(x.product_id))) };
  }
  async function vinculos() {
    const rows = await consulta('SELECT product_id, seller_sku FROM mercado_livre_products');
    return { ids: new Set(rows.map((r) => String(r.product_id))), skus: new Set(rows.map((r) => String(r.seller_sku || '').trim()).filter(Boolean)) };
  }
  const anunciado = (row, links) => links.ids.has(String(row.id)) || (String(row.sku || '').trim() && links.skus.has(String(row.sku).trim()));
  /** SKU já existe na conta (anúncio sem vínculo, pausado ou encerrado)? Falha do ML = true (na dúvida, fora). */
  async function skuNoMl(vendedor, sku) {
    if (!String(sku || '').trim()) return true;
    try {
      const r = await request(`/users/${vendedor}/items/search?${new URLSearchParams({ seller_sku: String(sku).trim() })}`);
      return !Array.isArray(r?.results) || r.results.length > 0;
    } catch { return true; }
  }

  async function candidatos(query = {}) {
    const pedido = Number.parseInt(query.limite, 10);
    const limite = Number.isFinite(pedido) && pedido > 0 ? Math.min(pedido, LIMITE_MAXIMO) : LIMITE_PADRAO;
    const ctx = await contexto();
    const links = await vinculos();
    const vendas = await consulta(`SELECT si.product_id, SUM(si.quantity) AS qtd FROM sale_items si JOIN sales s ON s.id = si.sale_id
      WHERE s.created_at >= ? AND s.payment_status = 'paid' GROUP BY si.product_id`, [mysqlUtc(now() - 30 * 86400e3)]);
    const vendidos = new Map(vendas.map((v) => [String(v.product_id), Math.max(0, Math.round(Number(v.qtd) || 0))]));
    // novos-primeiro-v1 (dono 16/12, LEY-28K3: "continua sem postar"): o que entrou pela Entrada nos últimos 7 dias (e os kits dele) passa na frente
    const novos = new Set((await consulta(`SELECT ec.product_id AS id FROM entrada_conferencias ec WHERE ec.criado_em > NOW() - INTERVAL 7 DAY
      UNION SELECT pc.combo_product_id FROM product_combos pc JOIN entrada_conferencias ec ON ec.product_id = pc.child_product_id WHERE ec.criado_em > NOW() - INTERVAL 7 DAY`).catch(() => [])).map((x) => String(x.id)));
    const rows = await consulta(`SELECT ${PRODUTO_SQL} FROM products p
      WHERE p.status = 'active' AND COALESCE(p.is_parent, 0) = 0 AND COALESCE(p.is_combo, 0) = 0 AND p.stock_quantity > 0
        AND NOT EXISTS (SELECT 1 FROM entrada_conferencias ec WHERE ec.product_id = p.id AND ec.descricao_mdv_em IS NULL AND ec.criado_em > NOW() - INTERVAL 1 DAY)
        -- cores-novas-v1: cor nova (Entrada) de família que já está no ML entra na mesma família por services/coresNovas.cjs, não como anúncio avulso
        AND NOT (p.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM entrada_conferencias ec2 WHERE ec2.product_id = p.id AND ec2.criado_em > NOW() - INTERVAL 30 DAY)
          AND EXISTS (SELECT 1 FROM mercado_livre_products mlp JOIN products irma ON irma.id = mlp.product_id COLLATE utf8mb4_unicode_ci WHERE irma.parent_id = p.parent_id AND irma.id <> p.id))`); // entrada-descricao-v1: espera a Débora corrigir a descrição do MdV // kit-um-produto-v1: kit vem só pelo fluxo dos kits
    const aptos = rows.filter((r) => !faltaParaAnunciar(r) && !motivoExclusao(r, ctx) && !travaSoMl(r) && !anunciado(r, links))
      .map((r) => ({ r, vendas30d: vendidos.get(String(r.id)) || 0 }))
      .sort((a, b) => (Number(novos.has(String(b.r.id))) - Number(novos.has(String(a.r.id)))) || (b.vendas30d - a.vendas30d) || (Number(b.r.stock_quantity) - Number(a.r.stock_quantity)) || String(a.r.sku).localeCompare(String(b.r.sku)));
    if (!aptos.length) return [];
    const vendedor = await seller();
    const out = [];
    for (let i = 0; i < aptos.length && out.length < limite; i += 5) {
      const lote = aptos.slice(i, i + 5);
      const noMl = await Promise.all(lote.map(({ r }) => skuNoMl(vendedor, r.sku)));
      lote.forEach(({ r, vendas30d }, k) => {
        if (noMl[k] || out.length >= limite) return;
        const cat = ctx.categorias.get(String(r.category_id || ''));
        out.push({ productId: String(r.id), sku: String(r.sku), nome: texto(r.name, 300), marca: texto(r.brand_name, 120) || null,
          modelo: texto(r.model_name, 120) || null, gtin: validGtin(r.ean) ? String(r.ean).trim() : null,
          preco: reais(r.price_retail), custo: reais(r.price_cost), estoque: Number(r.stock_quantity), fotos: fotosDe(r),
          vendas30d, categoriaMdv: cat ? String(cat.name) : null });
      });
    }
    return out;
  }

  async function produtoPorId(productId, extra = '') {
    const id = String(productId || '').trim();
    if (!/^[0-9a-z-]{1,36}$/i.test(id)) throw fail('Informe o productId.');
    const rows = await consulta(`SELECT ${PRODUTO_SQL}${extra} FROM products p WHERE p.id = ?`, [id]);
    if (!rows.length) throw fail('Produto não encontrado.', 404);
    return rows[0];
  }

  /** Rascunho base: os mesmos campos do createDraft (mercadoLivrePreparation.ts), sem custo e sem fontes. */
  async function base(query = {}) {
    const row = await produtoPorId(query.productId, `, p.description, p.video_url, p.parent_id, p.weight_kg, p.dimensions, p.warranty_type, p.\`condition\`,
      JSON_UNQUOTE(JSON_EXTRACT(p.specs, '$.color')) AS color,
      CASE p.warranty_type
        WHEN 'brand' THEN ${brandWarrantySql('p')}
        WHEN 'category' THEN (SELECT c.warranty_days FROM categories c WHERE c.id = p.category_id LIMIT 1)
      END AS warranty_days,
      JSON_EXTRACT(p.specs, '$.mercado_livre') AS ml_product,
      (SELECT JSON_EXTRACT(pp.specs, '$.mercado_livre') FROM products pp WHERE pp.id = p.parent_id LIMIT 1) AS ml_parent,
      (SELECT JSON_EXTRACT(m.template_values, '$.mercado_livre') FROM models m WHERE m.id = p.model_id LIMIT 1) AS ml_model,
      (SELECT JSON_OBJECT('category_id', JSON_UNQUOTE(JSON_EXTRACT(c.config, '$.mercado_livre.category_id'))) FROM categories c WHERE c.id = p.category_id LIMIT 1) AS ml_category`);
    const motivo = motivoExclusao(row, await contexto()) || travaSoMl(row);
    if (motivo) throw fail(`Produto fora da equipe de anúncios: ${motivo} (celular, tablet e IMEI não são publicados).`, 409);
    if (anunciado(row, await vinculos())) throw fail('Produto já anunciado no ML (vínculo pelo produto ou pelo SKU).', 409);
    const falta = faltaParaAnunciar(row);
    if (falta) throw fail(`Produto ainda não pode virar anúncio: ${falta}.`, 409);
    const ml = publicProduct({ ...row, alternative_eans: '[]' }).mercado_livre;
    const dias = row.warranty_days == null ? undefined : Number(row.warranty_days);
    // agent-ml-video-v1 (07/12): o vídeo do produto (próprio, kit de um produto, variação ou <SKU>.mp4). Só leitura.
    // Por quê: o dono sentiu falta dos vídeos nos anúncios; o painel mostra no card e a Lia envia o clip na Parte B.
    let video = null;
    try { video = await videos.resolverVideo(row); } catch (error) { console.warn('[agent-ml-video] base sem vídeo:', String(error?.message || error).slice(0, 120)); }
    return {
      productId: String(row.id), sku: String(row.sku), titulo: texto(row.name, 300), descricao: typeof row.description === 'string' ? row.description : '',
      fotos: fotosDe(row), preco: reais(row.price_retail), estoque: estoqueEfetivo(row), // kit-um-produto-v1
      certificacoes: certificacoesDe(row), // agent-ml-certificacao-v1
      atributos: { ...(ml?.attributes || {}), ...(texto(row.brand_name) ? { BRAND: texto(row.brand_name, 120) } : {}),
        ...Object.fromEntries(Object.entries(certificacoesDe(row)).map(([o, v]) => [ATRIB_DO_ORGAO[o], v.numero])),
        // ml-modelo-sku-v1 (dono 17/12/2026, #975 kit SL0363DK2: "ja tem o modelo e travou?"): kit/produto sem Modelo usa o código (SKU)
        MODEL: texto(row.model_name, 120) || String(row.sku || '').replace(/\s+/g, '').toUpperCase().slice(0, 60), ...(texto(row.color) ? { COLOR: texto(row.color, 120) } : {}) },
      categoriaId: ml?.categoryId || null,
      gtin: validGtin(row.ean) ? String(row.ean).trim() : null,
      condicao: ['new', 'used', 'not_specified'].includes(row.condition) ? row.condition : null,
      garantia: Number.isSafeInteger(dias) && dias >= 0 ? { tipo: dias === 0 ? 'Sem garantia' : 'Garantia do vendedor', ...(dias > 0 ? { tempo: `${dias} dias` } : {}) } : null,
      medidas: catalogMeasures(row),
      original: originalDe(row),
      video,
    };
  }

  const caminhoDe = (cat) => (Array.isArray(cat?.path_from_root) ? cat.path_from_root.map((n) => String(n?.name || '')).filter(Boolean).join(' > ') : '') || String(cat?.name || '');
  const bloqueada = (cat) => CATEGORIA_ML_BLOQUEADA.test(semAcento(cat?.name).trim()) || String(cat?.id || '') === 'MLB1055';

  async function categoria(body = {}) {
    const titulo = texto(body.titulo, 300);
    const found = await publication.discoverCategory({ body: { title: titulo } });
    let suggestions = Array.isArray(found?.suggestions) ? found.suggestions : [];
    // agent-ml-categoria-fixa-v1 (dono, 09/12/2026 #199: "colocar na mesma categoria de película para celular"): categoria escolhida
    // pela regra do painel (ou pelo dono) vem primeiro; as sugestões do ML ficam depois, como alternativa.
    const fixa = /^MLB\d{1,12}$/.test(String(body.categoriaId || '')) ? String(body.categoriaId) : null;
    if (fixa) suggestions = [{ id: fixa, name: fixa }, ...suggestions.filter((s0) => String(s0?.id) !== fixa)];
    if (!suggestions.length) return { sugestoes: [], obrigatorios: [] };
    const [primeira, ...outras] = suggestions;
    const ficha = await publication.category({ params: { categoryId: primeira.id } });
    const demais = await Promise.all(outras.map((s) => request(`/categories/${s.id}`).catch(() => ({ id: s.id, name: s.name }))));
    const sugestoes = [ficha.category, ...demais].map((cat, i) => ({ id: suggestions[i].id, nome: String(cat?.name || suggestions[i].name),
      caminho: caminhoDe(cat) || suggestions[i].name, limiteTitulo: Number(cat?.settings?.max_title_length) || 60, bloqueada: bloqueada(cat || suggestions[i]) }));
    const dados = Array.isArray(body.atributos) ? body.atributos.map((a) => [a?.id, a?.valor ?? a?.value]) : plain(body.atributos) ? Object.entries(body.atributos) : [];
    const preenchidos = new Set(dados.filter(([id, v]) => typeof id === 'string' && v != null && String(v).trim()).map(([id]) => id));
    const obrigatorios = (Array.isArray(ficha.attributes) ? ficha.attributes : [])
      .filter((a) => a?.id && !a.tags?.read_only && (a.tags?.required || a.tags?.catalog_required || a.tags?.new_required))
      .map((a) => ({ id: String(a.id), nome: String(a.name || a.id), tipo: String(a.value_type || 'string'),
        // atributos-escolha-v1 (08/12, dono): todas as opções da categoria para o card virar uma escolha (até 500) + se aceita vários valores
        ...(Array.isArray(a.values) && a.values.length ? { valores: a.values.slice(0, 500).map((v) => String(v.name)) } : {}),
        ...(a.tags?.multivalued ? { multivalor: true } : {}),
        // ml-limite-valores-v1 (08/12, dono, caso #245): sem a tag multivalued o ML aceita 1 valor só (MLB5095 COMPATIBLE_CELLPHONE recusou 2).
        // Correção: maxValores 1 nesses (o ML não publica o máximo dos multivalor; o painel aprende pelo /items/validate).
        ...(a.tags?.multivalued ? {} : { maxValores: 1 }),
        ...(Array.isArray(a.allowed_units) && a.allowed_units.length ? { unidades: a.allowed_units.map((u) => String(u.id)) } : {}),
        preenchido: preenchidos.has(String(a.id)) }));
    // agent-ml-draft-v4: compatibilidade (opcional, editável): onde vai a marca/modelo do aparelho
    const compatibilidade = (Array.isArray(ficha.attributes) ? ficha.attributes : [])
      .filter((a) => /^COMPATIBLE_/.test(String(a?.id || '')) && !a.tags?.read_only && !(a.tags?.required || a.tags?.catalog_required || a.tags?.new_required))
      .map((a) => ({ id: String(a.id), nome: String(a.name || a.id), multivalor: !!a.tags?.multivalued, ...(a.tags?.multivalued ? {} : { maxValores: 1 }) }));
    // agent-ml-certificacao-v1: certificação que a categoria mostra (não escondida), mesmo sem a tag required
    const certificacoes = (Array.isArray(ficha.attributes) ? ficha.attributes : [])
      .filter((a) => CERT_ATRIB[String(a?.id || '')] && !a.tags?.hidden)
      .map((a) => ({ id: String(a.id), nome: String(a.name || a.id), orgao: CERT_ATRIB[String(a.id)], obrigatorio: !!(a.tags?.required || a.tags?.new_required) }));
    return { sugestoes, obrigatorios, compatibilidade, certificacoes };
  }

  // agent-ml-draft-v2 (07/12/2026): o ML fechou a busca pública /sites/MLB/search (403 para todos, com e sem token).
  // Correção: referência pelo catálogo (/products/search + /products/{id}/items) e, com categoria, pelos mais vendidos
  // (/highlights/MLB/category/{cat} + /items?ids=). Por quê: são as fontes que respondem 200 com o token da conta principal.
  // Se nada der preço, responde 200 com {itens: [], aviso} em vez de 502. Por quê: sem referência o rascunho segue só pela margem.
  async function referencia(query = {}) {
    const q = texto(query.q, 200);
    if (q.length < 2 || q.length > 120) throw fail('Informe a busca (q) com 2 a 120 caracteres.');
    const cat = String(query.categoria || '').trim();
    if (cat && !/^MLB\d+$/.test(cat)) throw fail('Categoria inválida (use MLB...).');
    const tenta = (p) => Promise.resolve().then(p).then((v) => ({ ok: true, v }), (e) => ({ ok: false, status: Number(e?.remoteStatus) || 0 }));
    const falhas = [];
    const nota = (r) => { if (!r.ok) falhas.push(r.status); return r.ok ? r.v : null; };
    const preco = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
    const doProduto = async (id, nome) => {
      const itens = nota(await tenta(() => request(`/products/${id}/items?limit=3`)));
      return (Array.isArray(itens?.results) ? itens.results : []).filter((it) => it?.item_id && preco(it.price))
        .map((it) => ({ itemId: String(it.item_id), titulo: String(nome || ''), preco: preco(it.price), catalogoProductId: String(id) }));
    };
    const catalogo = async () => {
      const r = nota(await tenta(() => request(`/products/search?${new URLSearchParams({ status: 'active', site_id: 'MLB', q, limit: '5' })}`)));
      const prods = (Array.isArray(r?.results) ? r.results : []).filter((p) => /^MLB\d+$/.test(String(p?.id || ''))).slice(0, 5);
      return (await Promise.all(prods.map((p) => doProduto(p.id, texto(p.name, 200))))).flat();
    };
    const maisVendidos = async () => {
      if (!cat) return [];
      const h = nota(await tenta(() => request(`/highlights/MLB/category/${cat}`)));
      const content = Array.isArray(h?.content) ? h.content : [];
      const ids = content.filter((c) => c?.type === 'ITEM' && /^MLB\d+$/.test(String(c.id))).slice(0, 20).map((c) => String(c.id));
      const prodIds = content.filter((c) => c?.type === 'PRODUCT' && /^MLB\d+$/.test(String(c.id))).slice(0, 3).map((c) => String(c.id));
      const out = [];
      if (ids.length) {
        const m = nota(await tenta(() => request(`/items?${new URLSearchParams({ ids: ids.join(','), attributes: 'id,title,price,sold_quantity,catalog_product_id' })}`)));
        for (const x of Array.isArray(m) ? m : []) {
          const it = x?.code === 200 ? x.body : null;
          if (!it?.id || !preco(it.price)) continue;
          out.push({ itemId: String(it.id), titulo: texto(it.title, 200), preco: preco(it.price), vendidos: Number(it.sold_quantity) || 0,
            ...(it.catalog_product_id ? { catalogoProductId: String(it.catalog_product_id) } : {}) });
        }
      }
      for (const id of prodIds) {
        const lista = await doProduto(id, '');
        if (!lista.length) continue;
        const p = nota(await tenta(() => request(`/products/${id}`)));
        const nome = texto(p?.name, 200);
        if (nome) out.push(...lista.map((x) => ({ ...x, titulo: nome })));
      }
      return out;
    };
    const [a, b] = await Promise.all([catalogo(), maisVendidos()]);
    const vistos = new Set();
    const itens = [...a, ...b].filter((x) => x.titulo && !vistos.has(x.itemId) && vistos.add(x.itemId)).slice(0, 10);
    if (itens.length) return itens;
    const st = [...new Set(falhas.filter(Boolean))].slice(0, 3);
    return { itens: [], aviso: `Sem referência de mercado: o ML não liberou preço de anúncios parecidos${st.length ? ` (status ${st.join(', ')})` : ''}. O preço sai só pela margem.` };
  }

  async function custoUm({ cat, precoCent, listingType, medidas }) {
    const preco = (precoCent / 100).toFixed(2);
    const resource = `/sites/MLB/listing_prices?${new URLSearchParams({ category_id: cat, price: preco, currency_id: 'BRL', listing_type_id: listingType })}`;
    const resposta = await doCache(`lp|${cat}|${listingType}|${precoCent}`, () => request(resource));
    const taxas = officialFees(resposta, listingType, `https://api.mercadolibre.com${resource}`);
    const linha = (Array.isArray(resposta) ? resposta : [resposta]).find((r) => r?.listing_type_id === listingType);
    const fixa = Math.min(taxas.saleFeeCents, Math.ceil(Number(((Number(linha?.sale_fee_details?.fixed_fee) || 0) * 100).toFixed(6))));
    const avisos = [];
    let freteCent = 0;
    if (precoCent < FRETE_VENDEDOR_A_PARTIR * 100) avisos.push(`Abaixo de R$ ${FRETE_VENDEDOR_A_PARTIR} o frete é pago pelo comprador.`);
    else if (!(medidas.grams && medidas.height && medidas.width && medidas.length)) { freteCent = null; avisos.push('Sem peso e medidas: frete não calculado (o líquido está sem o frete).'); }
    else {
      try {
        const dims = `${medidas.height}x${medidas.width}x${medidas.length},${medidas.grams}`;
        freteCent = await doCache(`fr|${dims}|${listingType}|${precoCent}`, async () => {
          const vendedor = await seller();
          const q = new URLSearchParams({ dimensions: dims, item_price: preco,
            listing_type_id: listingType, mode: 'me2', condition: 'new', logistic_type: 'drop_off', verbose: 'true' });
          const frete = await request(`/users/${vendedor}/shipping_options/free?${q}`);
          const custo = Number(frete?.coverage?.all_country?.list_cost);
          if (!Number.isFinite(custo) || custo < 0) throw new Error('sem list_cost');
          return Math.round(custo * 100);
        });
      } catch { freteCent = null; avisos.push('O ML não informou o frete agora (o líquido está sem o frete).'); }
    }
    const liquido = precoCent - taxas.saleFeeCents - taxas.listingFeeCents - (freteCent || 0);
    return { comissao: reais(taxas.saleFeeCents - fixa), taxaFixa: reais(fixa + taxas.listingFeeCents), frete: freteCent == null ? null : reais(freteCent),
      liquido: reais(liquido), avisos };
  }

  async function custos(body = {}) {
    const cat = String(body.categoria || '').trim();
    if (!/^MLB\d+$/.test(cat)) throw fail('Categoria inválida (use MLB...).');
    const lote = Array.isArray(body.precos);
    const lista = lote ? body.precos : [body.preco];
    if (lote && (!lista.length || lista.length > MAX_PRECOS_LOTE)) throw fail(`Envie de 1 a ${MAX_PRECOS_LOTE} preços.`);
    const cents = [...new Set(lista.map((v) => Math.round(Number(v) * 100)))];
    if (cents.some((c) => !Number.isSafeInteger(c) || c <= 0)) throw fail('Informe o preço em reais (maior que zero).');
    const listingType = body.listingType == null ? 'gold_special' : String(body.listingType);
    if (!LISTING_TYPES.includes(listingType)) throw fail('listingType deve ser gold_special ou gold_pro.');
    let medidas = {};
    const d = plain(body.dimensoes) ? body.dimensoes : null;
    const pos = (v) => Number.isFinite(Number(v)) && Number(v) > 0;
    if (d && pos(d.altura) && pos(d.largura) && pos(d.comprimento) && pos(body.peso)) {
      medidas = { grams: Math.ceil(Number(body.peso)), height: Math.ceil(Number(d.altura)), width: Math.ceil(Number(d.largura)), length: Math.ceil(Number(d.comprimento)) };
    } else if (body.productId && cents.some((c) => c >= FRETE_VENDEDOR_A_PARTIR * 100)) {
      medidas = catalogMeasures(await produtoPorId(body.productId, ', p.weight_kg, p.dimensions'));
    }
    if (!lote) return { ...(await custoUm({ cat, precoCent: cents[0], listingType, medidas })), listingType };
    const opcoes = [];
    for (const precoCent of cents.sort((a, b) => a - b)) opcoes.push({ preco: reais(precoCent), ...(await custoUm({ cat, precoCent, listingType, medidas })) });
    return { opcoes, limites: LIMITES_PRECO, listingType };
  }

  const mensagemDo = (code) => `O ML recusou: ${code}.`;
  // ml-validate-mensagem-v1 (08/12, dono): cada causa vai com o code E a message real do ML (+ tradução curta quando conhecida).
  const causa = (c) => {
    const code = String(c?.code || 'desconhecido');
    const message = String(c?.message || '').trim() || mensagemDo(code);
    return { code, message, ...traduzirCausaMl(message) };
  };
  async function validar(body = {}) {
    const payload = body.payload;
    if (!plain(payload)) throw fail('Envie {payload} com o anúncio a validar.');
    if (payload.id || payload.item_id) throw fail('Validar é só para anúncio novo (sem id).');
    const cat = String(payload.category_id || '').trim();
    if (!/^MLB\d+$/.test(cat)) throw fail('payload.category_id inválido (use MLB...).');
    const categoriaMl = await request(`/categories/${cat}`);
    if (bloqueada(categoriaMl)) {
      return { ok: false, erros: [{ code: 'mdv.celular_tablet_bloqueado', message: `Categoria ${caminhoDe(categoriaMl) || cat}: celular e tablet não são publicados.` }], avisos: [] };
    }
    // agent-ml-draft-v3 (07/12): Correção: conta no modelo novo do ML (tag user_product_seller) valida com family_name no lugar do title.
    // Por quê: nessa conta o ML responde body.required_fields sem family_name e body.invalid_fields com title (mesma regra do modeOf da publicação).
    let enviar = Array.isArray(payload.attributes) ? { ...payload, attributes: atributosParaMl(payload.attributes) } : payload;
    if (typeof payload.title === 'string' && payload.family_name == null) {
      const eu = await request('/users/me').catch(() => null);
      if (Array.isArray(eu?.tags) && eu.tags.includes('user_product_seller')) { const { title, ...resto } = enviar; enviar = { ...resto, family_name: title }; }
    }
    try {
      const r = await request('/items/validate', { method: 'POST', body: JSON.stringify(enviar) });
      const causas = Array.isArray(r?.cause) ? r.cause : [];
      const lista = (tipo) => causas.filter((c) => c?.type === tipo).map(causa);
      const erros = lista('error');
      return { ok: erros.length === 0, erros, avisos: lista('warning') };
    } catch (error) {
      const m = /recusou a validação(?::\s*(.+))?/i.exec(String(error?.message || ''));
      if (!(error?.statusCode === 400 && m)) throw error;
      if (Array.isArray(error.mlCauses) && error.mlCauses.length) {
        const erros = error.mlCauses.filter((c) => c?.type !== 'warning').map(causa);
        return { ok: false, erros: erros.length ? erros : [{ code: 'validation_error', message: mensagemDo('validation_error') }], avisos: error.mlCauses.filter((c) => c?.type === 'warning').map(causa) };
      }
      const codes = String(m[1] || '').replace(/\.$/, '').split(',').map((c) => c.trim()).filter((c) => /^[a-z0-9_.-]+$/i.test(c));
      return { ok: false, erros: (codes.length ? codes : ['validation_error']).map((code) => ({ code, message: mensagemDo(code) })), avisos: [] };
    }
  }

  return { candidatos, base, categoria, referencia, custos, validar };
}

/**
 * ml-validate-mensagem-v1: tradução curta das mensagens técnicas do ML que já conhecemos (o resto vai só com a mensagem original).
 * "Attribute X has too many values (2). Maximum values allowed is 1." → {atributo: 'X', maxValores: 1, traducao: 'X aceita só 1 valor'}.
 */
function traduzirCausaMl(message) {
  const t = String(message || '');
  const m = /attribute\s+\[?([A-Z][A-Z0-9_]*)\]?\s+has too many values(?:\s*\((\d+)\))?\.?\s*maximum values allowed is\s+(\d+)/i.exec(t);
  if (m) {
    const max = Number(m[3]);
    return { atributo: m[1], maxValores: max, traducao: `${m[1]} aceita só ${max} ${max === 1 ? 'valor' : 'valores'}${m[2] ? ` (foram ${m[2]})` : ''}` };
  }
  return {};
}

/** request padrão: o mlRequest da conta principal (token do MdV), com timeout. Neste módulo só GET e /items/validate;
 *  o POST /items é só do agentMercadoLivrePublish.cjs (Lia, com aprovação). */
function requestPadrao(pool) {
  return async (resource, options = {}) => {
    const { mlRequest } = require('./mercadoLivreServer.cjs');
    const response = await mlRequest(pool, resource, { ...options, signal: AbortSignal.timeout(20000) });
    return response.status === 204 ? null : response.json();
  };
}

function registerAgentMlDraftRoutes(fastify, { pool, authorize, request, now, categoriasAcessorio, headVideo } = {}) {
  if (typeof authorize !== 'function') throw new Error('agent-ml-draft: falta authorize');
  const api = createAgentMlDraft({ pool, request: request || requestPadrao(pool), now, ...(categoriasAcessorio ? { categoriasAcessorio } : {}), ...(headVideo ? { headVideo } : {}) });
  const rota = (fn, de) => async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try {
      reply.header('Cache-Control', 'no-store');
      return await fn(de === 'body' ? (req.body || {}) : (req.query || {}));
    } catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      if (error?.remoteStatus) return reply.code(502).send({ error: `O Mercado Livre não respondeu (status ${Number(error.remoteStatus) || 0}). Tente de novo.` });
      console.error('[agent-ml-draft] falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha na rota do monitor ML.' });
    }
  };
  fastify.get('/agent/monitor/ml/candidatos', rota(api.candidatos, 'query'));
  fastify.get('/agent/monitor/ml/base', rota(api.base, 'query'));
  fastify.post('/agent/monitor/ml/categoria', rota(api.categoria, 'body'));
  fastify.get('/agent/monitor/ml/referencia', rota(api.referencia, 'query'));
  fastify.post('/agent/monitor/ml/custos', rota(api.custos, 'body'));
  // ml-flex-conta-v1: conta do Flex (R$ 5 da entrega, 20%): liga/desliga o Flex anúncio a anúncio. { aplicar: false } = só simula.
  const flex = require('./agentMercadoLivreFlex.cjs').createMlFlex({ pool, request: request || requestPadrao(pool) });
  fastify.post('/agent/monitor/ml/flex/rodar', rota(flex.rodar, 'body'));
  fastify.post('/agent/monitor/ml/validar', rota(api.validar, 'body'));
  // agent-ml-mural-v1 (07/12): mural do ML no escritório (só leitura, cache 10 min). Fica no mesmo registro para o deploy da equipe levar junto.
  require('./agentMercadoLivreMural.cjs').registerMuralMlRoutes(fastify, { pool, authorize, ...(request ? { request } : {}), now });
  // agent-ml-descricao-v1 (07/12): Débora da Descrição (painel 1.43.0): publicados e descrição atual, só GET. Mesmo registro: o deploy da equipe leva junto.
  require('./agentMercadoLivreDescricao.cjs').registerAgentMlDescricaoRoutes(fastify, { pool, authorize, ...(request ? { request } : {}), now, ...(headVideo ? { headVideo } : {}) });
  // agent-ml-publish-v1 (07/12): Lia do Lançamento (Parte B) publica o aprovado (clássico e premium). É o ÚNICO módulo da equipe que faz POST /items,
  // e só com a aprovação do dono registrada (services/agentMercadoLivrePublish.cjs). Mesmo registro: o deploy da equipe leva junto.
  require('./agentMercadoLivrePublish.cjs').registerAgentMlPublishRoutes(fastify, { pool, authorize, request: request || requestPadrao(pool) });
  // agent-ml-certificacao-v1 (09/12): grava no cadastro o número de certificação achado; agent-ml-avisos-v1: anúncios pausados com o motivo
  require('./agentMarcaProibida.cjs').registerMlPoliticasRoutes(fastify, { pool, authorize, request: request || requestPadrao(pool) }); // marca-proibida-v1
  require('./agentMercadoLivreCertificacao.cjs').registerAgentMlCertificacaoRoutes(fastify, { pool, authorize, request: request || requestPadrao(pool), now });
  return api;
}

module.exports = { atributosParaMl, travaSoMl, CERT_ATRIB, certificacoesDe, LIMITES_PRECO, MARK, traduzirCausaMl, SERIALIZED_DEVICE_CATEGORY_IDS, ACCESSORY_CATEGORY_IDS, motivoExclusao, faltaParaAnunciar, validGtin, createAgentMlDraft, registerAgentMlDraftRoutes };
