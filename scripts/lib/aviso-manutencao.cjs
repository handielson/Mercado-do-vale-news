'use strict';

// aviso-manutencao-v1 (07/12/2026, pedido do dono): "antes de mexer, avisar ao agente da área que vai mexer,
// assim ele não pensa que o sistema caiu". Caso real: o deploy de um workflow reiniciou o n8n e o Doutor Davi
// (painel do servidor de casa, CCE) mandou "n8n: HTTP 502" no WhatsApp como se tivesse caído.
//
// Avisa o Davi por ssh no CCE (túnel da VPS → porta 22017, usuário cotacao):
//   node ~/painel-servidor/scripts/manutencao.js inicio <sistema> <minutos> "<quem>" "<motivo>"
//   node ~/painel-servidor/scripts/manutencao.js fim <sistema>
// Enquanto durar, falha desse sistema não vira alerta; no fim o Davi confere se voltou.
//
// Regra de ouro: o aviso NUNCA derruba o deploy. CCE fora, chave ausente ou ssh com erro = uma linha no log (stderr).
// Caminho: MDV_CCE_SSH_KEY (chave); senão o atalho "ssh servidor" do Nitro (~/.ssh/config); senão C:\Users\Nitro\mdv-claude-ssh\id_ed25519.
// Desligar: MDV_AVISO_MANUTENCAO=0. Quem: MDV_AGENTE (ex.: "Pedro da Publicação"); senão "deploy <script>".
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const VPS = '76.13.232.162';
const PORTA_CCE = 22017;
const DESTINO_CCE = 'cotacao@127.0.0.1';
const SCRIPT_CCE = '~/painel-servidor/scripts/manutencao.js';
const CHAVE_PADRAO = 'C:\\Users\\Nitro\\mdv-claude-ssh\\id_ed25519';
const PADRAO_MIN = 10;
const MAX_MIN = 60;
const SISTEMAS = new Set(['n8n', 'mdv-api', 'api', 'site', 'evolution', 'cotacao', 'painel', 'impressao', 'cce']);

