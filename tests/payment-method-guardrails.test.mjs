import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("customer cannot keep paying by app while a receipt is under review", () => {
  const source = read("src/app/cliente/(app)/pay-card.tsx");
  assert.match(source, /const canPay = payable && !proofPending/);
  assert.match(source, /canPay && !isPix && pixFor/);
  assert.match(source, /canPay && \(cardLink/);
  assert.match(source, /canPay && saleId/);
});

test("manual boleto details suppress installment Pix in the customer card", () => {
  const source = read("src/app/cliente/(app)/pay-card.tsx");
  assert.match(source, /pixFor = pixFor && !has_boleto_charge && !boleto && !digitable_line/);
});

test("Pix, payoff and Asaas boleto reserve the sale before charging the provider", () => {
  const installment = read("src/lib/bank/installment-charge.ts");
  const payoff = read("src/lib/bank/payoff-charge.ts");
  const boleto = read("src/lib/bank/boleto-charge.ts");
  assert.ok(installment.indexOf('"reserve_installment_pix"') < installment.indexOf("await createPixCharge"));
  assert.match(installment, /attach_reserved_installment_pix/);
  assert.ok(payoff.indexOf('"reserve_sale_payoff"') < payoff.indexOf("await createPixCharge"));
  assert.match(payoff, /attach_reserved_sale_payoff_charge/);
  assert.ok(boleto.indexOf('"reserve_installment_boleto"') < boleto.indexOf("await createBoletoCharge"));
  assert.match(boleto, /attach_reserved_asaas_boleto/);
});

test("bundle Pix reserves the sale before charging the provider", () => {
  const bundle = read("src/lib/bank/bundle-charge.ts");
  assert.ok(bundle.indexOf('"reserve_installment_bundle"') < bundle.indexOf("await createPixCharge"));
  assert.match(bundle, /attach_reserved_installment_bundle_charge/);
});

test("bundle Pix is hidden while the customer's receipt is under review", () => {
  const purchase = read("src/app/cliente/(app)/compras/[saleId]/page.tsx");
  assert.match(purchase, /overdue\.length >= 2 && !proofPending/);
});
