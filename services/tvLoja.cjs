'use strict';
// tv-loja-v1 (14/12/2026, dono: "essa seria a parte individual de cada celular, agora estou pensando em deixar uma pagina onde
// mostra todos os celulares divididos por marca e com controle acho que no dashboard, para quando um cliente quiser ver algum
// o operador selecionar e abrir a tela individual"). Dados da TV da loja (página /tv do site, app MdV TV):
// - GET  /public/tv/catalogo  → celulares à venda (mesma regra da lista de preços), por marca, com memórias, Pix, 12x e cores.
// - GET  /public/tv/estado    → o que a TV mostra agora (catálogo ou um modelo); o modelo volta sozinho ao catálogo em 2 min.
// - POST /admin/tv/mostrar    → { modelo } abre a tela do modelo; { modelo: null } volta ao catálogo.
const { buildPriceListGroups, resolveBrand } = require('./phonePriceListServer.cjs');
const { normalizeProductSpecsRam } = require('./physicalRamCore.cjs');
const { createClimaTv } = require('./climaTv.cjs');

// tv-loja-v2 (14/12/2026, dono: "preciso disso direto no sistema, para quando colocar outra tv"): cadastro das TVs no sistema
// e depois "veja como funciona o totem que temos hoje, quero da mesma forma"): cada TV é um Display Android (como o totem), marcado
// "TV da loja" com IP/MAC; a página /tv pareia com o código de 6 dígitos (ou a Telma pareia sozinha) e o controle escolhe a TV pelo id.
// - GET /admin/tv/tvs, POST /admin/tv/instalar (admin) · GET /agent/monitor/tv/lista, POST /agent/monitor/tv/status e /codigo (Telma)
const crypto = require('node:crypto');
const VOLTA_MS = 2 * 60e3;
const CACHE_MS = 60e3;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const parse = (v, f) => { try { return typeof v === 'string' ? JSON.parse(v) : (v ?? f); } catch { return f; } };
const lista = (v) => { const a = parse(v, []); return Array.isArray(a) ? a.filter((u) => typeof u === 'string' && /^https:\/\//.test(u)) : []; };

/** "4GB RAM • 128GB" → { curta: "4/128 GB", longa: "4GB + 128GB" }. Pura. */
function memorias(texto) {
  const m = String(texto || '').match(/(\d+)\s*GB\s*RAM\s*•\s*(\d+)\s*(GB|TB)/i);
  if (!m) return { curta: String(texto || ''), longa: String(texto || '').replace(/\s*RAM\s*•\s*/i, ' + ') };
  return { curta: `${m[1]}/${m[2]} ${m[3].toUpperCase()}`, longa: `${m[1]}GB + ${m[2]}${m[3].toUpperCase()}` };
}
const corDe = (p) => { const s = normalizeProductSpecsRam(p.specs) || {}; const c = parse(p.custom_fields, {}) || {}; return String(s.color || s.cor || c.color || c.cor || '').trim(); };

/** Ficha do aparelho: specs do modelo (objeto ou lista {label,value}) ou, sem ficha, as frases da descrição do modelo. Pura. */
function especificacoesDe(p) {
  const cs = parse(p.model_custom_specs, null);
  const lista = [];
  if (Array.isArray(cs)) for (const x of cs) { const l = String(x?.label || x?.nome || '').trim(); const v = String(x?.value || x?.valor || '').trim(); if (l && v) lista.push({ titulo: l.slice(0, 40), texto: v.slice(0, 120) }); }
  else if (cs && typeof cs === 'object') for (const [k, v] of Object.entries(cs)) { const t = String(v ?? '').trim(); if (t) lista.push({ titulo: String(k).slice(0, 40), texto: t.slice(0, 120) }); }
  if (lista.length) return lista.slice(0, 10);
  const desc = String(p.model_description || '').replace(/\s+/g, ' ').trim();
  return desc ? desc.split(/(?<=[.!?])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9])/).map((f) => f.trim()).filter((f) => f.length > 12).slice(0, 7).map((f) => ({ titulo: '', texto: f.slice(0, 220) })) : [];
}

