'use strict';

// texto-curto-v1 (03/12/2026): regra do dono para os avisos dos agentes no WhatsApp: "evite redações, use quebras de linhas".
// Uma ideia por linha, frases curtas. Aqui ficam o "quebrador" (texto livre → uma frase por linha) e o conferente usado
// nos testes (acha linha com mais de uma frase ou comprida demais). Texto entre aspas (fala do cliente/dono) não conta.

const FIM = /([.!?])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9(“"'¿¡])/gu;
const ASPAS = /"[^"\n]*"|“[^”\n]*”|'[^'\n]*'/g;

/** Divide um texto livre em frases (não corta dentro de aspas). */
function frases(texto) {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return [];
  const guard = [];
  const protegido = t.replace(ASPAS, (m) => { guard.push(m); return `\u0000${guard.length - 1}\u0000`; });
  return protegido.replace(FIM, '$1\n').split('\n')
    .map((f) => f.replace(/\u0000(\d+)\u0000/g, (_, i) => guard[Number(i)]).trim()).filter(Boolean);
}

/** "❗ Frase 1. Frase 2." → ["❗ Frase 1.", "   Frase 2."] */
function linhas(prefixo, texto, recuo = '   ') {
  return frases(texto).map((f, i) => (i === 0 ? `${prefixo}${f}` : `${recuo}${f}`));
}

/** Para testes: linhas com frases emendadas (mais de uma frase) ou compridas demais (> max sem contar aspas). */
function emendadas(texto, { max = 200 } = {}) {
  return String(texto ?? '').split('\n').filter((linha) => {
    const semAspas = linha.replace(ASPAS, '""').replace(/https?:\/\/\S+/g, 'URL');
    return semAspas.length > max || /[.!?]\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9(“"'¿¡]/u.test(semAspas);
  });
}

module.exports = { frases, linhas, emendadas };
