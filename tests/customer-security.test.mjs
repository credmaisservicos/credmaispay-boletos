import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";

test("security page starts independent reads together and retains the customer token on every request", async () => {
  const requests = [];
  const pending = [];
  const rpc = (name, args) => { requests.push({ name, args }); return new Promise((resolve) => pending.push(() => resolve(name === "customer_sessions_list" || name === "customer_passkeys_list" || name === "customer_lgpd_requests" ? [] : null))); };
  const overrides = {
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "@/lib/customer/session": {
      customerToken: async () => "customer-token",
      customerRpc: rpc,
    },
    "@/app/actions/customer-contacts": { loadCustomerContacts: async () => rpc("customer_contact_info", { p_token: "customer-token" }) },
    "@/lib/push/send": { vapidPublicKey: () => null },
  };
  const source = readFileSync(new URL("../src/app/cliente/(app)/seguranca/page.tsx", import.meta.url), "utf8");
  const output = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, require: (name) => overrides[name] ?? {} });
  const result = module.exports.default({ searchParams: Promise.resolve({}) });
  await new Promise(setImmediate);
  assert.deepEqual(requests.map(({ name }) => name).sort(), ["customer_contact_info", "customer_contact_prefs", "customer_lgpd_requests", "customer_network_transfers", "customer_passkeys_list", "customer_push_prefs", "customer_repurchase_consents", "customer_sessions_list"]);
  assert.ok(requests.every(({ args }) => args.p_token === "customer-token"));
  for (const resolve of pending) resolve();
  assert.ok((await result).props.children);
});
