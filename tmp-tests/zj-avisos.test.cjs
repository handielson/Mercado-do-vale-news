// zj-avisos-v1 (20/12/2026): cancelamento e intervenção saem na ZJ mesmo com a via de marketplace desligada.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
const zj = require('../scripts/zj-comprovantes.cjs');
const cfgMod = require('../scripts/impressao-config.cjs');

const pastas = [];
test.after(() => { for (const d of pastas) fs.rmSync(d, { recursive: true, force: true }); });
const quieto = { log() {}, warn() {} };
function ambiente(rotas) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zj-avisos-'));
  pastas.push(dir);
  const cfgFile = path.join(dir, 'config.json');
  fs.writeFileSync(cfgFile, JSON.stringify({ impressoras: { 'ZJ-9200': { fila: 'ZJ9200', driver: 'tspl', papelAtivo: 'bobina-58' } }, rotas }));
  const env = { MDV_IMPRESSORAS_CONFIG: cfgFile, MDV_ZJ_AVISOS_DIR: path.join(dir, 'avisos') };
  const estadoArq = path.join(dir, 'estado.json');
  zj.gravarEstado(estadoArq, { cursor: new Date().toISOString(), inicio: new Date().toISOString(), impressos: {} }, Date.now());
  return { dir, env, estadoArq, avisos: env.MDV_ZJ_AVISOS_DIR, config: () => cfgMod.carregar(env), copiasLigadas: cfgMod.copiasLigadas };
}

test('via de marketplace desligada: avisos continuam ligados e fora do feed de vendas', () => {
  const a = ambiente({ 'venda-marketplace': { ligado: false } });
  const feeds = a.copiasLigadas(a.config()).map((c) => c.feed);
  assert.ok(!feeds.includes('marketplace'));
  assert.ok(feeds.includes('cancelamento') && feeds.includes('intervencao'));
  assert.deepEqual(zj.FEEDS_VENDA, cfgMod.FEEDS_VENDA);
});

test('cancelamento sai na ZJ com a via de marketplace desligada', async () => {
  const a = ambiente({ 'venda-marketplace': { ligado: false } });
  const impressos = [];
  const r = await zj.rodadaCancelamentos({ estadoArq: a.estadoArq, buscarCancelamentos: async () => ({ avisos: [{ ref: 'ml:1' }] }),
    imprimir: async (av, copia) => impressos.push([av.ref, copia.impressora]), config: a.config, copiasLigadas: a.copiasLigadas, log: quieto });
  assert.equal(r.impressos, 1);
  assert.deepEqual(impressos, [['ml:1', 'ZJ-9200']]);
});

test('linhas do aviso de intervenção trazem o erro e o que fazer', () => {
  const L = zj.linhasIntervencao({ canal: 'shopee', conexao: 'primary', pedido: '2612ABC', etapa: 'NF-e / Bling', codigoErro: 'bling_nfe_rejeitada',
    mensagem: 'Rejeição 778: NCM inexistente', instrucoes: 'Abra a NF-e no Bling, corrija NCM', detectadoEm: '2026-12-20T15:00:00Z',
    itens: [{ qtd: 2, nome: 'Capa', sku: 'CP1', local: 'A1' }] });
  const t = L.map((l) => [l.esq, l.dir].filter(Boolean).join(' | ')).join('\n');
  assert.match(t, /INTERVENÇÃO NECESSÁRIA/); assert.match(t, /Pedido: 2612ABC/); assert.match(t, /Etapa: NF-e \/ Bling/);
  assert.match(t, /ERRO: bling_nfe_rejeitada \| Rejeição 778: NCM inexistente/); assert.match(t, /O QUE FAZER\nAbra a NF-e no Bling/);
  assert.match(t, /2x Capa\n  SKU CP1 · Local: A1/); assert.match(t, /NÃO DESPACHAR ATÉ CORRIGIR/);
  assert.equal(L[L.length - 1].tipo, 'divisor');
});

