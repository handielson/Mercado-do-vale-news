'use strict';

// agent-ml-certificacao-v1 (09/12/2026, dono): "só podemos postar o que não precisa dessas certificações, a não ser que tenhamos elas;
// o agente faz a pesquisa e, se encontrar, coloca também no MdV para ficar preparado para as novas plataformas".
// - POST /agent/monitor/ml/certificacao {productId, orgao: anatel|inmetro|anvisa, numero, fonte (https), substituir?}
//   grava em products.specs.certificacoes.<orgao> = {numero, fonte, em, por: 'agente'}.
//   Regras: só número no formato de registro; fonte https obrigatória (a prova do que o agente achou);
//   número diferente do que já está no cadastro só com substituir: true (o dono decide). Nunca apaga produto nem outro campo.
// agent-ml-avisos-v1 (09/12/2026, dono): "um agente para receber as notificações do Mercado Livre e mandar para o agente corrigir".
// - GET /agent/monitor/ml/avisos-anuncios → anúncios que o ML parou e que precisam de correção (a corrigir, em revisão, inativos,
//   pausados por moderação). Sem estoque, pausado pelo vendedor e "baixando foto" ficam de fora (não são problema do anúncio).
//   Cache de 9 min. Por quê: o painel pergunta a cada 10 min; não martelar o ML.
// Mesma chave do monitor (x-agent-key). Sem dado de cliente.

const ORGAOS = ['anatel', 'inmetro', 'anvisa'];
const NUMERO_CERT = /^[0-9][0-9A-Za-z.\-/ ]{3,39}$/;
const CACHE_AVISOS_MS = 9 * 60e3;
const IGNORAR_SUB = new Set(['out_of_stock', 'paused_by_seller', 'picture_download_pending']);
const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });
const texto = (v, max = 500) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const json = (v, fallback) => { if (v == null) return fallback; if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return fallback; } };

// cert-caixa-v1 (16/12/2026, dono: "consegue pegar lá e ver se realmente é verdadeira a informação"): o número da Anatel conferido
// na base oficial de produtos homologados (dados abertos da Anatel, CSV atualizado pela agência). Baixa a cada 3 dias para /var/tmp.
// GET /agent/monitor/ml/certificacao/anatel?numero=12345-20-01234 → {achou, registros: [{situacao, fabricante, modelo, nomeComercial, ...}], fonte}
const ANATEL_ZIP = 'https://www.anatel.gov.br/dadosabertos/paineis_de_dados/certificacao_de_produtos/produtos_certificados.zip';
const ANATEL_FONTE = 'https://dados.gov.br/dados/conjuntos-dados/produtos-de-telecomunicacoes-homologados-pela-anatel';
const ANATEL_DIR = '/var/tmp/mdv-anatel';
const ANATEL_VALIDADE_MS = 3 * 24 * 3600e3;
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
/** Linha do CSV da Anatel → registro (cabeçalho por nome). Pura (testada). */
function registroAnatel(cols, idx) {
  const c = (k) => texto(String(cols[idx[k]] ?? ''), 200);
  return { numero: c('numero'), data: c('data'), solicitante: c('solicitante'), fabricante: c('fabricante'), modelo: c('modelo'), nomeComercial: c('nomeComercial'),
    tipo: c('tipo'), situacao: c('situacao') };
}
function indicesAnatel(cabecalho) {
  const h = cabecalho.map(semAcento);
  const achar = (re) => h.findIndex((x) => re.test(x));
  return { data: achar(/^\W*data da homologacao/), numero: achar(/^numero de homologacao/), solicitante: achar(/^nome do solicitante/), fabricante: achar(/^nome do fabricante/),
    modelo: achar(/^modelo$/), nomeComercial: achar(/^nome comercial/), tipo: achar(/^tipo do produto|^tipo de produto/), situacao: achar(/^situacao do requerimento/) };
}

