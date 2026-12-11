'use strict';

// email-gcode-previa-v1 (11/12/2026). Pedido do dono (00:20/00:21): "como podemos melhorar para blindar contra erros o envio dos
// e-mails ... algo como enumerado ... podemos pular uma linha e sair trocado assunto com texto ... e enviar foto no corpo do e-mail"
// → "Além das 3 colocar a opção de editar".
// No grupo 📧 Email GCode nada sai direto: todo pedido vira um RASCUNHO com PRÉVIA ("📝 Prévia R<n>"). Citando a prévia:
//   enviar → manda (o painel envia pelo iCloud) · cancelar → descarta · "2 Assunto: novo" (ou "editar assunto: novo") → edita
//   · foto citando → anexa · "remover fotos" → tira as fotos.
// Campos: 1 Para · 2 Assunto · 3 Texto (número, nome ou os dois; linha em branco não atrapalha; o Texto é sempre o último).
// Pedidos: e-mail novo ("Enviar e-mail" / "Enviar para x@y" / "1 Para: x@y" na 1ª linha) e resposta (citando "✉️ E-mail <n>").
// Foto com legenda nesse formato, ou citando o e-mail, entra no rascunho. As fotos ficam em disco até enviar/cancelar (7 dias).
const fs = require('node:fs');
const path = require('node:path');

const MAX_TEXTO = 3500;
const MAX_FOTOS = 5;
const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const ASSUNTO_PADRAO = 'G-Code 3D';
const RE_EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i;
const RE_REF_EMAIL = /✉️ E-mail (\d{1,10})\b/u;
const RE_REF_PREVIA = /📝 Prévia R(\d{1,9})\b/u;
const CAMPOS = { 1: 'para', 2: 'assunto', 3: 'texto' };
const NOMES = { para: 'para', 'e-mail': 'para', email: 'para', destinatario: 'para', 'destinatário': 'para', assunto: 'assunto', texto: 'texto', mensagem: 'texto' };
const norm = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const clean = (v, n = 500) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** Uma linha com rótulo ("1 Para: x", "Para: x", "1 x", "2) Assunto - y") → { campo, resto } ou null. */
function rotulo(linha) {
  const l = String(linha);
  let m = /^\s*([123])\s*[-.):]?\s*(?:(para|e-?mail|destinat[aá]rio|assunto|texto|mensagem)\b\s*[:\-]?)?\s*(.*)$/i.exec(l);
  if (m) return { campo: m[2] ? NOMES[norm(m[2]).replace('e mail', 'e-mail')] || NOMES[norm(m[2])] : CAMPOS[m[1]], resto: m[3] };
  m = /^\s*(para|e-?mail|destinat[aá]rio|assunto|texto|mensagem)\s*:\s*(.*)$/i.exec(l);
  if (m) return { campo: NOMES[norm(m[1])] || 'para', resto: m[2] };
  return null;
}

/** Lê os campos. soltas: linhas sem rótulo (antes do Texto) viram o texto. */
function lerCampos(texto, { soltas = true } = {}) {
  const out = {};
  const corpo = [];
  let noTexto = false, pendente = null, ignoradas = 0;
  for (const linha of String(texto || '').replace(/\r/g, '').split('\n')) {
    if (noTexto) { corpo.push(linha); continue; }
    if (!linha.trim()) continue;
    const r = rotulo(linha);
    if (r && r.campo) {
      if (r.campo === 'texto') { noTexto = true; if (r.resto.trim()) corpo.push(r.resto); continue; }
      if (r.resto.trim()) { out[r.campo] = r.resto.trim(); pendente = null; } else pendente = r.campo;
      continue;
    }
    if (pendente) { out[pendente] = linha.trim(); pendente = null; continue; }
    if (soltas) { noTexto = true; corpo.push(linha); continue; }
    ignoradas += 1;
  }
  if (noTexto) out.texto = corpo.join('\n').trim();
  if (out.para) out.para = out.para.replace(/^<|>$/g, '').replace(/^mailto:/i, '').toLowerCase();
  if (ignoradas) out.ignoradas = ignoradas;
  return out;
}

