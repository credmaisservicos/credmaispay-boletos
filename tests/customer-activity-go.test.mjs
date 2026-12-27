import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const customerToken = "A".repeat(43);

function setup({ goURL, goStatus = 200, goResult = "ok", fetchError = null, rpcResult = "ok", token = customerToken } = {}) {
  const calls = [];
  const actions = loadTs("src/app/actions/personal-organization.ts", {
    "next/navigation": { redirect: url => { throw new Error(url); } },
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    zod: require("zod"),
    "@/lib/auth/access": {},
    "@/lib/customer/session": {
      customerToken: async () => token,
      customerRpc: async (...args) => { calls.push(["rpc", ...args]); return rpcResult; },
    },
    "@/lib/operator/report-presets": {},
    "@/lib/store/list-filters": {},
    "@/lib/store/active-unit": {},
    "@/lib/ui/notifications": {},
    fetch: async (url, options) => {
      calls.push(["fetch", String(url), options]);
      if (fetchError) throw fetchError;
      return Response.json({ result: goResult }, { status: goStatus });
    },
  }, { GO_BACKEND_INTERNAL_URL: goURL });
  const form = new FormData();
  form.set("event_key", "n-123e4567-e89b-12d3-a456-426614174000");
  form.set("event_at", "2026-12-27T10:00:00Z");
  form.set("operation", "archive");
  form.set("filtro", "arquivadas");
  return { action: () => actions.manageCustomerActivity(form), calls, form };
}

test("customer activity forwards only the customer session and preserves the filter", async () => {
  const s = setup({ goURL: "http://go.internal:8080" });
  await assert.rejects(s.action(), error => error.message === "/cliente/avisos?filtro=arquivadas&atualizado=1");
  const request = s.calls.find(call => call[0] === "fetch");
  assert.equal(request[1], "http://go.internal:8080/api/actions/customer/manage-activity");
  assert.equal(request[2].headers.authorization, `Bearer ${customerToken}`);
  assert.deepEqual(JSON.parse(request[2].body), {
    event_key: "n-123e4567-e89b-12d3-a456-426614174000", operation: "archive", event_at: "2026-12-27T10:00:00Z",
  });
  assert.equal(s.calls.some(call => call[0] === "rpc"), false);
});

test("customer activity falls back on Go outage and redirects an invalid session", async () => {
  const outage = setup({ goURL: "http://go.internal:8080", goStatus: 503 });
  await assert.rejects(outage.action(), /atualizado=1/);
  assert.equal(outage.calls.filter(call => call[0] === "rpc").length, 1);

  const transport = setup({ goURL: "http://go.internal:8080", fetchError: new Error("connection lost") });
  await assert.rejects(transport.action(), /atualizado=1/);
  assert.equal(transport.calls.filter(call => call[0] === "rpc").length, 1);

  const invalidSession = setup({ goURL: "http://go.internal:8080", goStatus: 401, goResult: "invalid_session" });
  await assert.rejects(invalidSession.action(), error => error.message === "/cliente");
  assert.equal(invalidSession.calls.some(call => call[0] === "rpc"), false);
});

test("invalid activity input stops before either backend", async () => {
  const s = setup({ goURL: "http://go.internal:8080" });
  s.form.set("operation", "remove");
  await assert.rejects(s.action(), /erro=1/);
  assert.equal(s.calls.some(call => call[0] === "fetch" || call[0] === "rpc"), false);
});
