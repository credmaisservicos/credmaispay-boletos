import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("customer cannot keep paying by app while a receipt is under review", () => {
  const source = read("src/app/cliente/(app)/pay-card.tsx");
  assert.match(source, /const paymentsPaused = Boolean\(proofPending \|\| paymentUpdatePending\)/);
  assert.match(source, /const canPay = payable && !paymentsPaused/);
  assert.match(source, /Estamos atualizando (?:a cobran|suas cobran)/);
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
  assert.match(payoff, /attach_customer_app_sale_payoff_charge/);
  const payoffAttachment = read("supabase/migrations/202611270465_customer_payoff_product_events.sql");
  assert.match(payoffAttachment, /perform public\.attach_reserved_sale_payoff_charge\(p_sale_id,p_reservation_id/);
  assert.ok(boleto.indexOf('"reserve_installment_boleto"') < boleto.indexOf("await createBoletoCharge"));
  assert.match(boleto, /attach_reserved_asaas_boleto/);
});

test("individual Pix checks for an active payoff before reusing or creating a provider charge", () => {
  const migration = read("supabase/migrations/202611230260_installment_pix_manual_boleto_guard.sql");
  const reserve = migration.match(/create or replace function public\.reserve_installment_pix\(p_installment_id uuid\)[\s\S]*?\$\$;/i)?.[0];
  assert.ok(reserve, "the latest installment reservation function must be present");
  const guard = reserve.search(/if exists\s*\(\s*select 1 from public\.sale_payoffs/i);
  const reuse = reserve.indexOf("public.complete_installment_pix");
  assert.ok(guard >= 0 && guard < reuse, "reject an active payoff before returning an existing Pix or reserving a new one");
});

test("bundle Pix reserves the sale before charging the provider", () => {
  const bundle = read("src/lib/bank/bundle-charge.ts");
  assert.ok(bundle.indexOf('"reserve_installment_bundle"') < bundle.indexOf("await createPixCharge"));
  assert.match(bundle, /attach_reserved_installment_bundle_charge/);
});

test("bundle Pix is hidden while the customer's receipt or payment codes are being reconciled", () => {
  const purchase = read("src/app/cliente/(app)/compras/[saleId]/page.tsx");
  assert.match(purchase, /overdue\.length >= 2 && !paymentsPaused/);
});

test("the payment-method fixture computes payoff before switching to service_role", () => {
  const fixture = read("tests/db/payment-method-exclusivity.sql");
  const serviceRole = fixture.indexOf("set local role service_role;");
  const payoffCalculation = fixture.indexOf("select set_config('qa.payments.payoff_amount'");
  assert.ok(serviceRole > 0 && payoffCalculation >= 0 && payoffCalculation < serviceRole, "the payoff must be calculated before the fixture switches to service_role");
  assert.match(fixture, /sum\(amount_cents \+ late_charges_cents - discount_cents\)[\s\S]*from private\.sale_payoff_items/);
  assert.match(fixture, /current_setting\('qa\.payments\.payoff_amount'\)::bigint/);
});