const limpo = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
// aspas simples para o shell do CCE (bash): ' vira '\''
const aspas = (t) => `'${String(t).replace(/'/g, `'\\''`)}'`;
const scriptAtual = () => path.basename(process.argv[1] || 'script');

function comandoRemoto(acao, sistema, { minutos = PADRAO_MIN, quem, motivo } = {}) {
  if (!SISTEMAS.has(sistema)) throw new Error(`sistema desconhecido: ${sistema}`);
  if (acao === 'fim') return `node ${SCRIPT_CCE} fim ${aspas(sistema)}`;
  if (acao !== 'inicio') throw new Error(`ação inválida: ${acao}`);
  const min = Math.min(MAX_MIN, Math.max(1, Math.round(Number(minutos) || PADRAO_MIN)));
  return `node ${SCRIPT_CCE} inicio ${aspas(sistema)} ${min} ${aspas(limpo(quem, 60) || 'alguém')} ${aspas(limpo(motivo, 120))}`;
}

function temAtalhoServidor(home, existe, ler) {
  const f = path.join(home, '.ssh', 'config');
  try { return existe(f) && /^\s*Host\s+(.+\s)?servidor(\s|$)/mi.test(ler(f)); } catch { return false; }
}

/** { cmd, args } do ssh, ou null quando não tem como chegar no CCE (sem chave e sem atalho). */
function montarComando(acao, sistema, opcoes = {}, { env = process.env, existe = fs.existsSync, ler = (f) => fs.readFileSync(f, 'utf8'), plataforma = process.platform, home = os.homedir() } = {}) {
  const remoto = comandoRemoto(acao, sistema, opcoes);
  const nulo = plataforma === 'win32' ? 'NUL' : '/dev/null';
  const base = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', '-o', 'StrictHostKeyChecking=no', '-o', `UserKnownHostsFile=${nulo}`, '-o', 'LogLevel=ERROR'];
  // ordem: chave pedida (MDV_CCE_SSH_KEY) → atalho "ssh servidor" do Nitro (já testado no Windows) → chave padrão do Claude no Nitro
  if (!env.MDV_CCE_SSH_KEY && temAtalhoServidor(home, existe, ler)) return { cmd: 'ssh', args: ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=8', 'servidor', remoto], remoto, via: 'atalho' };
  const chave = env.MDV_CCE_SSH_KEY || (existe(CHAVE_PADRAO) ? CHAVE_PADRAO : '');
  if (chave) {
    const salto = `ssh -i "${chave}" ${base.filter((x) => x !== '-o').map((x) => `-o ${x}`).join(' ')} -W %h:%p root@${VPS}`;
    return { cmd: 'ssh', args: ['-i', chave, ...base, '-o', `ProxyCommand=${salto}`, '-p', String(PORTA_CCE), DESTINO_CCE, remoto], remoto, via: 'chave' };
  }
  return null;
}

const log = (t) => { try { process.stderr.write(`[aviso-manutencao] ${t}\n`); } catch {} };

/**
 * Manda o aviso. Nunca lança: devolve { ok, motivo? }. Síncrono de propósito (funciona dentro de process.on('exit')).
 * deps.spawn é para teste.
 */
function avisar(acao, sistema, opcoes = {}, deps = {}) {
  const env = deps.env || process.env;
  if (env.MDV_AVISO_MANUTENCAO === '0') return { ok: false, motivo: 'desligado (MDV_AVISO_MANUTENCAO=0)' };
  // dentro do node --test (testes dos scripts de deploy com exec falso) nunca fala com o CCE de verdade
  if (env.NODE_TEST_CONTEXT && !deps.spawn) return { ok: false, motivo: 'teste' };
  let c;
  try { c = montarComando(acao, sistema, opcoes, deps); } catch (e) { log(`não avisei (${e.message}); o deploy segue.`); return { ok: false, motivo: e.message }; }
  if (!c) { log(`sem chave para o CCE (MDV_CCE_SSH_KEY); não avisei o Davi do ${acao} de ${sistema}. O deploy segue.`); return { ok: false, motivo: 'sem chave' }; }
  try {
    const r = (deps.spawn || spawnSync)(c.cmd, c.args, { encoding: 'utf8', timeout: 25000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (r.error || r.status !== 0) {
      log(`CCE não respondeu ao ${acao} de ${sistema} (${r.error ? r.error.code || r.error.message : `saída ${r.status}`}); o deploy segue.`);
      return { ok: false, motivo: r.error ? String(r.error.code || r.error.message) : `saída ${r.status}` };
    }
    log(String(r.stdout || '').trim().split('\n')[0] || `${acao} ${sistema} ok`);
    return { ok: true };
  } catch (e) {
    log(`falhou ao avisar (${e.message}); o deploy segue.`);
    return { ok: false, motivo: e.message };
  }
}

// aviso-manutencao-v2 (07/12/2026): antes do "fim", espera o sistema responder (até 60 s).
// Caso real 07/12 13:40: o deploy da API mandou o fim 6 s depois do pm2 restart, o Davi conferiu na hora, viu "Fora"
// e alertou "continua fora depois da manutenção"; a API voltou 13 s depois. O painel 1.41.1 também dá 90 s de carência.
const SAUDE = {
  n8n: 'https://n8n.mercadodovale.com.br/healthz',
  'mdv-api': 'https://api.xiaomipetrolina.com.br/status',
  api: 'https://api.xiaomipetrolina.com.br/status',
  site: 'https://api.xiaomipetrolina.com.br/status',
};
const ESPERA_MS = 60000;
// síncrono (roda também dentro do process.on('exit')): um node filho tenta a cada 3 s até responder 2xx ou estourar o prazo
const CODIGO_ESPERA = "const [u,t]=process.argv.slice(1);const fim=Date.now()+Number(t);(async()=>{while(Date.now()<fim){try{const r=await fetch(u,{signal:AbortSignal.timeout(5000)});if(r.ok)process.exit(0);}catch{}await new Promise(r=>setTimeout(r,3000));}process.exit(1);})();";
function esperarNoAr(sistema, { timeoutMs = ESPERA_MS, spawn = spawnSync } = {}) {
  const url = SAUDE[sistema];
  if (!url) return { ok: true, motivo: 'sem health check' };
  const t0 = Date.now();
  try {
    const r = spawn(process.execPath, ['-e', CODIGO_ESPERA, url, String(timeoutMs)], { timeout: timeoutMs + 10000, windowsHide: true, stdio: 'ignore' });
    const seg = Math.round((Date.now() - t0) / 1000);
    if (r.status === 0) { log(`${sistema} respondeu (${seg} s); mandando o fim.`); return { ok: true, seg }; }
    log(`${sistema} não respondeu em ${Math.round(timeoutMs / 1000)} s; mando o fim assim mesmo (o Davi confere e alerta se continuar fora).`);
    return { ok: false, seg };
  } catch (e) { log(`não consegui conferir ${sistema} (${e.message}); mando o fim.`); return { ok: false }; }
}

// estado do processo: um aviso por sistema; o "fim" sai no máximo uma vez
const ativos = new Map();
let ganchoSaida = false;
function instalarGancho() {
  if (ganchoSaida) return;
  ganchoSaida = true;
  // finally do processo inteiro: sucesso, erro, process.exitCode = 1 ou exceção não tratada
  process.on('exit', () => { for (const s of [...ativos.keys()]) encerrar(s); });
}

/** Avisa o início (uma vez por processo) e garante o "fim" quando o processo terminar, mesmo com erro. */
function iniciarAteSair(sistema, opcoes = {}, deps = {}) {
  if (ativos.has(sistema)) return ativos.get(sistema);
  const quem = opcoes.quem || (deps.env || process.env).MDV_AGENTE || `deploy ${scriptAtual()}`;
  const motivo = opcoes.motivo || `deploy (${scriptAtual()})`;
  const r = avisar('inicio', sistema, { minutos: opcoes.minutos || PADRAO_MIN, quem, motivo }, deps);
  if (!r.ok) return r; // início não chegou ao CCE (fora, teste, desligado): não há fim para mandar nem por que esperar
  ativos.set(sistema, { deps, r });
  instalarGancho();
  return r;
}

/** Fim antecipado (o Davi confere na hora). Sem início avisado neste processo: não faz nada. */
function encerrar(sistema) {
  const a = ativos.get(sistema);
  if (!a) return { ok: false, motivo: 'sem início neste processo' };
  ativos.delete(sistema);
  (a.deps.esperar || esperarNoAr)(sistema, {});
  return avisar('fim', sistema, {}, a.deps);
}

/** try/finally: avisa, roda fn e manda o fim (também se fn lançar). */
async function comManutencao(sistema, opcoes, fn, deps = {}) {
  iniciarAteSair(sistema, opcoes, deps);
  try { return await fn(); } finally { encerrar(sistema); }
}

module.exports = { comandoRemoto, montarComando, avisar, iniciarAteSair, encerrar, comManutencao, esperarNoAr, SAUDE, CHAVE_PADRAO, PADRAO_MIN, MAX_MIN, _ativos: ativos };