/** Pedido de e-mail novo? → { para, assunto, texto } (campos podem faltar) ou null. */
function pedidoNovo(texto) {
  const linhas = String(texto || '').replace(/\r/g, '').split('\n');
  const i = linhas.findIndex((l) => l.trim());
  if (i < 0) return null;
  const primeira = linhas[i];
  const resto = linhas.slice(i + 1).join('\n');
  if (/^\s*enviar\s+(?:um\s+)?(?:novo\s+)?e-?mail\s*:?\s*$/i.test(primeira)) return lerCampos(resto);
  const m = /^\s*enviar\s+(?:(?:um\s+)?e-?mail\s+)?para\s*:?\s*(\S+)\s*$/i.exec(primeira);
  if (m) return { ...lerCampos(resto), para: m[1].replace(/^<|>$/g, '').replace(/^mailto:/i, '').toLowerCase() };
  // sem "Enviar e-mail": vale se a 1ª linha já é um campo (1, 2, 3, Para:, Assunto:...) e algum Para tem @
  if (rotulo(primeira)?.campo) { const c = lerCampos(String(texto)); if (/@/.test(c.para || '')) { delete c.ignoradas; return c; } }
  return null;
}

/** Pedido de edição citando a prévia → campos (sem texto solto) | { removerFotos } | null. */
function pedidoEdicao(texto) {
  const t = String(texto || '').trim();
  if (/^(remover|tirar|apagar)\s+(as\s+)?fotos?$/i.test(norm(t))) return { removerFotos: true };
  const sem = t.replace(/^\s*(editar|edita|edite|corrigir|corrige|trocar|troca|mudar|muda)\b\s*/i, '');
  const c = lerCampos(sem, { soltas: false });
  delete c.ignoradas;
  return Object.keys(c).length ? c : null;
}

const RE_ENVIAR = /^(enviar|envia|envie|pode enviar|sim,? enviar|manda|mandar|pode mandar)[\s!.]*$/;
const RE_CANCELAR = /^(cancelar|cancela|cancele|descartar|descarta|nao enviar|nao envia)[\s!.]*$/;

function faltas(r) {
  const f = [];
  if (r.tipo === 'novo' && !RE_EMAIL.test(r.para || '')) f.push(r.para ? `"${r.para}" não parece e-mail (1 Para)` : '1 Para (e-mail de quem recebe)');
  if (!String(r.texto || '').trim() && !(r.fotos || []).length) f.push('3 Texto (ou uma foto)');
  if (String(r.texto || '').length > MAX_TEXTO) f.push(`3 Texto grande demais (${String(r.texto).length} de ${MAX_TEXTO} letras)`);
  return f;
}

function textoPrevia(r, { titulo = '' } = {}) {
  const tipo = r.tipo === 'resp' ? `resposta do E-mail ${r.uid}` : 'e-mail novo';
  const f = faltas(r);
  const fotos = (r.fotos || []).length;
  return [
    `${titulo ? `${titulo}\n` : ''}📝 Prévia R${r.id} · ${tipo}`,
    '',
    `1 Para: ${r.para || '—'}${r.tipo === 'resp' ? ' (quem mandou o e-mail)' : ''}`,
    `2 Assunto: ${r.assunto || ASSUNTO_PADRAO}`,
    ...(fotos ? [`📷 Fotos: ${fotos}`] : []),
    '3 Texto:',
    String(r.texto || '').trim() || '(sem texto)',
    '',
    ...(f.length ? [`⚠️ Falta corrigir: ${f.join('; ')}`, ''] : []),
    'Cite esta prévia e responda:',
    f.length ? '• o campo certo para corrigir (ex.: 1 Para: cliente@exemplo.com)' : '• *enviar* para mandar',
    '• 1, 2 ou 3 com o valor novo para editar (ex.: 2 Assunto: Orçamento)',
    '• uma foto para anexar · *remover fotos*',
    '• *cancelar* para desistir',
  ].join('\n');
}

/** Lê "De: Nome <x@y>" e "Assunto: ..." do aviso do e-mail citado. */
function doAviso(texto) {
  const t = String(texto || '');
  const de = /^De:\s*(?:.*<([^>]+)>|(\S+@\S+))\s*$/m.exec(t);
  const as = /^Assunto:\s*(.+)$/m.exec(t);
  const assunto = as ? as[1].trim() : '';
  return { para: (de?.[1] || de?.[2] || '').toLowerCase(), assunto: /^\s*re:/i.test(assunto) ? assunto : `Re: ${assunto || '(sem assunto)'}` };
}

