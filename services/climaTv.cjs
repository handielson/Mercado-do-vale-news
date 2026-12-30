'use strict';
// clima-tv-v1 (30/12/2026, dono: "uns cardzinhos no canto superior esquerdo só para mostrar a temperatura da cidade, Petrolina e
// Juazeiro, tanto a temperatura como a sensação térmica"): o servidor busca e a TV recebe pronto dentro de /public/tv/catalogo.
// Fonte: MET Norway (api.met.no, CC BY 4.0, uso comercial permitido; pede User-Agent com contato e guardar a resposta).
const CIDADES = Object.freeze([
  { cidade: 'Petrolina', lat: '-9.3891', lon: '-40.5030' },
  { cidade: 'Juazeiro', lat: '-9.4111', lon: '-40.4986' },
]);
const VALE_MS = 20 * 60e3; // busca de novo
const TENTA_MS = 5 * 60e3; // deu erro: espera antes de tentar outra vez
const VELHO_MS = 3 * 3600e3; // mais velho que isso sai da tela (melhor sem card do que errado)

/** Sensação térmica pelo índice de calor (NOAA/NWS), o mesmo dos apps de celular; abaixo de 27 °C é a própria temperatura. Pura. */
function sensacao(c, ur) {
  const t = c * 9 / 5 + 32; const r = Math.min(100, Math.max(0, ur));
  const simples = 0.5 * (t + 61 + (t - 68) * 1.2 + r * 0.094);
  if ((simples + t) / 2 < 80) return c;
  let h = -42.379 + 2.04901523 * t + 10.14333127 * r - 0.22475541 * t * r - 0.00683783 * t * t - 0.05481717 * r * r
    + 0.00122874 * t * t * r + 0.00085282 * t * r * r - 0.00000199 * t * t * r * r;
  if (r < 13 && t <= 112) h -= ((13 - r) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
  else if (r > 85 && t <= 87) h += ((r - 85) / 10) * ((87 - t) / 5);
  return (h - 32) * 5 / 9;
}

/** Temperatura e umidade neste minuto, entre as duas horas vizinhas da previsão. Pura. */
function noMomento(dados, agora) {
  const s = (dados?.properties?.timeseries || []).map((x) => ({ em: Date.parse(x.time), t: x.data?.instant?.details?.air_temperature, ur: x.data?.instant?.details?.relative_humidity }))
    .filter((x) => Number.isFinite(x.em) && Number.isFinite(x.t) && Number.isFinite(x.ur));
  const i = s.findIndex((x) => x.em > agora);
  if (i <= 0 || s[i].em - s[i - 1].em > 6 * 3600e3) return null; // agora fora da previsão
  const a = s[i - 1]; const b = s[i]; const k = (agora - a.em) / (b.em - a.em);
  const t = a.t + (b.t - a.t) * k; const ur = a.ur + (b.ur - a.ur) * k;
  if (t < -5 || t > 50) return null;
  return { temp: Math.round(t), sensacao: Math.round(sensacao(t, ur)) };
}

function createClimaTv({ fetchImpl = globalThis.fetch, agora = () => Date.now() } = {}) {
  let dados = null; let em = 0; let tentouEm = 0; let buscando = null;
  async function buscar() {
    tentouEm = agora();
    const novos = await Promise.all(CIDADES.map(async (c) => {
      const r = await fetchImpl(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${c.lat}&lon=${c.lon}`,
        { headers: { 'User-Agent': 'MercadoDoVale-TV/1.0 www.mercadodovale.com.br' }, signal: AbortSignal.timeout(10000) });
      if (!r.ok) throw new Error(`met.no ${r.status}`);
      const j = await r.json(); if (!noMomento(j, agora())) throw new Error('met.no sem dado agora');
      return j;
    }));
    dados = novos; em = agora();
  }
  /** Nunca espera nem dá erro: devolve o que tem e atualiza por trás. [] = a TV não mostra o card. */
  function ler() {
    const n = agora();
    if (!buscando && n - em > VALE_MS && n - tentouEm > (tentouEm > em ? TENTA_MS : 0)) buscando = buscar().catch(() => { /* fica o último */ }).finally(() => { buscando = null; });
    if (!dados || n - em > VELHO_MS) return [];
    return CIDADES.map((c, i) => { const v = noMomento(dados[i], n); return v && { cidade: c.cidade, ...v }; }).filter(Boolean);
  }
  return { ler, esperar: () => buscando };
}
module.exports = { createClimaTv, noMomento, sensacao, CIDADES };
