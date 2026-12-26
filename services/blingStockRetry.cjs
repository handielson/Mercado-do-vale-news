'use strict';
// bling-saida-429-v1 (26/12/2026): a baixa de estoque do PDV no Bling (resource=stock-sync) tenta de novo quando o Bling
// responde 429 (limite de 3 chamadas por segundo). Antes, a saída se perdia e o saldo do Bling ficava maior que o do MdV
// (vendas 56476FC3 e 6DBA6D48). Só o 429 é repetido: nele o Bling não lançou nada. Erro 5xx ou de rede NÃO repete,
// porque o lançamento pode ter entrado e repetir baixaria duas vezes.
const ESPERAS_MS = [700, 1200, 2000, 3000];

async function fetchBling429(url, options = {}, { fetchImpl = fetch, sleep = (t) => new Promise((r) => setTimeout(r, t)), esperas = ESPERAS_MS, random = Math.random } = {}) {
  for (let i = 0; ; i += 1) {
    const response = await fetchImpl(url, options);
    if (response.status !== 429 || i >= esperas.length) return response;
    await response.text?.().catch(() => {});
    // sorteio curto: os itens da mesma venda não voltam todos no mesmo instante
    await sleep(esperas[i] + Math.floor(random() * 300));
  }
}

module.exports = { fetchBling429, ESPERAS_MS };
