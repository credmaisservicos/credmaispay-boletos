import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

const { groupPaymentReceipts, paymentReceiptValues } = loadTs("src/lib/messages/payment-receipt.ts");
const row = (overrides) => ({
  receipt_id: "r1", channel: "whatsapp", customer_email: null, customer_phone: "11999990000", customer_name: "Maria Souza",
  amount_cents: 15000, paid_amount_cents: 15000, label: "parcela 2/6", protocol: "CMP-1", sale_id: "s1",
  paid_at: "2026-11-29T15:00:00Z", paid_method: "bank", open_count: 4, open_cents: 60000,
  next_due_on: "2027-01-10", next_amount_cents: 15000, receipt_token: "tok", ...overrides,
});

test("a payoff of several installments becomes one receipt message per channel", () => {
  const groups = groupPaymentReceipts([row({}), row({ receipt_id: "r2", label: "parcela 3/6" }), row({ receipt_id: "r3", channel: "email" }), row({ receipt_id: "r4", sale_id: "s2" })]);
  assert.deepEqual(groups.map((group) => group.map((item) => item.receipt_id)), [["r1", "r2"], ["r3"], ["r4"]]);
});

test("the receipt message carries the total paid, the date, what is left and the receipt link", () => {
  const values = paymentReceiptValues([row({}), row({ receipt_id: "r2", label: "parcela 3/6", open_count: 4 })], "https://loja.exemplo");
  assert.equal(values.nome, "Maria");
  assert.match(values.valor, /^R\$\s300,00$/);
  assert.equal(values.parcela, "2 parcelas (parcela 2/6 e parcela 3/6)");
  assert.equal(values.data_pagamento, "29/11/2026");
  assert.match(values.saldo, /^Ainda em aberto: 4 parcelas, R\$\s600,00\. Próxima: R\$\s150,00 em 10\/01\/2027\.$/);
  assert.equal(values.link_comprovante, "https://loja.exemplo/recibo/tok");
  const paidOff = paymentReceiptValues([row({ open_count: 0, open_cents: 0, next_due_on: null, next_amount_cents: null, paid_method: "manual" })], "");
  assert.equal(paidOff.saldo, "Compra quitada. Não há mais parcelas em aberto.");
  assert.equal(paidOff.forma_pagamento, "registrado pela loja ou pela CredCompras");
  assert.equal(paidOff.link_comprovante, "");
});
