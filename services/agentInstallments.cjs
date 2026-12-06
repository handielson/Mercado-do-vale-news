'use strict';

// agent-monitor-parcelas-v1 (06/12/2026): parcelas no cartão para os agentes do painel do CCE ("quanto fica em 6x?").
// Porta fiel da regra do PDV — utils/paymentFeeCalculations.ts (getCreditInstallmentOptions / getBestCreditFeeByInstallment),
// usada no InstallmentCalculator do PDV. Não mude só aqui: tmp-tests/agent-monitor-parcelas.test.mjs compara com o TS.
// Regra: taxa de crédito (method 'credit', ou sem método no presencial), de 1x a 12x; no desempate vence a taxa com
// applied_fee > 0 e operator_fee > 0 (a presencial) e depois a maior applied_fee;
// taxa = round(preço × applied_fee%), total = preço + taxa, parcela = round(total / n). Tudo em centavos.
// O bot do n8n usa a mesma conta (round(preço × (1 + taxa%)) e round(total / n)) com a taxa presencial: de 2x a 12x dá igual.

// Linha crua de GET /payment-fees (colunas do banco) → formato do frontend (services/payment-fees.ts → normalize).
function normalizarTaxa(raw = {}) {
  return {
    id: raw.id, company_id: '',
    payment_method: raw.payment_method ?? raw.method ?? '',
    channel: raw.channel ?? 'presencial',
    installments: raw.installments,
    operator_fee: raw.operator_fee ?? raw.operator_fee_pct ?? 0,
    applied_fee: raw.applied_fee ?? raw.applied_fee_pct ?? 0,
    created_at: raw.created_at ?? '', updated_at: raw.updated_at ?? '',
  };
}

function pontuacao(fee) {
  const applied = Number(fee.applied_fee || 0);
  const operator = Number(fee.operator_fee || 0);
  return (applied > 0 ? 2 : 0) + (operator > 0 ? 1 : 0);
}

function ehCredito(fee) {
  const method = String(fee.payment_method || '').trim();
  const channel = String(fee.channel || '').trim();
  const installments = Number(fee.installments || 0);
  return method === 'credit' || (!method && channel === 'presencial' && installments >= 1);
}

function melhorTaxa(fees, installments) {
  const alvo = Number(installments || 0);
  if (!Number.isInteger(alvo) || alvo < 1) return null;
  return fees.filter(ehCredito).filter((fee) => Number(fee.installments || 0) === alvo)
    .sort((a, b) => (pontuacao(b) - pontuacao(a)) || (Number(b.applied_fee || 0) - Number(a.applied_fee || 0)))[0] || null;
}

// Mesmo retorno de getCreditInstallmentOptions(remainingBalance, paymentFees).
function opcoesCreditoPdv(remainingBalance, rawFees = []) {
  const fees = (Array.isArray(rawFees) ? rawFees : []).map(normalizarTaxa);
  const parcelas = [...new Set(fees.filter(ehCredito).map((fee) => Number(fee.installments || 0))
    .filter((v) => Number.isInteger(v) && v >= 1 && v <= 12))].sort((a, b) => a - b);
  return parcelas.map((n) => {
    const fee = melhorTaxa(fees, n);
    const feePercentage = Number(fee?.applied_fee || 0);
    const operatorFeePercentage = Number(fee?.operator_fee || 0);
    const feeAmount = Math.round(remainingBalance * (feePercentage / 100));
    const operatorFeeAmount = Math.round(remainingBalance * (operatorFeePercentage / 100));
    const totalWithFee = remainingBalance + feeAmount;
    return { installments: n, feePercentage, feeAmount, operatorFeePercentage, operatorFeeAmount, totalWithFee, monthlyPayment: Math.round(totalWithFee / n) };
  });
}

// [{n, valorParcela, total}] em reais (2 casas) ou null (sem preço ou sem taxa de crédito na tabela: o campo some).
function parcelasDaTabela(precoCentavos, rawFees) {
  const cents = Math.round(Number(precoCentavos));
  if (!Number.isFinite(cents) || cents <= 0) return null;
  const opcoes = opcoesCreditoPdv(cents, rawFees);
  if (!opcoes.length) return null;
  return opcoes.map((o) => ({ n: o.installments, valorParcela: o.monthlyPayment / 100, total: o.totalWithFee / 100 }));
}

module.exports = { MARK: 'agent-monitor-parcelas-v1', normalizarTaxa, opcoesCreditoPdv, parcelasDaTabela };