// tv-loja-v8 (14/12/2026, dono: "coloca as características dele em formato de card, e vai pegar todas as informações do próprio
// sistema que é a fonte da verdade, se mudar algo, muda aí também"): ficha técnica do cadastro do modelo (Configurações → Modelos,
// campos do template: models.template_values). Ordem e rótulos da TV; valor curto em cima, detalhe embaixo.
const mp = (v) => { const m = String(v).match(/(\d+(?:[.,]\d+)?)\s*MP/i) || String(v).match(/^\s*(\d+(?:[.,]\d+)?)\s*$/); return m ? `${m[1].replace('.', ',')} MP` : ''; };
const FICHA_CAMPOS = Object.freeze([
  ['display', 'Tela', (v) => (/^\d+(?:[.,]\d+)?$/.test(v) ? `${v.replace('.', ',')}"` : '')],
  ['celular_fps_display', 'Atualização da tela', (v) => (/^\d+$/.test(v) ? `${v} Hz` : '')],
  ['tipo_de_display', 'Tipo de tela'],
  ['cam_principal_mpx', 'Câmera principal', mp],
  ['cam_selfie_mpx', 'Câmera frontal', mp],
  ['battery_mah', 'Bateria', (v) => (/^\d+$/.test(v) ? `${Number(v).toLocaleString('pt-BR')} mAh` : '')],
  ['carregamento', 'Carregamento', (v) => v.replace(/(\d)\s*w\b/i, '$1W')],
  ['chipset', 'Processador'],
  ['antutu', 'AnTuTu'],
  ['memoria_ram_virtual', 'RAM virtual'],
  ['nfc', 'NFC'],
  ['rede_operadora', 'Rede'],
  ['resistencia', 'Resistência'],
  ['celular_biometria', 'Biometria'],
  ['celular_tipo_de_protecao_de_tela', 'Proteção da tela'],
  ['celular_slot_para_cartao', 'Chip e cartão'],
  ['entrada_fone_de_ouvido', 'Entrada de fone'],
  ['tipo_bluetooth_celular', 'Bluetooth'],
  ['wifi_celulares', 'Wi-Fi'],
  ['irda', 'Controle remoto (IR)'],
  ['resolucao_video_celular', 'Gravação de vídeo'],
  ['flash_camera_celular', 'Flash'],
  ['gpu', 'Placa de vídeo (GPU)'],
  ['peso_g', 'Peso', (v) => (/^\d+(?:[.,]\d+)?$/.test(v) ? `${v.replace('.', ',')} g` : '')],
  ['conteudo_da_caixa', 'Na caixa'],
]);
const CAMPOS_FICHA = FICHA_CAMPOS.map(([k, r]) => ({ chave: k, rotulo: r }));
// colunas antigas do modelo, usadas só quando o template não tem o campo
const COLUNAS_MODELO = { display: 'model_display', battery_mah: 'model_battery_mah', cam_principal_mpx: 'model_main_camera_mpx', cam_selfie_mpx: 'model_selfie_camera_mpx', chipset: 'model_chipset', nfc: 'model_nfc', rede_operadora: 'model_network', resistencia: 'model_resistencia', antutu: 'model_antutu' };
const traduz = (v) => ({ yes: 'Sim', no: 'Não', nao: 'Não', true: 'Sim', false: 'Não', sim: 'Sim' }[norm(v)] || v);
/** Ficha do modelo para a TV: [{ chave, rotulo, valor, detalhe }] na ordem da FICHA_CAMPOS. Pura. */
function fichaDe(p) {
  const tv = parse(p.model_template_values, {}) || {};
  const out = [];
  for (const [chave, rotulo, curto] of FICHA_CAMPOS) {
    let bruto = tv[chave];
    if ((bruto == null || bruto === '') && COLUNAS_MODELO[chave]) bruto = p[COLUNAS_MODELO[chave]];
    if (bruto == null || typeof bruto === 'object') continue;
    const texto = traduz(String(bruto).replace(/\s+/g, ' ').trim());
    if (!texto || /^(?:-|n\/a|null|undefined)$/i.test(texto)) continue;
    let valor = (curto && curto(texto)) || texto; let detalhe = valor === texto || /^\d+(?:[.,]\d+)?$/.test(texto) ? '' : texto; // v12: sem repetir o número
    if (!detalhe && valor.length > 26 && /\(/.test(valor)) { detalhe = valor.slice(valor.indexOf('(')).replace(/^\(|\)$/g, ''); valor = valor.slice(0, valor.indexOf('(')).trim(); }
    if (valor.length > 60) valor = `${valor.slice(0, 58).replace(/\s+\S*$/, '')}…`;
    out.push({ chave, rotulo, valor, detalhe: detalhe.slice(0, 90) });
  }
  return out;
}

/**
 * Agrupa os cards da lista de preços (modelo+memória) em modelos com as memórias dentro. Pura.
 * grupos: saída de buildPriceListGroups; hex: Map(nome normalizado → #hex); cartao: Map(preço → {installments,value,total}).
 */
function montarCatalogo(grupos, { hex = new Map(), cartao = new Map(), fotoPai = new Map() } = {}) {
  const modelos = new Map();
  for (const g of grupos) {
    const chave = String(g.id).split('|').slice(0, 2).join('|');
    if (!modelos.has(chave)) modelos.set(chave, { id: Buffer.from(chave).toString('base64url'), marca: g.brand, nome: g.name, foto: '', fotoPai: '', variacoes: [], video: '', especificacoes: [], ficha: [], modeloDbId: '', blueprintAtual: '' });
    const mod = modelos.get(chave);
    const cores = new Map();
    for (const p of g.products) {
      const nome = corDe(p) || 'Única';
      const foto = [...lista(p.model_color_images), ...lista(p.resolved_images), ...lista(p.images)][0] || '';
      if (!cores.has(norm(nome))) cores.set(norm(nome), { nome, hex: hex.get(norm(nome)) || '', foto });
      if (!mod.foto && foto) mod.foto = foto;
      // tv-loja-v7: vídeo (o de marketing ou o do produto) e ficha do modelo para a tela de especificações
      const video = [p.marketing_video_url, p.video_url].map((u) => String(u || '').trim()).find((u) => /^https:\/\/.+\.(mp4|webm)(\?|$)/i.test(u));
      if (!mod.video && video) mod.video = video;
      if (!mod.especificacoes.length) mod.especificacoes = especificacoesDe(p);
      if (!mod.ficha.length) mod.ficha = fichaDe(p);
      if (!mod.modeloDbId && p.model_id) { mod.modeloDbId = String(p.model_id); mod.blueprintAtual = String(p.model_blueprint_hash || ''); }
      // tv-loja-v12 (dono: "na foto da descrição do aparelho vamos usar a foto do pai, que pega todas as cores")
      if (!mod.fotoPai && p.model_id && fotoPai.get(String(p.model_id))) mod.fotoPai = fotoPai.get(String(p.model_id));
    }
    const c = cartao.get(g.priceCents) || null;
    mod.variacoes.push({ ...memorias(g.memory), pix: g.priceCents,
      cartao: c ? { parcelas: c.installments, parcela: c.value, total: c.total } : null, cores: [...cores.values()] });
  }
  const marcas = [];
  for (const m of modelos.values()) {
    let b = marcas.find((x) => x.marca === m.marca);
    if (!b) { b = { marca: m.marca, modelos: [] }; marcas.push(b); }
    b.modelos.push(m);
  }
  return marcas;
}

// tv-loja-v3 (14/12/2026, dono: "na tv ficou pequeno esses cards" / "quero 1 aparelho com suas variações rotativo" / "só colocar 6 cards
// por tela quando for agrupar e tentar ocupar o máximo da tela" / "já criou o painel para alimentar esse aplicativo?"): programação da TV
// (Admin → TV da loja): modo (intercalado = página da marca e depois cada aparelho dela; só aparelhos; só páginas), tempos, cards por tela,
// marcas e aparelhos escondidos. Vale para todas as TVs. GET /admin/tv/programacao, POST /admin/tv/programacao; vai junto no catálogo.
// tv-loja-v8: destaques = campos da ficha que aparecem nos cards do catálogo junto com os valores (dono: "hoje quero colocar o NFC,
// mais depois quero mudar para outra função, então deve ser selecionável"); corFoto = { idDoModelo: nomeDaCor } (dono: "no admin
// você coloca a opção de mudar a cor da variação que vai passar").
// tv-loja-v9 (dono, 14/12 15:09, sobre as páginas por marca: "esse estilo aqui pode retirar, não quero mais nesse formato, vamos
// padronizar da outra forma"): a TV passa só a tela de cada aparelho; o modo fica sempre 'aparelhos'.
const PADRAO_PROG = Object.freeze({ modo: 'aparelhos', segModelo: 12, segCatalogo: 15, cardsPorTela: 6, marcas: [], ocultos: [], tema: 'natal-azul', destaques: ['nfc'], corFoto: {} });
/** Valida a programação vinda do admin (o que faltar vem do padrão). Pura. */
function validarProg(b = {}) {
  const n = (v, d, lo, hi) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : d);
  const lista = (v, max) => (Array.isArray(v) ? [...new Set(v.map((x) => String(x).trim().slice(0, 300)).filter(Boolean))].slice(0, max) : []);
  return { modo: 'aparelhos',
    segModelo: n(b.segModelo, PADRAO_PROG.segModelo, 5, 120), segCatalogo: n(b.segCatalogo, PADRAO_PROG.segCatalogo, 5, 120),
    cardsPorTela: [4, 6, 8, 12].includes(Number(b.cardsPorTela)) ? Number(b.cardsPorTela) : PADRAO_PROG.cardsPorTela,
    marcas: lista(b.marcas, 40), ocultos: lista(b.ocultos, 500), tema: ['natal-azul'].includes(b.tema) ? b.tema : PADRAO_PROG.tema,
    destaques: Array.isArray(b.destaques) ? [...new Set(b.destaques.map(String))].filter((k) => FICHA_CAMPOS.some(([c]) => c === k)).slice(0, 3) : [...PADRAO_PROG.destaques],
    corFoto: Object.fromEntries(Object.entries(b.corFoto && typeof b.corFoto === 'object' && !Array.isArray(b.corFoto) ? b.corFoto : {})
      .map(([k, v]) => [String(k).slice(0, 300), String(v ?? '').trim().slice(0, 60)]).filter(([k, v]) => k && v).slice(0, 500)) };
}

