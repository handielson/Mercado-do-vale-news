// preco-monitor-v1 (19/12/2026): página separada /admin/precos no menu, na rota e no nginx.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
assert.ok(readFileSync('routes/index.tsx', 'utf8').includes('path: "/admin/precos"'));
assert.ok(readFileSync('layouts/AdminLayout.tsx', 'utf8').includes("to: '/admin/precos'"));
assert.ok(readFileSync('infra/nginx/mdv-site-production.conf', 'utf8').includes('admin/precos'));
const pg = readFileSync('pages/admin/PrecosPage.tsx', 'utf8');
for (const t of ["'/admin/precos'", 'conferirAgora', 'alvoReais', '/apagar']) assert.ok(pg.includes(t), t);
console.log('página de acompanhamento de preços ligada');
// preco-monitor-v2: foto, frete, impostos e total na página
for (const t of ['foto_url', 'frete_cents', 'impostos_cents', 'Valor final', '+ impostos']) assert.ok(pg.includes(t), t);
console.log('foto, frete e impostos na página');
// preco-monitor-v3: histórico ao clicar
for (const t of ['JanelaHistorico', '/historico`', 'setHistoricoDe(it.id)', 'Menor total']) assert.ok(pg.includes(t), t);
console.log('histórico ao clicar');
// preco-monitor-v4: pesquisa no AliExpress, excluir e link semelhante
for (const t of ['PesquisaAliExpress', "'/admin/precos/buscas'", 'Excluir (não é o mesmo)', '/semelhante`', "acao(r, 'acompanhar')", 'Ver excluídos']) assert.ok(pg.includes(t), t);
console.log('pesquisa no AliExpress na página');
// v1.2.1264: cartões maiores na pesquisa (foto quadrada na largura toda)
assert.ok(pg.includes('aspect-square w-full') && pg.includes('xl:grid-cols-4'), 'cartão grande');
console.log('cartões grandes na pesquisa');
// v1.2.1265: valor final no card (preço + frete + impostos)
for (const t of ['finalDe', 'Valor final', 'calculando frete e impostos', 'det_impostos_cents']) assert.ok(pg.includes(t), t);
console.log('valor final no card');
// v1.2.1267: página dos itens em acompanhamento e uma pesquisa por vez
assert.ok(readFileSync('routes/index.tsx', 'utf8').includes('path: "/admin/precos/acompanhando"'));
assert.ok(readFileSync('layouts/AdminLayout.tsx', 'utf8').includes("to: '/admin/precos/acompanhando'"));
assert.ok(readFileSync('infra/nginx/mdv-site-production.conf', 'utf8').includes('admin/precos/acompanhando'));
for (const t of ["modo = 'pesquisa'", 'Itens em acompanhamento (', 'Pesquisas anteriores', 'Uma pesquisa por vez']) assert.ok(pg.includes(t), t);
console.log('página de itens em acompanhamento');
// v1.2.1268: itens acompanhados no mesmo cartão e "Menor preço" ligado
assert.ok(pg.includes("useState<'menor' | 'maior' | 'recente'>('menor')") && pg.includes('<option value="menor">Menor preço</option>') && pg.includes('const totalItem'), 'ordem menor preço');
console.log('itens acompanhados em cartão, menor preço primeiro');
// v1.2.1269: "Pesquise aqui" em todos os sites cadastrados, separado por site, com cadastro de sites
for (const t of ['Pesquise aqui', 'function SitesCadastrados', "'/admin/precos/sites'", 'gruposPorSite', '{termo}', 'Cadastrar site']) assert.ok(pg.includes(t), t);
console.log('pesquisa em todos os sites, separada por site');
// v1.2.1270: acompanhamento separado por site
assert.ok(pg.includes('const porSite = useMemo') && pg.includes("ORDEM_SITES = ['mercadolivre', 'shopee', 'amazon', 'aliexpress', 'outro']"), 'separado por site');
console.log('acompanhamento separado por site');
