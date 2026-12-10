'use strict';
// seo-gsc-v1 (10/12/2026, dono: "Voltamos ao SEO" / sala do SEO com o mural do ranking): dados do Google Search Console do MdV para o painel
// (Rita/Ramon do Ranking), pela conta de serviço do projeto gestao-mdv (FIREBASE_SERVICE_ACCOUNT_PATH; acesso Restrito, só leitura, dado pelo
// dono em 10/12). A chave fica na VPS: o painel só recebe os números.
//   GET /agent/monitor/seo/gsc?inicio=AAAA-MM-DD&fim=AAAA-MM-DD&dim=query|page|date&limite=500 (chave do monitor)
const crypto = require('node:crypto');
const fs = require('node:fs');
const MARK = 'seo-gsc-v1';
const SITE = 'sc-domain:mercadodovale.com.br';
const DIMS = new Set(['query', 'page', 'date', 'device', 'country']);
const DIA = /^\d{4}-\d{2}-\d{2}$/;

function createSeoGsc({ keyPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH, fetchImpl = globalThis.fetch, now = () => Date.now(), site = SITE } = {}) {
  let token = null; let validade = 0;
  async function acesso() {
    if (token && now() < validade - 60e3) return token;
    if (!keyPath) throw Object.assign(new Error('Conta de serviço do Google não configurada.'), { statusCode: 503 });
    const j = JSON.parse(fs.readFileSync(keyPath, 'utf8'));
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const t = Math.floor(now() / 1000);
    const corpo = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: j.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600 })}`;
    const sig = crypto.createSign('RSA-SHA256').update(corpo).sign(j.private_key).toString('base64url');
    const r = await fetchImpl('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${corpo}.${sig}`, signal: AbortSignal.timeout(20000) });
    const d = await r.json().catch(() => ({}));
    if (!d.access_token) throw Object.assign(new Error('O Google não deu acesso à conta de serviço.'), { statusCode: 502 });
    token = d.access_token; validade = now() + (Number(d.expires_in) || 3600) * 1000;
    return token;
  }
  async function consulta(q = {}) {
    const inicio = String(q.inicio || ''); const fim = String(q.fim || '');
    if (!DIA.test(inicio) || !DIA.test(fim) || inicio > fim) throw Object.assign(new Error('inicio e fim (AAAA-MM-DD) inválidos.'), { statusCode: 400 });
    const dims = String(q.dim || 'query').split(',').map((x) => x.trim()).filter((x) => DIMS.has(x)).slice(0, 2);
    if (!dims.length) throw Object.assign(new Error('dim inválida.'), { statusCode: 400 });
    const limite = Math.min(Math.max(Number.parseInt(q.limite, 10) || 500, 1), 5000);
    const r = await fetchImpl(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, { method: 'POST',
      headers: { authorization: `Bearer ${await acesso()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ startDate: inicio, endDate: fim, dimensions: dims, rowLimit: limite, dataState: 'final' }), signal: AbortSignal.timeout(30000) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(`Search Console respondeu ${r.status}: ${String(d?.error?.message || '').slice(0, 160)}`), { statusCode: 502 });
    return { site, inicio, fim, dim: dims, linhas: (d.rows || []).map((x) => ({ chave: x.keys, cliques: x.clicks, impressoes: x.impressions, ctr: Math.round(x.ctr * 10000) / 100, posicao: Math.round(x.position * 10) / 10 })) };
  }
  function register(fastify, { authorize }) {
    fastify.get('/agent/monitor/seo/gsc', async (req, reply) => {
      if (!authorize(req.headers)) return reply.code(401).send({ error: 'unauthorized' });
      try { reply.header('Cache-Control', 'no-store'); return await consulta(req.query || {}); }
      catch (e) { return reply.code(e.statusCode || 500).send({ error: String(e.message || e).slice(0, 300) }); }
    });
  }
  return { consulta, register, acesso };
}
module.exports = { MARK, SITE, createSeoGsc };