/** Cor escolhida no admin vira a foto do card e a primeira cor da tela do aparelho. Pura. */
function aplicarCorFoto(marcas, corFoto = {}) {
  return marcas.map((b) => ({ ...b, modelos: b.modelos.map((m) => {
    const nome = corFoto[m.id]; if (!nome) return m;
    const cor = m.variacoes.flatMap((v) => v.cores).find((c) => norm(c.nome) === norm(nome));
    return cor ? { ...m, foto: cor.foto || m.foto, corDestaque: cor.nome } : m;
  }) }));
}

// tv-loja-v13 (dono: "temos uma foto cadastrada no sistema chamada de blueprint, quero substituir de todos os celulares por essa que
// fizemos agora com uma melhoria; no blueprint temos que gerar manualmente, quero que gere automaticamente"): o blueprint do modelo
// passa a ser a FICHA da TV (/tv?ficha=<id>&render=1). blueprintHash = o que aparece na ficha; a Telma (servidor da loja) tira a foto
// da página quando o hash muda e manda para POST /agent/monitor/tv/blueprint.
const BLUEPRINT_LAYOUT = 'tv-ficha-2'; // v14: fonte da ficha cabe no card (mudou o desenho → gera de novo)
/** Hash do que aparece na ficha (muda → gera de novo). Pura. */
function hashBlueprint(m, tema = 'natal-azul') {
  const fotoCor = (m.variacoes.flatMap((v) => v.cores).find((c) => c.foto) || {}).foto || '';
  return crypto.createHash('sha256').update(JSON.stringify({ v: BLUEPRINT_LAYOUT, tema, marca: m.marca, nome: m.nome, ficha: m.ficha,
    foto: m.fotoPai || fotoCor || m.foto, esp: m.ficha && m.ficha.length ? [] : m.especificacoes })).digest('hex');
}
function comBlueprint(marcas) {
  for (const b of marcas) for (const m of b.modelos) m.blueprintHash = m.modeloDbId ? hashBlueprint(m) : '';
  return marcas;
}

