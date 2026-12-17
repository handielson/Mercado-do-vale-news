'use strict';
// paridade-canais-v1 (17/12/2026): regra do dono — "quando alterar um fluxo, que seja alterado nas 2".
// O robô do WhatsApp e o do Facebook/Instagram (Meta) são o MESMO fluxo do n8n. Só podem ser diferentes:
//  1. a entrada/saída de cada canal (transporte), listada em TRANSPORTE com o motivo;
//  2. os desvios de canal (nós "Meta - ...?" que testam metaAttendance), listados em DESVIOS com o motivo;
//  3. o nome da plataforma no texto (use o nome do canal da conversa, nunca "pelo WhatsApp" fixo).
// Qualquer regra nova de atendimento entra num nó compartilhado. Todo deploy do bot chama assertParidadeCanais.
const assert = require('node:assert/strict');

const ENTRADA = { whatsapp: 'Webhook', meta: 'Meta - Webhook Atendimento' };

// Nós que só um canal usa, com o motivo. Regra de atendimento NÃO entra aqui.
const TRANSPORTE = Object.freeze({
  whatsapp: {
    'Webhook': 'entrada da Evolution',
    'WhatsApp - Confirmar recebimento webhook': 'resposta imediata para a Evolution',
    'Entrada - Mensagem ou edicao': 'evento de edição só existe na Evolution',
    'Dados': 'traduz o formato da Evolution (no Meta: "Meta - Normalizar entrada")',
    'Audio - Sem transcricao?': 'áudio da Evolution sem arquivo; no Meta a API responde o mesmo texto',
    'Controle Bot - Buscar Admin Global': 'comandos "agentes ..." do dono, só pelo WhatsApp',
    'Controle Bot - Comando Admin': 'comandos do dono, só pelo WhatsApp',
    'Controle Bot - E comando admin?': 'comandos do dono, só pelo WhatsApp',
    'Controle Bot - Executar Comando Admin': 'comandos do dono, só pelo WhatsApp',
    'Controle Bot - Preparar Resposta Admin': 'comandos do dono, só pelo WhatsApp',
    'Controle Bot - Responder Admin': 'comandos do dono, só pelo WhatsApp',
    'Controle Bot - Pausa global?': 'pausa geral: no Meta a API confere antes de chamar o n8n (globalPaused)',
    'Rajada - Aguardar 10s': 'rajada: no Meta a API espera os mesmos 10 s (BURST_WAIT_SECONDS)',
    'Rajada - Buscar mensagens': 'rajada pelo histórico da Evolution; no Meta a API usa o histórico dela',
    'Rajada - Juntar mensagens': 'idem',
    'Contato - Preparar': 'Meta não informa o telefone; sem telefone não há busca no Google Contatos',
    'Contato - Buscar Google': 'idem',
    'Contato - Resolver': 'idem',
    'Contato encontrado?': 'idem',
    'Loop - Enviar mensagens em ordem': 'envio pela Evolution, uma a uma (no Meta a API envia em ordem)',
    'Controle Bot - Verificar mensagem atual': 'mensagem nova cancela o envio: no Meta a API confere a cada bloco (canSend)',
    'Controle Bot - Aplicar mensagem atual': 'idem',
    'Controle Bot - Registrar Saida': 'registro da saída na Evolution; no Meta fica na saída da API (outbox)',
    'Controle Bot - Restaurar Saida': 'idem',
    'Enviar WhatsApp - Tipo imagem?': 'envio pela Evolution',
    'Enviar WhatsApp': 'envio pela Evolution',
    'Enviar WhatsApp - Imagem': 'envio pela Evolution',
    'Envio - Resumir resposta mídia': 'envio pela Evolution',
    'Handoff - Registrar bot enviado': 'marca a mensagem do robô para não pausar pelo eco; no Meta a API faz pela outbox',
    'Envio - Restaurar item aceito': 'envio pela Evolution',
    'Follow-up Lista - Ultimo bloco?': 'lembrete de 10 min: no Meta o mesmo lembrete vai em "followups" e a API agenda',
    'Follow-up Lista - Agendar 10 min': 'idem',
    'PayJoy - Agendar retorno?': 'PayJoy fora do ar (payjoy-fora-v1). Ao religar: fazer o lembrete de 30 min também no Meta; o de 15 dias o Meta não permite (janela de 24 h)',
    'PayJoy - Agendar retorno': 'idem',
    'PayJoy - Recuperar midia': 'baixa a mídia de novo pela Evolution; o Meta não deixa baixar de novo (Meta - Print indisponivel?)',
    'PayJoy - Restaurar imagem': 'idem',
  },
  meta: {
    'Meta - Webhook Atendimento': 'entrada vinda da API do MdV',
    'Meta - Normalizar entrada': 'traduz o formato da API Meta (no WhatsApp: "Dados")',
    'Meta - Agregar resposta': 'Meta responde tudo de uma vez para a API enviar',
    'Meta - Responder webhook': 'idem',
    'Meta - Resposta bloqueada': 'resposta vazia para a API',
    'Meta - Contato sem telefone': 'Meta não informa o telefone do cliente',
  },
});

