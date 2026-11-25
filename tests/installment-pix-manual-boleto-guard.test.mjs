import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const migrationPath = "supabase/migrations/202611230260_installment_pix_manual_boleto_guard.sql";
const fixturePath = "tests/db/installment-pix-manual-boleto-guard.sql";

test("manual boleto blocks regular Pix reservation before reuse or claim", () => {
  const migration = read(migrationPath);
  const reserve = migration.match(/create or replace function public\.reserve_installment_pix\(p_installment_id uuid\)[\s\S]*?\$\$;/i)?.[0];
  assert.ok(reserve, "the forward migration must replace the existing reservation function");

  const guard = reserve.search(/if v_item\.boleto_url is not null or v_item\.digitable_line is not null then/i);
  const reuse = reserve.indexOf("public.complete_installment_pix");
  const claim = reserve.indexOf("insert into public.sale_payment_creations");
  assert.ok(guard >= 0 && guard < reuse && guard < claim, "manual boleto must stop reuse and external-charge reservation");
  assert.match(reserve, /for update/);
  assert.match(reserve, /auth\.role\(\).*service_role/s);
  assert.match(reserve, /jsonb_build_object\('unavailable',\s*true\)/i);
  assert.match(migration, /revoke all on function public\.reserve_installment_pix\(uuid\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.reserve_installment_pix\(uuid\) to service_role/i);
});

test("agreement Pix targets omit installments that already have manual boleto data", () => {
  const migration = read(migrationPath);
  const extract = (name, signature) => migration.match(
    new RegExp(`create function public\\.${name}\\(${signature}\\)[\\s\\S]*?\\$\\$;`, "i"),
  )?.[0];

  for (const [name, signature, idColumn] of [
    ["customer_agreement_pix_target", "p_token text, p_sale_id uuid, p_number integer", "agreement_installment_id"],
    ["portal_agreement_pix_target", "p_token text, p_number integer", "agreement_installment_id"],
    ["pay_link_agreement_pix_target", "p_token text, p_number integer", "agreement_installment_id"],
  ]) {
    const wrapper = extract(name, signature);
    assert.ok(wrapper, `${name} must keep its existing public signature`);
    assert.match(wrapper, new RegExp(`ai\\.id\\s*=\\s*resolved\\.${idColumn}`));
    assert.match(wrapper, /ai\.status\s*=\s*'open'/i);
    assert.match(wrapper, /ai\.boleto_url\s+is\s+null/i);
    assert.match(wrapper, /ai\.digitable_line\s+is\s+null/i);
    assert.match(wrapper, /security definer/i);
    assert.match(wrapper, /set search_path\s*=\s*''/i);
  }
});

test("new SQL regression covers regular reservations and renegotiation Pix targets", () => {
  const fixture = read(fixturePath);
  assert.match(fixture, /^-- requires: payment-method-exclusivity\.sql/m);
  assert.match(fixture, /reserve_installment_pix/);
  assert.match(fixture, /complete_installment_pix/);
  assert.match(fixture, /customer_agreement_pix_target/);
  assert.match(fixture, /portal_agreement_pix_target/);
  assert.match(fixture, /pay_link_agreement_pix_target/);
  assert.match(fixture, /boleto_url/);
  assert.match(fixture, /digitable_line/);
  assert.match(fixture, /sale_payment_creations/);
});