/** Foto do produto pai de cada modelo (a que mostra todas as cores): Map(model_id → url). */
async function fotosDosPais(pool, grupos) {
  const ids = [...new Set(grupos.flatMap((g) => g.products.map((p) => String(p.model_id || ''))).filter(Boolean))];
  const out = new Map(); if (!ids.length) return out;
  try {
    const [rs] = await pool.query("SELECT model_id, images FROM products WHERE is_parent = 1 AND status = 'active' AND model_id IN (?) ORDER BY updated_at DESC", [ids]);
    for (const r of rs) { const u = lista(r.images)[0]; if (u && !out.has(String(r.model_id))) out.set(String(r.model_id), u); }
  } catch { /* sem pai: usa a foto da cor */ }
  return out;
}

function createTvLoja(deps) {
  const { pool, calculateCardInstallment, attachCatalogModelColorImages, loadBrandOrder, agora = () => Date.now(), gerarCatalogo = null, clima = createClimaTv() } = deps;
  let cache = null; let cacheEm = 0; let carregando = null;
  const estados = new Map(); // tela ('' = todas) → estado

  async function gerar() {
    const [rows] = await pool.query(`SELECT p.id,p.name,p.brand,p.model_id,p.specs,p.custom_fields,p.images,p.video_url,p.marketing_video_url,m.description AS model_description,m.custom_specs AS model_custom_specs,m.template_values AS model_template_values,m.blueprint_source_hash AS model_blueprint_hash,
      m.display AS model_display,m.battery_mah AS model_battery_mah,m.main_camera_mpx AS model_main_camera_mpx,m.selfie_camera_mpx AS model_selfie_camera_mpx,m.chipset AS model_chipset,m.nfc AS model_nfc,m.network AS model_network,m.resistencia AS model_resistencia,m.antutu AS model_antutu,
      p.price_retail,p.price_promo,p.promo_start,p.promo_end,p.stock_quantity,p.status,p.hide_from_catalog,p.offer_visibility,p.is_parent,p.is_combo,
      (SELECT COUNT(*) FROM units u1 WHERE u1.product_id=p.id) AS serialized_unit_count,
      (SELECT COUNT(*) FROM units u2 WHERE u2.product_id=p.id AND u2.status='available') AS available_serialized_units,
      c.name AS category_name,b.name AS brand_name,m.name AS model_name FROM products p
      LEFT JOIN categories c ON c.id=p.category_id LEFT JOIN brands b ON b.id=p.brand LEFT JOIN models m ON m.id=p.model_id
      WHERE p.status='active' ORDER BY p.name,p.id`);
    let ordem = null; try { ordem = loadBrandOrder ? await loadBrandOrder() : null; } catch { ordem = null; }
    // tv-loja-v11 (dono: "vamos colocar os tablets para mostrar também e na página do admin"): tablet entra na TV como celular
    // (mesma regra de estoque e preço da lista); a lista de preços do WhatsApp continua só com celulares.
    const tablet = (r) => /^tablets?\b/.test(norm(r.category_name));
    for (const r of rows) if (tablet(r)) { r.tv_tablet = 1; r.category_name = 'Smartphones'; }
    const grupos = buildPriceListGroups(rows, null, null, 'cash', ordem);
    const usados = new Set(grupos.flatMap((g) => g.products.map((p) => String(p.id))));
    const comFoto = attachCatalogModelColorImages ? await attachCatalogModelColorImages(rows.filter((r) => usados.has(String(r.id))), 'https://mercadodovale.com.br') : rows;
    const porId = new Map(comFoto.map((p) => [String(p.id), p]));
    for (const g of grupos) g.products = g.products.map((p) => porId.get(String(p.id)) || p);
    const hex = new Map();
    try { const [cs] = await pool.query('SELECT name, hex_code FROM colors WHERE active=1'); for (const c of cs) if (c.hex_code) hex.set(norm(c.name), String(c.hex_code)); } catch { /* sem cores: só o nome */ }
    const cartao = new Map();
    for (const p of new Set(grupos.map((g) => g.priceCents))) { try { const c = calculateCardInstallment ? await calculateCardInstallment(p, 12) : null; if (c) cartao.set(p, c); } catch { /* sem taxa: só Pix */ } }
    return { atualizadoEm: new Date(agora()).toISOString(), tema: 'natal-azul', instagram: '@mercadodovale_', site: 'www.mercadodovale.com.br',
      marcas: comBlueprint(montarCatalogo(grupos, { hex, cartao, fotoPai: await fotosDosPais(pool, grupos) })) };
  }

  async function catalogo() {
    if (cache && agora() - cacheEm < CACHE_MS) return cache;
    if (!carregando) carregando = (gerarCatalogo || gerar)().then((c) => { cache = c; cacheEm = agora(); return c; }).finally(() => { carregando = null; });
    try { return await carregando; } catch (e) { if (cache) return cache; throw e; }
  }

  const CATALOGO = () => ({ modo: 'catalogo', modelo: null, ate: 0, em: agora() });
  const telaDe = (t) => String(t ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 40);
  /** Estado de uma TV: o dela se o operador escolheu ela; senão o de "todas". Modelo volta ao catálogo em 2 min. */
  function lerEstado(tela = '') {
    const t = telaDe(tela);
    for (const [k, e] of estados) if (e.modo !== 'catalogo' && agora() > e.ate) estados.set(k, CATALOGO());
    const propria = t ? estados.get(t) : null; const geral = estados.get('') || CATALOGO();
    const e = propria && propria.em >= geral.em ? propria : geral;
    return { ...e, tela: t, agora: agora() };
  }

  async function mostrar(body = {}) {
    const t = telaDe(body.tela);
    const id = body.modelo == null || body.modelo === '' ? null : String(body.modelo).slice(0, 300);
    if (!t) estados.clear(); // "todas": vale para todas as TVs
    // tv-loja-v8 (dono: "criar a opção de comparar ... para até 4 aparelhos como se fosse uma tabela do excel sem linhas e com a
    // foto principal em cima"): { exibir: 'comparar', modelos: [2 a 4 ids] } → tabela na TV por 3 min
    if (body.exibir === 'comparar') {
      const ids = [...new Set((Array.isArray(body.modelos) ? body.modelos : []).map((x) => String(x).slice(0, 300)))];
      if (ids.length < 2 || ids.length > 4) throw Object.assign(new Error('Escolha de 2 a 4 celulares para comparar.'), { statusCode: 400 });
      const cat = await catalogo(); const todos = new Set(cat.marcas.flatMap((b) => b.modelos.map((m) => m.id)));
      if (!ids.every((x) => todos.has(x))) throw Object.assign(new Error('Algum celular não está mais à venda. Atualize a lista.'), { statusCode: 404 });
      estados.set(t, { modo: 'comparar', modelo: null, modelos: ids, exibir: 'comparar', ate: agora() + 3 * 60e3, em: agora() });
      return lerEstado(t);
    }
    if (!id) { estados.set(t, CATALOGO()); return lerEstado(t); }
    const cat = await catalogo();
    if (!cat.marcas.some((b) => b.modelos.some((m) => m.id === id))) throw Object.assign(new Error('Esse celular não está mais à venda. Atualize a lista.'), { statusCode: 404 });
    const exibir = ['specs', 'video'].includes(body.exibir) ? body.exibir : 'aparelho'; // tv-loja-v7: aparelho | specs | video
    estados.set(t, { modo: 'modelo', modelo: id, exibir, ate: agora() + (exibir === 'video' ? 5 * 60e3 : VOLTA_MS), em: agora() });
    return lerEstado(t);
  }

  // tv-loja-v3: programação (uma linha em tv_loja_config)
  let progPronto = null;
  const ensureProg = () => (progPronto ||= pool.query(`CREATE TABLE IF NOT EXISTS tv_loja_config (k VARCHAR(40) PRIMARY KEY, v TEXT NOT NULL)
    DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { progPronto = null; throw e; }));
  async function lerProg() {
    await ensureProg();
    const [[r]] = await pool.query("SELECT v FROM tv_loja_config WHERE k = 'programacao'");
    let v = {}; try { v = JSON.parse(r?.v || '{}'); } catch { v = {}; }
    return validarProg(v);
  }
  async function salvarProg(b = {}) {
    const v = validarProg(b);
    await ensureProg();
    await pool.query("INSERT INTO tv_loja_config (k, v) VALUES ('programacao', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(v)]);
    cache = null; // a TV pega na próxima leitura do catálogo
    return v;
  }
  // tv-video-leve-v1 (30/12/2026): o chip da TV não aceita vídeo de 720×1280; ele cai no decodificador reserva, que quebra ao fechar.
  // O servidor da loja (tv-videos.mjs) confere cada vídeo da TV e manda uma cópia de até 864 px a 30 quadros só para ela; o vídeo do
  // cadastro não muda. tv_loja_config 'videos-tv' = { linkOriginal: { assinatura, url } } (url vazio = o original já serve).
  async function lerVideosTv() {
    await ensureProg();
    const [[r]] = await pool.query("SELECT v FROM tv_loja_config WHERE k = 'videos-tv'");
    const v = json(r?.v); return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  }
  const originaisDe = (c) => [...new Set(c.marcas.flatMap((b) => b.modelos.map((m) => m.video)).filter(Boolean))];
  async function listarVideosTv() {
    const [c, feitos] = [await catalogo(), await lerVideosTv()];
    return { videos: originaisDe(c).map((original) => ({ original, assinatura: feitos[original]?.assinatura || '', url: feitos[original]?.url || '' })) };
  }
  async function salvarVideoTv(b = {}) {
    const original = String(b.original || ''); const assinatura = String(b.assinatura || '').slice(0, 120);
    const atuais = originaisDe(await catalogo());
    if (!assinatura || !atuais.includes(original)) throw Object.assign(new Error('vídeo fora da TV'), { statusCode: 404 });
    let url = '';
    if (b.mp4) {
      const buf = Buffer.from(String(b.mp4), 'base64');
      if (buf.length < 10000 || buf.length > 40e6 || buf.toString('latin1', 4, 8) !== 'ftyp') throw Object.assign(new Error('vídeo inválido (MP4 de até 40 MB)'), { statusCode: 400 });
      const fs = require('node:fs'); const pth = require('node:path');
      const dir = pth.join(deps.uploadsDir || pth.join(__dirname, '..', 'uploads'), 'tv-videos');
      const nome = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 20)}.mp4`;
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(pth.join(dir, nome), buf);
      url = `${process.env.API_BASE_URL || 'https://api.xiaomipetrolina.com.br'}/images/tv-videos/${nome}`;
    }
    const mapa = await lerVideosTv(); mapa[original] = { assinatura, url };
    for (const k of Object.keys(mapa)) if (!atuais.includes(k)) delete mapa[k]; // aparelho saiu da TV
    await pool.query("INSERT INTO tv_loja_config (k, v) VALUES ('videos-tv', ?) ON DUPLICATE KEY UPDATE v = VALUES(v)", [JSON.stringify(mapa)]);
    return { ok: true, url };
  }
  /** Troca o vídeo do aparelho pela cópia leve, quando existe. Pura. */
  const comVideoLeve = (marcas, mapa) => marcas.map((b) => ({ ...b, modelos: b.modelos.map((m) => (m.video && mapa[m.video]?.url ? { ...m, video: mapa[m.video].url } : m)) }));

  async function catalogoComProg() {
    const c = await catalogo();
    let programacao = { ...PADRAO_PROG };
    try { programacao = await lerProg(); } catch { /* sem a tabela: padrão */ }
    let leves = {}; try { leves = await lerVideosTv(); } catch { /* sem a tabela: vídeo original */ }
    return { ...c, marcas: comVideoLeve(aplicarCorFoto(c.marcas, programacao.corFoto), leves), programacao, campos: CAMPOS_FICHA, clima: clima.ler() }; // clima-tv-v1
  }

  /** tv-loja-v13: grava o blueprint (JPEG da ficha) no modelo. Só aceita o hash que o catálogo calcula agora. */
  async function salvarBlueprint(b = {}) {
    const id = String(b.modeloDbId || '').trim(); const hash = String(b.hash || '').toLowerCase();
    if (!/^[\w-]{1,64}$/.test(id) || !/^[a-f0-9]{64}$/.test(hash)) throw Object.assign(new Error('modelo ou hash inválido'), { statusCode: 400 });
    const cat = await catalogo();
    const m = cat.marcas.flatMap((x) => x.modelos).find((x) => x.modeloDbId === id);
    if (!m) throw Object.assign(new Error('modelo fora da TV'), { statusCode: 404 });
    if (m.blueprintHash !== hash) throw Object.assign(new Error('a ficha mudou: gere de novo'), { statusCode: 409 });
    const buf = Buffer.from(String(b.jpeg || ''), 'base64');
    if (buf.length < 20000 || buf.length > 6e6 || buf[0] !== 0xff || buf[1] !== 0xd8) throw Object.assign(new Error('imagem inválida (JPEG de 20 KB a 6 MB)'), { statusCode: 400 });
    const nome = `blueprint-${m.nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || id}-${hash.slice(0, 12)}.jpg`;
    const dir = (deps.uploadsDir) || require('node:path').join(__dirname, '..', 'uploads');
    const rel = `products/blueprints/${nome}`;
    const fs = require('node:fs'); const pth = require('node:path');
    fs.mkdirSync(pth.join(dir, 'products/blueprints'), { recursive: true });
    fs.writeFileSync(pth.join(dir, rel), buf);
    const url = `${process.env.API_BASE_URL || 'https://api.xiaomipetrolina.com.br'}/images/${rel}?v=${hash.slice(0, 12)}`;
    await pool.query('UPDATE models SET blueprint_image_url = ?, blueprint_source_hash = ?, blueprint_generated_at = NOW() WHERE id = ?', [url, hash, id]);
    cache = null;
    return { ok: true, url };
  }

  return { catalogo, catalogoComProg, lerEstado, mostrar, lerProg, salvarProg, salvarBlueprint, listarVideosTv, salvarVideoTv };
}

