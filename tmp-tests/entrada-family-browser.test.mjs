import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { defaultFixtures, photoFixtures, photoServiceStubs, stubPlugin } from './entrada-fixtures.mjs';

// entry-family-picker-v1 (pedido do dono, 07/12/2026): na Entrada com ?variacao=, todas as variações da
// família ficam logo abaixo da escolhida; um toque troca sem sair da Entrada e a lista não se perde.
const root = process.cwd().replaceAll('\\', '/');
const catalogStub = `export const catalogEntries = { preview: async () => ({ ok: true, hash: 'h', plan: [] }), commit: async () => ({}), get: async () => null };`;
const entry = `import React from 'react';import {createRoot} from 'react-dom/client';
import {MemoryRouter, useLocation, useNavigate} from 'react-router-dom';
import {CatalogEntryPage} from '${root}/pages/admin/entrada/CatalogEntryPage.tsx';
import '${root}/index.css';
function Probe() {
  const loc = useLocation(); const navigate = useNavigate();
  window.__search = loc.search; window.__navigate = navigate;
  return null;
}
createRoot(document.getElementById('root')).render(<MemoryRouter initialEntries={[window.__url]}><Probe /><CatalogEntryPage /></MemoryRouter>);`;

let script;
let css = '';
async function setup(t, url, { init, viewport } = {}) {
    if (!script) {
        const bundled = await build({
            configFile: false, logLevel: 'error',
            define: { 'process.env.NODE_ENV': '"production"' },
            plugins: [react(), stubPlugin(photoServiceStubs), {
                name: 'entry', enforce: 'pre',
                resolveId(id) {
                    if (id.endsWith('virtual:entry')) return '\0family-entry.tsx';
                    if (/\/catalogEntries(?:\.ts)?$/.test(id)) return '\0catalog-entries-stub';
                },
                load(id) { if (id === '\0family-entry.tsx') return entry; if (id === '\0catalog-entries-stub') return catalogStub; },
            }],
            build: { write: false, minify: false, lib: { entry: 'virtual:entry', formats: ['iife'], name: 'FamilyTest' } },
        });
        const output = (Array.isArray(bundled) ? bundled[0] : bundled).output;
        script = output.find(i => i.type === 'chunk').code;
        // CSS real do site (Tailwind): o teste de 390 px mede os chips como no celular.
        css = output.filter(i => i.type === 'asset' && i.fileName.endsWith('.css')).map(i => String(i.source)).join('\n');
    }
    const server = createServer((req, res) => {
        if (req.url === '/app.js') { res.setHeader('Content-Type', 'application/javascript'); res.end(script); }
        else if (req.url === '/app.css') { res.setHeader('Content-Type', 'text/css'); res.end(css); }
        else res.end('<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    t.after(() => new Promise(r => server.close(r)));
    const browser = await chromium.launch({ headless: true, ...(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' }) });
    t.after(() => browser.close());
    const page = await browser.newPage(viewport ? { viewport } : {});
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(({ url, fixtures, init }) => {
        window.__url = url;
        window.fixtures = fixtures;
        // Conta quantas vezes "Carregando variação…" apareceu (a troca na família não pode passar por ele).
        window.__loadingSeen = 0;
        new MutationObserver(() => { if (document.body && document.body.innerText.includes('Carregando variação…')) window.__loadingSeen += 1; })
            .observe(document, { subtree: true, childList: true, characterData: true });
        if (init) new Function(init)();
    }, { url, fixtures: { ...defaultFixtures, ...photoFixtures }, init });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    return { page, errors };
}

const picker = page => page.getByRole('group', { name: 'Variações da família' });
const chip = (page, id) => page.locator(`[data-variation-id="${id}"]`);
const draftLines = page => page.evaluate(() => JSON.parse(localStorage.getItem('mdv-entrada-rascunho-v1') || '{"lines":[]}').lines);
const param = async (page, name) => new URLSearchParams(await page.evaluate(() => window.__search)).get(name);
const tab = (page, name) => page.getByRole('tab', { name });

test('seletor lista todas as variações da família, agrupadas por memória, com SKU e estoque; sem o pai e sem combo', { timeout: 120000 }, async t => {
    const { page, errors } = await setup(t, '/admin/entrada?aba=manual&variacao=f1');
    await picker(page).waitFor();
    await chip(page, 'f3').waitFor();
    const ids = await picker(page).locator('[data-variation-id]').evaluateAll(els => els.map(e => e.getAttribute('data-variation-id')));
    assert.deepEqual(ids, ['f2', 'f1', 'f3'], '8GB/256GB (Preto, Verde) antes de 12GB/512GB (Azul)');
    const text = await picker(page).innerText();
    assert.match(text, /8GB \/ 256GB/);
    assert.match(text, /12GB \/ 512GB/);
    assert.match(text, /POCO0002-01 · est\. 1/);
    assert.match(text, /POCO0002-02 · est\. 0/);
    assert.match(text, /POCO0002-03 · est\. 2/);
    assert.doesNotMatch(text, /POCO0002-K/, 'combo da família fica fora');
    assert.equal(await chip(page, 'f0').count(), 0, 'o pai não recebe entrada');
    assert.equal(await chip(page, 'f1').getAttribute('aria-pressed'), 'true', 'a escolhida fica destacada');
    assert.equal(await chip(page, 'f2').getAttribute('aria-pressed'), 'false');
    // Bolinha da cor quando o cadastro tem a cor.
    assert.equal(await chip(page, 'f1').locator('span[style]').count(), 1);
    assert.equal(await chip(page, 'f3').locator('span[style]').count(), 0, 'Azul sem hex no cadastro: sem bolinha');
    assert.deepEqual(errors, []);
});

test('trocar pela família mantém a lista; cada item guarda a própria variação; URL acompanha', { timeout: 120000 }, async t => {
    const { page, errors } = await setup(t, '/admin/entrada?aba=manual&variacao=f1');
    await picker(page).waitFor();
    await page.locator('#manual-imei1').fill('863715061138763');
    await page.getByLabel('Saúde da bateria (%)').fill('100');
    await page.getByRole('button', { name: 'Adicionar à lista' }).click();
    await page.getByText('Lista de entrada (1)').waitFor();

    const before = await page.evaluate(() => window.__loadingSeen);
    await chip(page, 'f2').click();
    await page.getByText('Poco C95 Pro - Preto / 8GB / 256GB - POCO0002-02').waitFor();
    assert.equal(await page.evaluate(() => window.__loadingSeen), before, 'troca na hora, sem "Carregando variação…"');
    assert.equal(await param(page, 'variacao'), 'f2');
    assert.equal(await param(page, 'aba'), 'manual');
    assert.equal(await tab(page, 'Manual').getAttribute('aria-selected'), 'true', 'continua na Entrada, na mesma aba');
    assert.equal(await chip(page, 'f2').getAttribute('aria-pressed'), 'true');
    // Só os campos do próximo item são limpos.
    assert.equal(await page.locator('#manual-imei1').inputValue(), '');
    assert.equal(await page.getByLabel('Saúde da bateria (%)').inputValue(), '');
    // A lista continua lá.
    await page.getByText('Lista de entrada (1)').waitFor();
    assert.equal((await draftLines(page)).length, 1);

    await page.locator('#manual-imei1').fill('863715061138771');
    await page.getByRole('button', { name: 'Adicionar à lista' }).click();
    await page.getByText('Lista de entrada (2)').waitFor();
    await chip(page, 'f3').click();
    await page.getByText('Poco C95 Pro - Azul / 12GB / 512GB - POCO0002-03').waitFor();
    await page.getByLabel('Serial').fill('SN-AZUL-1');
    await page.getByRole('button', { name: 'Adicionar à lista' }).click();
    await page.getByText('Lista de entrada (3)').waitFor();

    const lines = await draftLines(page);
    assert.deepEqual(lines.map(l => l.item.product_id), ['f1', 'f2', 'f3'], 'cada item com a sua variação');
    assert.deepEqual(lines.map(l => l.variation?.color), ['Verde', 'Preto', 'Azul']);
    assert.deepEqual(lines.map(l => l.variation?.sku), ['POCO0002-01', 'POCO0002-02', 'POCO0002-03']);
    assert.equal(lines[0].item.variation, undefined, 'a variação da linha não vai ao servidor');
    const list = await page.getByRole('region', { name: 'Lista de entrada' }).innerText().catch(() => page.locator('section[aria-label="Lista de entrada"]').innerText());
    assert.match(list, /Variação: 8GB\/256GB · Verde · SKU POCO0002-01/);
    assert.match(list, /Variação: 8GB\/256GB · Preto · SKU POCO0002-02/);
    assert.match(list, /Variação: 12GB\/512GB · Azul · SKU POCO0002-03/);
    assert.deepEqual(errors, []);
});

test('trocar na família: custo padrão da variação é sugerido; sem custo padrão fica o digitado; local fica', { timeout: 120000 }, async t => {
    const { page } = await setup(t, '/admin/entrada?aba=manual&variacao=f1');
    await picker(page).waitFor();
    await page.waitForFunction(() => document.querySelector('#manual-location')?.value === 'l2');
    assert.equal(await page.getByLabel('Custo').inputValue(), '900,00', 'custo padrão da f1');
    await page.getByLabel('Local').selectOption('l1');
    await page.getByLabel('Custo').fill('950');
    await page.getByLabel('Custo').blur();
    await chip(page, 'f2').click();
    await page.getByText('Poco C95 Pro - Preto / 8GB / 256GB - POCO0002-02').waitFor();
    assert.equal(await page.getByLabel('Custo').inputValue(), '950,00', 'f2 sem custo padrão: mantém o digitado');
    assert.equal(await page.getByLabel('Local').inputValue(), 'l1');
    await chip(page, 'f3').click();
    await page.getByText('Poco C95 Pro - Azul / 12GB / 512GB - POCO0002-03').waitFor();
    assert.equal(await page.getByLabel('Custo').inputValue(), '1.200,00', 'f3 (outra memória) sugere o custo dela');
    assert.equal(await page.getByLabel('Local').inputValue(), 'l1');
    await page.getByLabel('Serial').fill('SN1');
    await page.getByRole('button', { name: 'Adicionar à lista' }).click();
    const [line] = await draftLines(page);
    assert.equal(line.item.cost_cents, 120000);
    assert.equal(line.item.location_id, 'l1');
});

test('Bipar: trocar pela família mantém os aparelhos lidos e o próximo sai com a variação nova', { timeout: 120000 }, async t => {
    const { page, errors } = await setup(t, '/admin/entrada?variacao=f1');
    await picker(page).waitFor();
    assert.equal(await tab(page, 'Bipar').getAttribute('aria-selected'), 'true');
    await page.getByRole('button', { name: 'Começar a bipar' }).click();
    const focusOn = id => page.waitForFunction(want => document.activeElement?.id === want, id);
    await focusOn('scan-read-serial');
    await page.keyboard.press('Enter');
    await focusOn('scan-read-imei1');
    await page.keyboard.type('863715061138763');
    await page.keyboard.press('Enter');
    await focusOn('scan-read-imei2');
    await page.keyboard.press('Enter');
    await page.getByText('Lista de entrada (1)').waitFor();
    await chip(page, 'f3').click();
    await page.getByText('Poco C95 Pro - Azul / 12GB / 512GB - POCO0002-03').waitFor();
    assert.equal(await param(page, 'aba'), 'bipar');
    await page.getByText('Lista de entrada (1)').waitFor();
    await page.getByRole('button', { name: 'Começar a bipar' }).click();
    await focusOn('scan-read-serial');
    await page.keyboard.press('Enter');
    await focusOn('scan-read-imei1');
    await page.keyboard.type('863715061138771');
    await page.keyboard.press('Enter');
    await focusOn('scan-read-imei2');
    await page.keyboard.press('Enter');
    await page.getByText('Lista de entrada (2)').waitFor();
    const lines = await draftLines(page);
    assert.deepEqual(lines.map(l => l.item.product_id), ['f1', 'f3']);
    assert.deepEqual(lines.map(l => l.item.cost_cents), [90000, 120000]);
    assert.deepEqual(errors, []);
});

test('Trocar com família: mostra a família primeiro e depois a busca geral; ainda dá para soltar a variação', { timeout: 120000 }, async t => {
    const { page } = await setup(t, '/admin/entrada?aba=manual&variacao=f1');
    await picker(page).waitFor();
    assert.equal(await page.getByLabel('Buscar produto por código de barras ou SKU').count(), 0, 'busca fechada até tocar em Trocar');
    await page.getByRole('button', { name: 'Trocar' }).click();
    const search = page.getByRole('region', { name: 'Buscar outro produto' });
    await search.getByLabel('Buscar produto por código de barras ou SKU').waitFor();
    const familyFirst = await page.evaluate(() => {
        const fam = document.querySelector('[aria-label="Variações da família"]');
        const busca = document.querySelector('[aria-label="Buscar outro produto"]');
        return Boolean(fam && busca && (fam.compareDocumentPosition(busca) & Node.DOCUMENT_POSITION_FOLLOWING));
    });
    assert.equal(familyFirst, true);
    assert.equal(await param(page, 'variacao'), 'f1', 'abrir o Trocar não solta a variação');
    // Busca geral: outro produto fora da família.
    await search.getByLabel('Buscar produto por código de barras ou SKU').fill('CAPA-SIL');
    await search.getByLabel('Buscar produto por código de barras ou SKU').press('Enter');
    await page.getByText('Capa Silicone', { exact: false }).first().waitFor();
    await page.waitForFunction(() => new URLSearchParams(window.__search).get('variacao') === 'p4');
    // Voltar para a família e soltar a variação.
    await page.evaluate(() => window.__navigate('/admin/entrada?aba=manual&variacao=f1'));
    await picker(page).waitFor();
    await page.getByRole('button', { name: 'Trocar' }).click();
    await page.getByRole('button', { name: 'Escolher pelo modelo (sem variação fixa)' }).click();
    await page.getByRole('combobox', { name: 'Modelo' }).waitFor();
    assert.equal(await param(page, 'variacao'), null);
});

test('sem família: só o "Trocar" como hoje (sem seletor, sem consulta da família)', { timeout: 120000 }, async t => {
    const { page } = await setup(t, '/admin/entrada?variacao=p1');
    await page.getByRole('button', { name: 'Trocar' }).waitFor();
    await page.waitForTimeout(200);
    assert.equal(await picker(page).count(), 0);
    assert.equal(await page.evaluate(() => (window.familyCalls || []).length), 0);
    await page.getByRole('button', { name: 'Trocar' }).click();
    await page.getByRole('combobox', { name: 'Modelo' }).waitFor();
    assert.equal(await param(page, 'variacao'), null);
});

test('falha ao carregar a família avisa e mantém a variação escolhida', { timeout: 120000 }, async t => {
    const { page } = await setup(t, '/admin/entrada?aba=manual&variacao=f1', { init: 'window.familyFail = true;' });
    await page.getByText('Não foi possível carregar as variações da família.').waitFor();
    await page.getByRole('button', { name: 'Adicionar à lista' }).waitFor();
    assert.equal(await param(page, 'variacao'), 'f1');
});

test('troca na família com rascunho antigo não repete o aviso de entrada anterior', { timeout: 120000 }, async t => {
    const old = { key: 'old1', source: 'manual', label: 'Capa Silicone · 2 un.', item: { source: 'manual', model_id: 'm2', name: 'Capa Silicone', quantity: 2, identity: { imei1: null, imei2: null, serial: null }, cost_cents: 100, location_id: 'l1', prices: null } };
    const init = `if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1');
      localStorage.setItem('mdv-entrada-rascunho-v1', JSON.stringify({ lines: [${JSON.stringify(old)}], clientBatchId: '11111111-2222-4333-8444-555555555555' })); }`;
    const { page } = await setup(t, '/admin/entrada?aba=manual&variacao=f1', { init });
    await page.getByRole('button', { name: 'Manter' }).click();
    await chip(page, 'f2').click();
    await page.getByText('Poco C95 Pro - Preto / 8GB / 256GB - POCO0002-02').waitFor();
    await page.waitForTimeout(200);
    assert.equal(await page.getByText(/de uma entrada anterior na lista/).count(), 0);
    assert.equal((await draftLines(page)).length, 1);
});

test('celular 390 px: chips quebram linha, sem rolagem lateral, toque >= 44 px', { timeout: 120000 }, async t => {
    const { page } = await setup(t, '/admin/entrada?aba=manual&variacao=f1', { viewport: { width: 390, height: 844 } });
    await chip(page, 'f3').waitFor();
    const m = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        width: window.innerWidth,
        chips: [...document.querySelectorAll('[data-variation-id]')].map(b => { const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, right: r.right }; }),
    }));
    assert.ok(await page.evaluate(() => getComputedStyle(document.querySelector('[data-variation-id]')).minHeight === '44px'), 'CSS do site carregado');
    assert.ok(m.scroll <= m.width, `sem rolagem lateral (${m.scroll} > ${m.width})`);
    for (const c of m.chips) {
        assert.ok(c.h >= 44 && c.w >= 44, `toque >= 44 px (${c.w}x${c.h})`);
        assert.ok(c.right <= m.width, 'chip dentro da tela');
    }
});
