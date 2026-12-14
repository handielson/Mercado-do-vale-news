'use strict';
// bling-midia-v1 (13/12/2026): o PUT /produtos do Bling TROCA as fotos pelo que vai no corpo. As fotos guardadas no Bling vêm no GET
// como `midia.imagens.internas` (links temporários do S3) e NÃO são aceitas de volta nesse campo: mandar o GET inteiro (ou sem `midia`)
// apagava as fotos (53 produtos ativos sem foto depois da troca de NCM, achado em 13/12 21:40).
// Regra: todo PUT de produto do Bling passa por aqui. Externas ficam como estão; internas voltam como `imagensURL` (o Bling baixa de novo).
/** Mídia para o PUT a partir do produto lido no GET (pura). */
function midiaPreservada(produto) {
  const im = produto?.midia?.imagens || {};
  const link = (x) => (typeof x === 'string' ? x : x?.link) || '';
  const externas = (im.externas || []).map(link).filter(Boolean).map((l) => ({ link: l }));
  const reenvio = [...(im.internas || []), ...(im.imagensURL || [])].map(link).filter((l) => /^https:\/\//i.test(l)).map((l) => ({ link: l }));
  const imagens = {};
  if (externas.length) imagens.externas = externas;
  if (reenvio.length) imagens.imagensURL = reenvio;
  const midia = { imagens };
  if (produto?.midia?.video) midia.video = produto.midia.video;
  return midia;
}
/** Payload do PUT com a mídia preservada no produto e em cada variação; tira o estoque (o PUT não mexe em saldo). Puro. */
function paraPut(produto, extra = {}) {
  const p = { ...produto, ...extra };
  delete p.estoque;
  if (!('midia' in extra)) p.midia = midiaPreservada(produto);
  if (Array.isArray(produto?.variacoes)) {
    p.variacoes = produto.variacoes.map((v) => { const c = { ...v, midia: midiaPreservada(v) }; delete c.estoque; return c; });
  }
  return p;
}
const temFoto = (produto) => { const im = produto?.midia?.imagens || {}; return [...(im.internas || []), ...(im.externas || []), ...(im.imagensURL || [])].length > 0; };
module.exports = { midiaPreservada, paraPut, temFoto };