const IP = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const MAC = /^[0-9a-f]{2}(?::[0-9a-f]{2}){5}$/;
const falha = (m, c = 400) => Object.assign(new Error(m), { statusCode: c });
const json = (v) => { if (v && typeof v === 'object') return v; try { return JSON.parse(v || 'null'); } catch { return null; } };

/** Display do PDV → TV da loja (ou null se não é TV). Pura. */
function tvDoDisplay(d, st = null) {
  const cfg = (json(d.settings_json) || {}).tvLoja;
  if (!cfg || cfg.ativa !== true) return null;
  const ip = IP.test(String(cfg.ip || '').trim()) ? String(cfg.ip).trim() : '';
  const macCad = String(cfg.mac || '').trim().toLowerCase().replace(/-/g, ':');
  const mac = MAC.test(macCad) ? macCad : (MAC.test(String(st?.mac || '')) ? st.mac : '');
  return { id: String(d.id), nome: String(d.name || ''), ip, mac, porta: 5555, ligado: !!Number(d.is_active) && cfg.horarioAuto !== false,
    ativo: !!Number(d.is_active), pareada: !!d.paired_at, vistaEm: d.visto_em ? new Date(d.visto_em).getTime() : null,
    instalar: st?.instalar || null, status: json(st?.status_json), url: 'https://www.mercadodovale.com.br/tv' };
}