test('rodada de intervenções: imprime uma vez, apaga o arquivo; falha mantém para tentar de novo; desligado descarta', async () => {
  const a = ambiente({ 'venda-marketplace': { ligado: false } });
  fs.mkdirSync(a.avisos, { recursive: true });
  const grava = (ref) => fs.writeFileSync(path.join(a.avisos, `${ref}.json`), JSON.stringify({ ref, pedido: ref }));
  grava('p1.intervention-aaa');
  let quebrada = true; const impressos = [];
  const base = { dir: a.avisos, estadoArq: a.estadoArq, imprimir: async (av) => { if (quebrada) throw new Error('sem papel'); impressos.push(av.ref); },
    config: a.config, copiasLigadas: a.copiasLigadas, log: quieto };
  assert.equal((await zj.rodadaIntervencoes(base)).impressos, 0);
  assert.ok(fs.existsSync(path.join(a.avisos, 'p1.intervention-aaa.json')), 'falhou: arquivo fica');
  quebrada = false;
  assert.equal((await zj.rodadaIntervencoes(base)).impressos, 1);
  assert.equal(fs.readdirSync(a.avisos).length, 0);
  grava('p1.intervention-aaa'); // o mesmo aviso de novo (Comprovante falhou e o agente regravou)
  assert.equal((await zj.rodadaIntervencoes(base)).impressos, 0);
  assert.deepEqual(impressos, ['p1.intervention-aaa']);
  const off = ambiente({ 'aviso-intervencao': { ligado: false } });
  fs.mkdirSync(off.avisos, { recursive: true });
  fs.writeFileSync(path.join(off.avisos, 'x.json'), JSON.stringify({ ref: 'x' }));
  assert.equal((await zj.rodadaIntervencoes({ ...base, dir: off.avisos, estadoArq: off.estadoArq, config: off.config })).impressos, 0);
  assert.equal(fs.readdirSync(off.avisos).length, 0, 'desligado: não acumula');
});

test('desenha o PDF do aviso de intervenção na largura da bobina', { skip: !(() => { try { require.resolve('pdfkit'); return true; } catch { return false; } })() }, async () => {
  const a = ambiente({});
  const arq = path.join(a.dir, 'av.pdf');
  await zj.desenharPdf(zj.linhasIntervencao({ pedido: 'X', codigoErro: 'e', mensagem: 'm' }), 48, arq);
  assert.ok(fs.statSync(arq).size > 500);
});

test('shopee-auto-print grava o aviso para a ZJ só com o item ligado', { skip: !(() => { try { require.resolve('pdf-lib'); require.resolve('dotenv'); require.resolve('bwip-js'); return true; } catch { return false; } })() }, () => {
  const { gravarAvisoZj } = require('../scripts/shopee-auto-print.cjs');
  const on = ambiente({});
  const dados = { ref: 'G.2612X.intervention-abc', connection: { id: 'g1' }, orderSn: '2612X', stage: 'invoice',
    issue: { errorCode: 'nfe_rejeitada', message: 'NCM inválido' }, orderData: { buyerName: 'Ana', items: [{ quantity: 1, name: 'Fone', sku: 'F1', stockLocation: 'B2' }] } };
  assert.equal(gravarAvisoZj({ ...dados, env: on.env }), true);
  const av = JSON.parse(fs.readFileSync(path.join(on.avisos, 'G.2612X.intervention-abc.json'), 'utf8'));
  assert.equal(av.codigoErro, 'nfe_rejeitada'); assert.equal(av.mensagem, 'NCM inválido'); assert.match(av.instrucoes, /Bling/);
  assert.deepEqual(av.itens, [{ qtd: 1, nome: 'Fone', sku: 'F1', local: 'B2' }]);
  const off = ambiente({ 'aviso-intervencao': { ligado: false } });
  assert.equal(gravarAvisoZj({ ...dados, env: off.env }), false);
  assert.ok(!fs.existsSync(off.avisos));
});