function createGcodeEmail({ pool, enviarGrupo, apagarMensagem = async () => {}, baixarMidia = async () => null, dirFotos = process.env.MDV_GCODE_FOTOS || '/var/lib/mdv/gcode-fotos', logger = console } = {}) {
  let pronto = null;
  const ensure = () => (pronto ||= pool.query(`CREATE TABLE IF NOT EXISTS gcode_email_rascunhos (
      id INT AUTO_INCREMENT PRIMARY KEY, tipo VARCHAR(6) NOT NULL, uid BIGINT NULL, para VARCHAR(200) NULL, assunto VARCHAR(250) NULL,
      texto MEDIUMTEXT NULL, fotos TEXT NULL, estado VARCHAR(12) NOT NULL DEFAULT 'aberto', grupo VARCHAR(60) NULL, previa_id VARCHAR(160) NULL,
      autor VARCHAR(80) NULL, erro VARCHAR(300) NULL, criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, KEY idx_estado (estado, id)) DEFAULT CHARSET=utf8mb4`)
    .catch((e) => { pronto = null; throw e; }));
  const deLinha = (x) => (x ? { id: Number(x.id), tipo: x.tipo, uid: x.uid == null ? null : Number(x.uid), para: x.para || '', assunto: x.assunto || '', texto: x.texto || '',
    fotos: (() => { try { return JSON.parse(x.fotos || '[]'); } catch { return []; } })(), estado: x.estado, grupo: x.grupo, previaId: x.previa_id || null, autor: x.autor || null, erro: x.erro || null } : null);
  async function pegar(id) { await ensure(); const [r] = await pool.query('SELECT * FROM gcode_email_rascunhos WHERE id = ?', [Number(id)]); return deLinha(r?.[0]); }
  async function salvar(r) {
    await pool.query('UPDATE gcode_email_rascunhos SET para = ?, assunto = ?, texto = ?, fotos = ? WHERE id = ?',
      [clean(r.para, 200) || null, clean(r.assunto, 250) || null, String(r.texto || '').slice(0, 20000), JSON.stringify(r.fotos || []), r.id]);
  }
  async function criar(c) {
    await ensure();
    const [r] = await pool.query('INSERT INTO gcode_email_rascunhos (tipo, uid, para, assunto, texto, fotos, grupo, autor) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [c.tipo, c.uid || null, clean(c.para, 200) || null, clean(c.assunto, 250) || null, String(c.texto || '').slice(0, 20000), '[]', c.grupo, clean(c.autor, 80) || null]);
    return pegar(r.insertId);
  }
  async function anexar(r, ev) {
    if ((r.fotos || []).length >= MAX_FOTOS) return `✋ Máximo de ${MAX_FOTOS} fotos por e-mail.`;
    let m = null;
    try { m = await baixarMidia(ev.raw); } catch (e) { logger.warn?.('[gcode] foto:', e?.message || e); }
    if (!m?.base64) return '❌ Não consegui baixar a foto do WhatsApp. Mande de novo citando a prévia.';
    const buf = Buffer.from(m.base64, 'base64');
    if (buf.length > MAX_FOTO_BYTES) return '✋ Foto grande demais (máximo 8 MB).';
    const ext = /png/.test(m.mimetype || '') ? 'png' : /webp/.test(m.mimetype || '') ? 'webp' : 'jpg';
    fs.mkdirSync(dirFotos, { recursive: true, mode: 0o700 });
    const nome = `R${r.id}-${(r.fotos || []).length + 1}-${Date.now()}.${ext}`;
    fs.writeFileSync(path.join(dirFotos, nome), buf, { mode: 0o600 });
    r.fotos = [...(r.fotos || []), { arquivo: nome, mime: m.mimetype || `image/${ext}`, bytes: buf.length }];
    return null;
  }
  function apagarFotos(r) { for (const f of r.fotos || []) { try { fs.unlinkSync(path.join(dirFotos, path.basename(f.arquivo))); } catch {} } }
  async function mostrar(r, grupo, titulo = '') {
    const antiga = r.previaId;
    const id = await enviarGrupo(grupo, textoPrevia(r, { titulo }));
    await pool.query('UPDATE gcode_email_rascunhos SET previa_id = ? WHERE id = ?', [clean(id, 160) || null, r.id]);
    if (antiga) { try { await apagarMensagem(grupo, antiga); } catch {} } // só a prévia mais nova fica no grupo
  }
  const avisar = async (grupo, texto) => { try { await enviarGrupo(grupo, texto); } catch (e) { logger.warn?.('[gcode] grupo:', e?.message || e); } };

  /** Mensagem do grupo 📧 Email GCode (não é do robô, não é "ok"). → { acao, ... } */
  async function tratar(ev, { enqueue, quem = null } = {}) {
    const g = ev.grupo;
    const refPrevia = ev.citado ? RE_REF_PREVIA.exec(String(ev.citado.texto || '')) : null;
    if (refPrevia) {
      const r = await pegar(refPrevia[1]);
      if (!r || r.grupo !== g) { await avisar(g, '❓ Não achei essa prévia.'); return { acao: 'previa-sumiu' }; }
      if (['enviado', 'cancelado'].includes(r.estado)) { await avisar(g, `A prévia R${r.id} já foi ${r.estado === 'enviado' ? 'enviada' : 'cancelada'}.`); return { acao: 'previa-fechada' }; }
      if (r.estado === 'enviando') { await avisar(g, `⏳ A prévia R${r.id} já está sendo enviada.`); return { acao: 'previa-enviando' }; }
      if (ev.imagem) {
        const erro = await anexar(r, ev);
        if (erro) { await avisar(g, erro); return { acao: 'foto-erro' }; }
        if (ev.texto) Object.assign(r, (({ para, assunto, texto }) => ({ ...(para && r.tipo === 'novo' ? { para } : {}), ...(assunto ? { assunto } : {}), ...(texto != null ? { texto } : {}) }))(pedidoEdicao(ev.texto) || {}));
        await salvar(r); await mostrar(r, g, '📷 Foto anexada.');
        return { acao: 'foto', rascunho: r.id };
      }
      const t = norm(ev.texto);
      if (RE_ENVIAR.test(t)) {
        const f = faltas(r);
        if (f.length) { await avisar(g, `✋ Ainda não dá para enviar a R${r.id}.\nFalta corrigir: ${f.join('; ')}`); return { acao: 'enviar-bloqueado' }; }
        const [u] = await pool.query("UPDATE gcode_email_rascunhos SET estado = 'enviando', erro = NULL WHERE id = ? AND estado IN ('aberto', 'erro')", [r.id]);
        if (!Number(u?.affectedRows)) { await avisar(g, `⏳ A prévia R${r.id} já está sendo enviada.`); return { acao: 'previa-enviando' }; }
        await enqueue({ action: 'email-envia', target: JSON.stringify({ rascunho: r.id, quem: ev.pushName || null }) }, { phone: quem });
        await avisar(g, `📤 Enviando a R${r.id} para ${r.para}…\nO servidor envia em até 1 minuto e confirma aqui.`);
        return { acao: 'email-envia', rascunho: r.id };
      }
      if (RE_CANCELAR.test(t)) {
        await pool.query("UPDATE gcode_email_rascunhos SET estado = 'cancelado' WHERE id = ? AND estado IN ('aberto', 'erro')", [r.id]);
        apagarFotos(r);
        if (r.previaId) { try { await apagarMensagem(g, r.previaId); } catch {} }
        await avisar(g, `🗑️ Prévia R${r.id} cancelada.\nNada foi enviado.`);
        return { acao: 'cancelado', rascunho: r.id };
      }
      const ed = pedidoEdicao(ev.texto);
      if (!ed) { await avisar(g, `❓ Não entendi o que fazer com a R${r.id}.\nCitando a prévia, responda: enviar, cancelar, ou o campo com o valor novo (ex.: 2 Assunto: Orçamento).`); return { acao: 'previa-nao-entendi' }; }
      if (ed.removerFotos) { apagarFotos(r); r.fotos = []; }
      if (ed.para && r.tipo === 'resp') { await avisar(g, '✋ Na resposta, o e-mail vai para quem escreveu: o 1 Para não muda.\nPara mandar a outra pessoa, use Enviar e-mail.'); }
      if (ed.para && r.tipo === 'novo') r.para = ed.para;
      if (ed.assunto) r.assunto = ed.assunto;
      if (ed.texto != null) r.texto = ed.texto;
      await salvar(r); await mostrar(r, g, '✏️ Editado.');
      return { acao: 'editado', rascunho: r.id };
    }
    const refEmail = ev.citado ? RE_REF_EMAIL.exec(String(ev.citado.texto || '')) : null;
    if (refEmail) {
      if (!ev.texto && !ev.imagem) return { ignorado: 'sem_texto' };
      const av = doAviso(ev.citado.texto);
      const r = await criar({ tipo: 'resp', uid: Number(refEmail[1]), para: av.para, assunto: av.assunto, texto: ev.texto || '', grupo: g, autor: ev.pushName });
      if (ev.imagem) { const erro = await anexar(r, ev); if (erro) await avisar(g, erro); else await salvar(r); }
      await mostrar(r, g);
      return { acao: 'previa', rascunho: r.id };
    }
    const novo = pedidoNovo(ev.texto);
    if (novo) {
      const r = await criar({ tipo: 'novo', para: novo.para || '', assunto: novo.assunto || ASSUNTO_PADRAO, texto: novo.texto || '', grupo: g, autor: ev.pushName });
      if (ev.imagem) { const erro = await anexar(r, ev); if (erro) await avisar(g, erro); else await salvar(r); }
      await mostrar(r, g);
      return { acao: 'previa', rascunho: r.id };
    }
    return { ignorado: 'conversa_gcode' };
  }

  /** Painel: rascunho a enviar (com as fotos em base64). */
  async function paraEnvio(id) {
    const r = await pegar(id);
    if (!r) throw Object.assign(new Error('Rascunho não encontrado.'), { statusCode: 404 });
    const fotos = (r.fotos || []).map((f, i) => {
      try { return { nome: `foto-${i + 1}.${String(f.arquivo).split('.').pop()}`, mime: f.mime, base64: fs.readFileSync(path.join(dirFotos, path.basename(f.arquivo))).toString('base64') }; }
      catch { return null; }
    }).filter(Boolean);
    return { id: r.id, tipo: r.tipo, uid: r.uid, para: r.para, assunto: r.assunto || ASSUNTO_PADRAO, texto: r.texto, estado: r.estado, fotos };
  }
  /** Painel: resultado do envio. enviado = apaga a prévia e as fotos; erro = volta a poder enviar. */
  async function marcar(id, b = {}) {
    const r = await pegar(id);
    if (!r) throw Object.assign(new Error('Rascunho não encontrado.'), { statusCode: 404 });
    if (b.estado === 'enviado') {
      await pool.query("UPDATE gcode_email_rascunhos SET estado = 'enviado', erro = NULL WHERE id = ?", [r.id]);
      apagarFotos(r);
      if (r.previaId && r.grupo) { try { await apagarMensagem(r.grupo, r.previaId); } catch {} }
    } else if (b.estado === 'erro') {
      await pool.query("UPDATE gcode_email_rascunhos SET estado = 'erro', erro = ? WHERE id = ?", [clean(b.erro, 300) || null, r.id]);
    } else throw Object.assign(new Error('estado: enviado ou erro'), { statusCode: 400 });
    return { ok: true, id: r.id };
  }
  /** Fotos de rascunhos com mais de 7 dias saem do disco. */
  async function limparVelhos() {
    await ensure();
    const [rows] = await pool.query("SELECT * FROM gcode_email_rascunhos WHERE fotos IS NOT NULL AND fotos <> '[]' AND criado_em < NOW() - INTERVAL 7 DAY");
    for (const x of rows || []) { const r = deLinha(x); apagarFotos(r); await pool.query("UPDATE gcode_email_rascunhos SET fotos = '[]' WHERE id = ?", [r.id]); }
  }
  return { tratar, paraEnvio, marcar, limparVelhos, pegar, ensure };
}

module.exports = { createGcodeEmail, lerCampos, pedidoNovo, pedidoEdicao, textoPrevia, doAviso, faltas, rotulo, RE_REF_PREVIA, RE_REF_EMAIL, MAX_TEXTO, ASSUNTO_PADRAO };
