'use strict';
// vitor-verificacao-v1 (07/12/2026): antes de um alerta de agente da API do MdV (hoje: Estela, venda com problema) ir para o WhatsApp,
// ele passa pelo 🕵️ Vítor da Verificação, que mora no painel do servidor de casa (CCE).
// Caminho: a API manda o alerta para a rota do painel (POST /api/vitor/conferir, chave do monitor), o Vítor confere nos dados reais
// (só lendo) e responde: falso (não vai), real (vai com "✅ Conferido pelo Vítor" e a prova) ou sem_conferencia (vai com "⚠ não deu
// para conferir"). Painel fora, erro ou tempo esgotado = o alerta sai direto (nunca perder um alerta).
// Aqui não há escrita nenhuma: só um POST para o painel com o texto e os dados do alerta (sem dado de cliente além do número do pedido).
const { linhas } = require('./agentText.cjs');

const URL_PADRAO = 'http://127.0.0.1:22018/api/vitor/conferir'; // túnel do painel na VPS (painel-tunel, porta 22018)
const PRAZO_PADRAO_MS = 200_000; // o painel tem 3 min (configurável lá) + folga da rede

function createVitorGate({ url = process.env.MDV_VITOR_URL || URL_PADRAO, key = process.env.MDV_MONITOR_KEY || '', fetchImpl = globalThis.fetch,
  timeoutMs = Number(process.env.MDV_VITOR_TIMEOUT_MS) || PRAZO_PADRAO_MS, ligado = process.env.MDV_VITOR !== '0', logger = console } = {}) {
  /** Pergunta ao Vítor. Nunca lança: falha = { veredito: 'painel_fora', motivo }. */
  async function conferir({ agente, tipo, texto, dados = {} } = {}) {
    if (!ligado) return { veredito: 'desligado', motivo: 'Vítor desligado (MDV_VITOR=0)' };
    if (!key || typeof fetchImpl !== 'function') return { veredito: 'painel_fora', motivo: 'sem chave do monitor para falar com o painel' };
    try {
      const r = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-agent-key': key },
        body: JSON.stringify({ agente, tipo, texto: String(texto || '').slice(0, 4000), dados }), signal: AbortSignal.timeout(timeoutMs) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { veredito: 'painel_fora', motivo: `painel respondeu ${r.status}` };
      if (!['falso', 'real', 'sem_conferencia'].includes(j.veredito)) return { veredito: 'painel_fora', motivo: 'resposta do painel sem veredito' };
      return { veredito: j.veredito, motivo: String(j.motivo || '').slice(0, 400), linhas: Array.isArray(j.linhas) ? j.linhas.map((l) => String(l).slice(0, 300)).slice(0, 12) : [], id: j.id || null };
    } catch (e) {
      logger.warn?.(`[vitor] painel não respondeu: ${e.message}`);
      return { veredito: 'painel_fora', motivo: /timeout|abort/i.test(String(e?.name || e?.message)) ? 'tempo esgotado esperando o painel' : `painel fora (${String(e.message).slice(0, 120)})` };
    }
  }
  return { conferir, url };
}

/** O que fazer com o alerta depois da resposta: { enviar, texto, status }. */
function aplicarVeredito(texto, v) {
  const base = String(texto || '');
  if (v?.veredito === 'falso') return { enviar: false, status: 'falso', texto: `${base}\n\n🕵️ Vítor: falso alarme, não foi ao dono.\n${linhas('', v.motivo || '').join('\n')}`.trim() };
  if (v?.veredito === 'real') return { enviar: true, status: 'problema', texto: [base, '', '✅ Conferido pelo Vítor', ...(v.linhas || [])].join('\n') };
  if (v?.veredito === 'sem_conferencia') return { enviar: true, status: 'problema', texto: [base, '', `⚠ não deu para conferir: ${v.motivo || 'sem motivo'}`].join('\n') };
  if (v?.veredito === 'painel_fora') return { enviar: true, status: 'problema', texto: [base, '', `⚠ não deu para conferir: ${v.motivo || 'painel do Vítor fora'} (aviso direto)`].join('\n') };
  return { enviar: true, status: 'problema', texto: base }; // desligado: igual a antes
}

module.exports = { createVitorGate, aplicarVeredito, URL_PADRAO };