function createCertificacao({ pool, request, now = () => Date.now(), anatelCsv = null } = {}) {
  if (!pool || typeof pool.query !== 'function') throw new Error('agent-ml-certificacao: falta pool');
  let cacheAvisos = null;
  let emCurso = null;

  async function gravar(body = {}) {
    const productId = texto(body.productId, 36);
    const orgao = texto(body.orgao, 10).toLowerCase();
    const numero = texto(body.numero, 40);
    const fonte = texto(body.fonte, 500);
    if (!/^[0-9a-z-]{1,36}$/i.test(productId)) throw fail('Informe o productId.');
    if (!ORGAOS.includes(orgao)) throw fail('Órgão inválido (anatel, inmetro ou anvisa).');
    if (!NUMERO_CERT.test(numero)) throw fail('Número de certificação inválido.');
    if (!https(fonte)) throw fail('Informe a fonte (link https) de onde o número foi achado.');
    const [rows] = await pool.query('SELECT id, specs FROM products WHERE id = ? LIMIT 1', [productId]);
    if (!rows?.length) throw fail('Produto não encontrado.', 404);
    const atual = json(rows[0].specs, {})?.certificacoes?.[orgao];
    const numAtual = typeof atual === 'string' ? atual : atual?.numero;
    if (numAtual && String(numAtual).trim() === numero) return { ok: true, igual: true, productId, orgao, numero };
    if (numAtual && body.substituir !== true) throw fail(`O cadastro já tem outro número de ${orgao} (${String(numAtual).slice(0, 40)}): só o dono troca.`, 409);
    const valor = JSON.stringify({ numero, fonte, em: new Date(now()).toISOString(), por: texto(body.por, 40) || 'agente' });
    await pool.query(
      `UPDATE products SET specs = JSON_SET(IF(JSON_VALID(specs), specs, JSON_OBJECT()), '$.certificacoes', COALESCE(JSON_EXTRACT(IF(JSON_VALID(specs), specs, JSON_OBJECT()), '$.certificacoes'), JSON_OBJECT()), ?, CAST(? AS JSON)), updated_at = NOW() WHERE id = ?`,
      [`$.certificacoes.${orgao}`, valor, productId]);
    return { ok: true, productId, orgao, numero };
  }

  async function seller() {
    const [rows] = await pool.query('SELECT user_id FROM mercado_livre_settings WHERE id = 1 LIMIT 1');
    const id = String(rows?.[0]?.user_id || '');
    if (!/^\d+$/.test(id)) throw fail('Conecte a conta principal do Mercado Livre.', 409);
    return id;
  }
  async function ids(uid, filtro) {
    const out = [];
    for (let offset = 0; offset < 400; offset += 50) {
      const r = await request(`/users/${uid}/items/search?${new URLSearchParams({ ...filtro, limit: '50', offset: String(offset) })}`, { method: 'GET' });
      const lote = Array.isArray(r?.results) ? r.results : [];
      out.push(...lote);
      if (lote.length < 50) break;
    }
    return out;
  }
  async function detalhe(uid, id) {
    const b = await request(`/items/${encodeURIComponent(id)}`, { method: 'GET' });
    const sub = Array.isArray(b?.sub_status) ? b.sub_status.map(String) : [];
    if (b?.status === 'active' || b?.status === 'closed') return null;
    if (b?.status === 'paused' && sub.length && sub.every((x) => IGNORAR_SUB.has(x))) return null;
    if (b?.status === 'paused' && !sub.length) return null; // sem motivo = pausa comum (o vendedor ou a transição de foto)
    let motivo = null;
    try { // melhor esforço: a infração de moderação ligada ao anúncio (marca, foto, certificação...)
      const inf = await request(`/moderations/infractions/${uid}?${new URLSearchParams({ related_item_id: String(id) })}`, { method: 'GET' });
      const l = Array.isArray(inf?.infractions) ? inf.infractions : Array.isArray(inf) ? inf : [];
      const x = l[0];
      if (x) motivo = texto([x.reason, x.remedy, x.element_type, x.filter_subgroup].filter(Boolean).map(String).join(' · '), 300) || null;
    } catch {}
    const sku = (Array.isArray(b?.attributes) ? b.attributes : []).find((a) => a?.id === 'SELLER_SKU')?.value_name || null;
    return { itemId: String(b.id), titulo: texto(b.title, 200), status: String(b.status || ''), subStatus: sub, tags: (Array.isArray(b.tags) ? b.tags : []).slice(0, 20).map(String),
      permalink: texto(b.permalink, 300), sku: sku ? String(sku).slice(0, 60) : null, motivo, atualizadoEm: b.last_updated || null };
  }
  async function montarAvisos() {
    const uid = await seller();
    const lista = [...new Set([...(await ids(uid, { status: 'paused' })), ...(await ids(uid, { status: 'under_review' })), ...(await ids(uid, { status: 'inactive' }))])];
    const itens = [];
    for (let i = 0; i < lista.length; i += 4) {
      const lote = await Promise.all(lista.slice(i, i + 4).map((id) => detalhe(uid, id).catch(() => null)));
      itens.push(...lote.filter(Boolean));
    }
    return { em: new Date(now()).toISOString(), conferidos: lista.length, itens };
  }
  async function avisos() {
    if (cacheAvisos && now() - cacheAvisos.t < CACHE_AVISOS_MS) return cacheAvisos.v;
    if (emCurso) return emCurso;
    emCurso = montarAvisos().then((v) => { cacheAvisos = { t: now(), v }; return v; }).finally(() => { emCurso = null; });
    return emCurso;
  }
  let baixando = null;
  async function arquivoAnatel() {
    if (anatelCsv) return anatelCsv;
    const fs = require('node:fs'); const path = require('node:path');
    const csv = path.join(ANATEL_DIR, 'Produtos_Homologados_Anatel.csv');
    let idade = Infinity; try { idade = now() - fs.statSync(csv).mtimeMs; } catch {}
    if (idade < ANATEL_VALIDADE_MS) return csv;
    baixando ||= (async () => {
      fs.mkdirSync(ANATEL_DIR, { recursive: true });
      const r = await fetch(ANATEL_ZIP, { signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error(`a Anatel respondeu ${r.status}`);
      const zip = path.join(ANATEL_DIR, 'p.zip');
      fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
      await new Promise((ok, erro) => require('node:child_process').execFile('python3', ['-c',
        'import zipfile,sys,shutil\nz=zipfile.ZipFile(sys.argv[1])\nn=[x for x in z.namelist() if x.lower().endswith(".csv")][0]\nwith z.open(n) as a, open(sys.argv[2]+".tmp","wb") as b: shutil.copyfileobj(a,b)',
        zip, csv], { timeout: 120000 }, (e) => (e ? erro(e) : ok())));
      fs.renameSync(`${csv}.tmp`, csv); fs.unlinkSync(zip);
    })().finally(() => { baixando = null; });
    try { await baixando; } catch (e) { if (!Number.isFinite(idade)) throw fail(`Não consegui baixar a base da Anatel: ${texto(e?.message || String(e), 120)}`, 502); }
    return csv;
  }
  async function anatel(query = {}) {
    const d = String(query.numero || '').replace(/\D/g, '');
    if (d.length !== 12 && d.length !== 10) throw fail('Número da Anatel com 12 dígitos (HHHHH-AA-FFFFF).');
    const csv = await arquivoAnatel();
    const rl = require('node:readline').createInterface({ input: require('node:fs').createReadStream(csv, { encoding: 'utf8' }), crlfDelay: Infinity });
    let idx = null; const registros = [];
    for await (const linha of rl) {
      if (!idx) { idx = indicesAnatel(linha.replace(/^\uFEFF/, '').split(';')); continue; }
      if (!linha.includes(d.slice(0, 5))) continue; // filtro rápido antes de quebrar a linha
      const cols = linha.split(';');
      if (String(cols[idx.numero] || '').replace(/\D/g, '').padStart(12, '0') !== d.padStart(12, '0')) continue;
      registros.push(registroAnatel(cols, idx));
      if (registros.length >= 40) break;
    }
    return { numero: d, achou: registros.length > 0, registros, fonte: ANATEL_FONTE };
  }
  return { gravar, avisos, anatel };
}

function requestPadrao(pool) {
  return async (resource, options = {}) => {
    const { mlRequest } = require('./mercadoLivreServer.cjs');
    const response = await mlRequest(pool, resource, { ...options, signal: AbortSignal.timeout(20000) });
    return response.status === 204 ? null : response.json();
  };
}

function registerAgentMlCertificacaoRoutes(fastify, { pool, authorize, request, now } = {}) {
  if (typeof authorize !== 'function') throw new Error('agent-ml-certificacao: falta authorize');
  const api = createCertificacao({ pool, request: request || requestPadrao(pool), now });
  const rota = (fn, de) => async (req, reply) => {
    if (!authorize(req.headers || {})) return reply.code(401).send({ error: 'Chave do monitor inválida.' });
    try { reply.header('Cache-Control', 'no-store'); return await fn(de === 'body' ? (req.body || {}) : (req.query || {})); }
    catch (error) {
      if (error?.statusCode) return reply.code(error.statusCode).send({ error: error.message });
      if (error?.remoteStatus) return reply.code(502).send({ error: `O Mercado Livre não respondeu (status ${Number(error.remoteStatus) || 0}). Tente de novo.` });
      console.error('[agent-ml-certificacao] falhou:', String(error?.message || error).slice(0, 200));
      return reply.code(500).send({ error: 'Falha na rota de certificação/avisos.' });
    }
  };
  fastify.post('/agent/monitor/ml/certificacao', rota(api.gravar, 'body'));
  fastify.get('/agent/monitor/ml/avisos-anuncios', rota(api.avisos, 'query'));
  fastify.get('/agent/monitor/ml/certificacao/anatel', rota(api.anatel, 'query')); // cert-caixa-v1
  return api;
}

module.exports = { ORGAOS, NUMERO_CERT, createCertificacao, registerAgentMlCertificacaoRoutes, registroAnatel, indicesAnatel };