// Desvios de canal permitidos (IF com metaAttendance: saída 0 = Meta, saída 1 = WhatsApp).
const DESVIOS = Object.freeze({
  'Meta - Entrada registrada?': 'a API já gravou a entrada do Meta',
  'Meta - Contato apos imagem?': 'Meta não tem telefone',
  'Meta - Retornar mensagens?': 'saída: Meta devolve para a API, WhatsApp envia pela Evolution',
  'Meta - Bloqueado?': 'saída do bloqueio',
  'Meta - Print indisponivel?': 'Meta não consegue baixar a mídia de novo depois',
});

// Texto fixo citando a plataforma em nó compartilhado (fora de comentário) quebra a regra 3.
// Pedir o "número de WhatsApp" no Meta é permitido (o Meta não informa o telefone).
const CITA_PLATAFORMA = /\b(?:pelo|via|no|mensagens?\s+de|mensagem\s+do)\s+WhatsApp\b/i;

const semComentarios = code => String(code || '')
  .replace(/\/\*[\s\S]*?\*\//g, ' ')
  .split('\n').map(line => line.replace(/(^|[^:'"\\])\/\/.*$/, '$1')).join('\n');

function ehDesvio(node) {
  if (!/\.if$/.test(String(node.type || ''))) return false;
  const conds = node.parameters?.conditions?.conditions || [];
  return conds.some(c => /metaAttendance\)?\s*\)?\s*}}/.test(String(c.leftValue || '')) && /Boolean\(/.test(String(c.leftValue || '')));
}

function alcance(workflow, canal) {
  const byName = new Map(workflow.nodes.map(n => [n.name, n]));
  const saidas = name => {
    const outputs = workflow.connections[name]?.main || [];
    const node = byName.get(name);
    if (node && ehDesvio(node)) return (outputs[canal === 'meta' ? 0 : 1] || []).map(e => e.node);
    return outputs.flat().filter(Boolean).map(e => e.node);
  };
  const vistos = new Set([ENTRADA[canal]]), fila = [ENTRADA[canal]];
  while (fila.length) for (const prox of saidas(fila.shift())) if (!vistos.has(prox)) { vistos.add(prox); fila.push(prox); }
  return vistos;
}

function textosDoNo(node) {
  const p = node.parameters || {};
  return [p.jsCode, p.text, p.options?.systemMessage].filter(v => typeof v === 'string');
}

function analisarParidade(workflow) {
  assert.ok(Array.isArray(workflow?.nodes) && workflow.connections, 'Workflow required');
  const wa = alcance(workflow, 'whatsapp'), me = alcance(workflow, 'meta');
  const so = (a, b) => [...a].filter(n => !b.has(n)).sort();
  const soWhatsapp = so(wa, me), soMeta = so(me, wa);
  const problemas = [];
  for (const n of soWhatsapp) if (!TRANSPORTE.whatsapp[n]) problemas.push(`Só o WhatsApp passa por "${n}". Faça a mesma regra no Meta (nó compartilhado) ou, se for só transporte, registre em TRANSPORTE com o motivo.`);
  for (const n of soMeta) if (!TRANSPORTE.meta[n]) problemas.push(`Só o Meta passa por "${n}". Faça a mesma regra no WhatsApp (nó compartilhado) ou, se for só transporte, registre em TRANSPORTE com o motivo.`);
  for (const node of workflow.nodes) if (ehDesvio(node) && !DESVIOS[node.name]) problemas.push(`Desvio de canal novo "${node.name}". Registre em DESVIOS com o motivo ou use um nó compartilhado.`);
  for (const node of workflow.nodes) {
    if (!(wa.has(node.name) && me.has(node.name))) continue;
    for (const texto of textosDoNo(node)) {
      const m = semComentarios(texto).match(CITA_PLATAFORMA);
      if (m) problemas.push(`"${node.name}" cita a plataforma fixa ("${m[0]}"). Use o nome do canal da conversa.`);
    }
  }
  return { soWhatsapp, soMeta, problemas };
}

function assertParidadeCanais(workflow) {
  const r = analisarParidade(workflow);
  assert.equal(r.problemas.length, 0, 'Paridade WhatsApp x Meta quebrada:\n- ' + r.problemas.join('\n- '));
  return r;
}

// Nome do canal para textos ao cliente (mesmo trecho em todo nó que precisar citar a plataforma).
const CANAL_NOME_CODE = "const canalNomeV1=(()=>{let s={};try{s=$('switc Mensagens').first().json||{};}catch(_){}const m=s.metaAttendance;return m?(String(m.channel||s.channel||'')==='instagram'?'Instagram':'Messenger'):'WhatsApp';})(); // paridade-canais-v1";

module.exports = { ENTRADA, TRANSPORTE, DESVIOS, CITA_PLATAFORMA, CANAL_NOME_CODE, ehDesvio, alcance, analisarParidade, assertParidadeCanais, semComentarios };
