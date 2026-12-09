// shopee-fee-2026-10-v1 (08/12/2026, pedido do dono): "Taxas por canal" da Shopee pela regra em vigor desde 01/10/2026,
// conferida com os repasses reais (get_escrow_detail) da Shopee M.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateChannelProfit, defaultChannelFee, normalizeChannelFee } from '../utils/channelProfit.js';

const taxa = (canal, priceCents, fee = defaultChannelFee(canal)) => {
  const r = calculateChannelProfit({ priceCents, costCents: 0, fee });
  return r.commissionCents + r.fixedCents + r.otherCents;
};

test('Shopee G (CPF): tabela oficial pura — 20% + R$ 4,50 até R$ 79,99; 14% + 16/20/26 acima', () => {
  assert.equal(taxa('shopee_g', 2900), 580 + 450);
  assert.equal(taxa('shopee_g', 7999), 1600 + 450);
  assert.equal(taxa('shopee_g', 8000), 1120 + 1600);
  assert.equal(taxa('shopee_g', 15000), 2100 + 2000);
  assert.equal(taxa('shopee_g', 25000), 3500 + 2600);
});

test('Shopee M (CNPJ): +5% em Outras taxas = repasse real (79,00 → 24,25; 150 → 48,50; 199 → 57,81; 10,99 → 7,24)', () => {
  assert.equal(taxa('shopee_m', 7900), 2425);
  assert.equal(taxa('shopee_m', 15000), 4850);
  assert.equal(taxa('shopee_m', 19900), 5781);
  assert.ok(Math.abs(taxa('shopee_m', 1099) - 724) <= 1);
});

test('abaixo de R$ 9 a taxa fixa é metade do preço (pedido 261209DF706XPD: 5 × R$ 5,99 → R$ 22,47)', () => {
  assert.ok(Math.abs(taxa('shopee_m', 599) * 5 - 2247) <= 5);
  assert.equal(calculateChannelProfit({ priceCents: 899, costCents: 0, fee: defaultChannelFee('shopee_g') }).fixedCents, 450);
  assert.equal(calculateChannelProfit({ priceCents: 900, costCents: 0, fee: defaultChannelFee('shopee_g') }).fixedCents, 450);
  assert.equal(calculateChannelProfit({ priceCents: 600, costCents: 0, fee: defaultChannelFee('shopee_g') }).fixedCents, 300);
});

test('normalize guarda "metade abaixo de" (salvo antigo sem o campo herda R$ 9 na Shopee; vazio desliga; outros canais não têm)', () => {
  assert.equal(normalizeChannelFee('shopee_g', { commissionPct: 20, tiers: [] }).fixedHalfBelowCents, 900);
  assert.equal(normalizeChannelFee('shopee_g', { fixedHalfBelowCents: null }).fixedHalfBelowCents, null);
  assert.equal(normalizeChannelFee('tiktok', {}).fixedHalfBelowCents, null);
  assert.equal(normalizeChannelFee('shopee_m', { fixedHalfBelowCents: 1000 }).fixedHalfBelowCents, 1000);
});

test('tela de Taxas por canal: campo "Abaixo de (taxa fixa = metade do preço)" e o aviso com a regra nova', () => {
  const src = readFileSync(new URL('../components/products/ChannelPricingPanel.tsx', import.meta.url), 'utf8');
  assert.match(src, /fixedHalfBelowCents/);
  assert.match(src, /20% \+ R\$ 4,50 por item/);
});
