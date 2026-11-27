import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const unit = "20000000-0000-4000-9000-000000000001";
const token = "session-token-from-cookie";
const config = () => loadTs("src/lib/customer/repurchase-consent.ts", { zod: { z } });

test("repurchase consent is explicit, versioned and bound to the customer session", async () => {
  const calls = [];
  let cookie = token;
  let result = "granted";
  const { setCustomerRepurchaseConsent } = loadTs("src/app/cliente/(app)/seguranca/repurchase-actions.ts", {
    zod: { z },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "next/cache": { revalidatePath() {} },
    "@/lib/customer/repurchase-consent": config(),
    "@/lib/customer/session": { customerToken: async () => cookie, customerRpc: async (...args) => { calls.push(args); return result; } },
  });
  const form = new FormData();
  for (const [name, value] of Object.entries({ unidade: unit, versao: "1", revisao: "0", decisao: "grant", cpf: "cpf-in-form", token: "token-in-form" })) form.set(name, value);
  await assert.rejects(setCustomerRepurchaseConsent(form), /recompra=invalid/);
  assert.equal(calls.length, 0);
  form.set("aceite", "sim");
  await assert.rejects(setCustomerRepurchaseConsent(form), /recompra=granted/);
  assert.deepEqual(calls, [["customer_set_repurchase_consent", { p_token: token, p_store_id: unit, p_version: 1, p_expected_revision: 0, p_allowed: true }]]);

  form.delete("aceite");
  form.set("revisao", "1");
  form.set("decisao", "revoke");
  result = "revoked";
  await assert.rejects(setCustomerRepurchaseConsent(form), /recompra=revoked/);
  assert.equal(calls[1][1].p_allowed, false);
  assert.equal(calls[1][1].p_expected_revision, 1);
  cookie = null;
  await assert.rejects(setCustomerRepurchaseConsent(form), /\/cliente$/);
  assert.equal(calls.length, 2);
});

test("repurchase settings offer an unchecked choice and allow withdrawal from an inactive unit", () => {
  const { CustomerRepurchaseConsents } = loadTs("src/app/cliente/(app)/seguranca/repurchase-consents.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "@/components/pending-submit": { PendingSubmit: ({ children }) => jsxRuntime.jsx("button", { children }) },
    "@/lib/customer/repurchase-consent": config(),
    "./repurchase-actions": { setCustomerRepurchaseConsent() {} },
  });
  const render = props => renderToStaticMarkup(CustomerRepurchaseConsents(props));
  const initial = render({ data: [{ store_id: unit, store_label: "Filial A", available: true, allowed: false, revision: 0 }] });
  assert.match(initial, /ofertas de nova compra.*WhatsApp/);
  assert.match(initial, /type="checkbox" required="" name="aceite" value="sim"/);
  assert.doesNotMatch(initial, /checked/);
  const withdrawal = render({ data: [{ store_id: unit, store_label: "Filial A", available: false, allowed: true, revision: 1 }] });
  assert.match(withdrawal, /Retirar autorização/);
  assert.doesNotMatch(withdrawal, /type="checkbox"/);
  assert.doesNotMatch(render({ data: null }), /<form/);
});