// tv-loja-v2: as TVs são Displays Android (Admin → Displays Android, igual ao totem) marcados como "TV da loja".
function createTvCadastro({ pool, agora = () => Date.now() }) {
  let pronto = null;
  // collation igual à do pdv_displays: com a padrão o JOIN quebrava ("Illegal mix of collations")
  const ensure = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS tv_loja_status (
    display_id CHAR(36) PRIMARY KEY, instalar VARCHAR(20) NULL, mac VARCHAR(20) NULL, status_json TEXT NULL,
    atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`).catch((e) => { pronto = null; throw e; }));
  async function listar() {
    await ensure();
    const [rows] = await pool.query(`SELECT d.id, d.name, d.is_active, d.settings_json, d.paired_at,
        (SELECT MAX(t.last_seen_at) FROM pdv_display_tokens t WHERE t.display_id = d.id AND t.revoked_at IS NULL) AS visto_em,
        s.instalar, s.mac, s.status_json
      FROM pdv_displays d LEFT JOIN tv_loja_status s ON s.display_id = d.id ORDER BY d.created_at, d.id`);
    return { tvs: rows.map((r) => tvDoDisplay(r, r)).filter(Boolean) };
  }
  async function existe(id) {
    const { tvs } = await listar(); const tv = tvs.find((t) => t.id === String(id || ''));
    if (!tv) throw falha('TV não encontrada (o display precisa estar marcado como TV da loja).', 404);
    return tv;
  }
  async function instalar(b = {}) {
    const tv = await existe(b.id);
    if (!tv.ip) throw falha('Informe o IP da TV no display (Editar → TV da loja).');
    await pool.query(`INSERT INTO tv_loja_status (display_id, instalar) VALUES (?, 'pendente') ON DUPLICATE KEY UPDATE instalar = 'pendente'`, [tv.id]);
    return listar();
  }
  /** A Telma conta como foi: { id, instalar?: 'ok'|'erro'|'aceitar'|'instalando', mac?, status: {texto, erro, ligada} }. */
  async function status(b = {}) {
    const tv = await existe(b.id);
    const st = { ...(b.status && typeof b.status === 'object' ? b.status : {}), em: agora() };
    const mac = MAC.test(String(b.mac || '').toLowerCase()) ? String(b.mac).toLowerCase() : null;
    const inst = ['ok', 'erro', 'aceitar', 'instalando'].includes(b.instalar) ? (b.instalar === 'ok' ? null : b.instalar) : undefined;
    await pool.query(`INSERT INTO tv_loja_status (display_id, instalar, mac, status_json) VALUES (?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE status_json = VALUES(status_json), mac = COALESCE(VALUES(mac), mac)${inst !== undefined ? ', instalar = VALUES(instalar)' : ''}`,
    [tv.id, inst ?? null, mac, JSON.stringify(st).slice(0, 4000)]);
    return { ok: true };
  }
  /** Código de pareamento (o mesmo do totem: tabela pdv_display_pairing_codes) para a Telma parear a TV sozinha. */
  async function codigo(b = {}) {
    const tv = await existe(b.id);
    const code = `${String(crypto.randomInt(0, 1000)).padStart(3, '0')}-${String(crypto.randomInt(0, 1000)).padStart(3, '0')}`;
    await pool.query(`INSERT INTO pdv_display_pairing_codes (id, display_id, code_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(NOW(), INTERVAL 10 MINUTE))`,
      [crypto.randomUUID(), tv.id, crypto.createHash('sha256').update(code).digest('hex')]);
    return { code, url: `${tv.url}?parear=${code}` };
  }
  return { listar, instalar, status, codigo };
}

function registerTvLojaRoutes(fastify, deps) {
  const tv = createTvLoja({ ...deps, loadBrandOrder: deps.loadBrandOrder || (deps.pool ? require('./brandOrder.cjs').createBrandOrder({ pool: deps.pool }).ler : null) });
  const erro = (reply, e) => reply.code(e?.statusCode || 500).send({ error: e?.statusCode ? e.message : 'TV indisponível agora.' });
  fastify.get('/public/tv/catalogo', async (req, reply) => { try { reply.header('Cache-Control', 'no-store'); return await tv.catalogoComProg(); } catch (e) { return erro(reply, e); } });
  fastify.get('/public/tv/estado', async (req, reply) => { reply.header('Cache-Control', 'no-store'); return tv.lerEstado(req.query?.tela); });
  if (typeof deps.requireAdminBearerToken === 'function') fastify.post('/admin/tv/mostrar', { preHandler: deps.requireAdminBearerToken }, async (req, reply) => { try { reply.header('Cache-Control', 'no-store'); return await tv.mostrar(req.body || {}); } catch (e) { return erro(reply, e); } });
  // tv-loja-v2: cadastro das TVs
  const cad = createTvCadastro({ pool: deps.pool });
  const chave = Buffer.from(String(deps.monitorKey ?? process.env.MDV_MONITOR_KEY ?? ''));
  const monitorOk = (h = {}) => { const g = Buffer.from(String(h['x-agent-key'] || '')); return chave.length >= 32 && g.length === chave.length && crypto.timingSafeEqual(g, chave); };
  const rota = (fn, de) => async (req, reply) => { try { reply.header('Cache-Control', 'no-store'); return await fn(de === 'q' ? (req.query || {}) : (req.body || {})); } catch (e) { return erro(reply, e); } };
  if (typeof deps.requireAdminBearerToken === 'function') {
    const admin = { preHandler: deps.requireAdminBearerToken };
    fastify.get('/admin/tv/tvs', admin, rota(cad.listar, 'q'));
    fastify.post('/admin/tv/instalar', admin, rota(cad.instalar));
    fastify.get('/admin/tv/programacao', admin, rota(() => tv.lerProg(), 'q'));
    fastify.post('/admin/tv/programacao', admin, rota((b) => tv.salvarProg(b)));
  }
  const monitor = (fn, de) => async (req, reply) => (monitorOk(req.headers) ? rota(fn, de)(req, reply) : reply.code(401).send({ error: 'Chave do monitor inválida.' }));
  fastify.get('/agent/monitor/tv/lista', monitor(cad.listar, 'q'));
  fastify.post('/agent/monitor/tv/status', monitor(cad.status));
  fastify.post('/agent/monitor/tv/codigo', monitor(cad.codigo));
  fastify.post('/agent/monitor/tv/blueprint', monitor((b) => tv.salvarBlueprint(b))); // tv-loja-v13
  fastify.get('/agent/monitor/tv/videos', monitor(() => tv.listarVideosTv(), 'q')); // tv-video-leve-v1
  fastify.post('/agent/monitor/tv/video', monitor((b) => tv.salvarVideoTv(b)));
  return tv;
}

module.exports = { hashBlueprint, comBlueprint, fichaDe, aplicarCorFoto, FICHA_CAMPOS, CAMPOS_FICHA, especificacoesDe, registerTvLojaRoutes, createTvLoja, createTvCadastro, tvDoDisplay, validarProg, PADRAO_PROG, montarCatalogo, memorias, VOLTA_MS };
