import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);

function setup({ goURL, goStatus = 204, fetchError = null, rpcError = null, activeStore = null, sessionError = null } = {}) {
  const calls = [];
  const client = {
    auth: { getSession: async () => {
      if (sessionError) throw sessionError;
      return { data: { session: { access_token: "operator-jwt" } } };
    } },
    rpc: async (...args) => { calls.push(["rpc", ...args]); return { error: rpcError }; },
  };
  const action = loadTs("src/app/actions/personal-organization.ts", {
    "next/navigation": { redirect: url => { throw new Error(url); } },
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    zod: require("zod"),
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator" }, unit: { multi: Boolean(activeStore) }, user: { id: "own-user" }, client }) },
    "@/lib/customer/session": {},
    "@/lib/operator/report-presets": {},
    "@/lib/store/list-filters": { storeListPage: value => Number(value) || 1 },
    "@/lib/store/active-unit": { requestUnitSelection: async () => ({ requested: activeStore, explicit: false }) },
    "@/lib/ui/notifications": { notificationTypeFilter: value => value === "financeiro" ? { key: "financeiro" } : null },
    fetch: async (url, options) => {
      calls.push(["fetch", String(url), options]);
      if (fetchError) throw fetchError;
      return new Response(null, { status: goStatus });
    },
  }, { GO_BACKEND_INTERNAL_URL: goURL });
  const form = new FormData();
  form.set("ids", "123e4567-e89b-12d3-a456-426614174000");
  form.set("operation", "archive");
  form.set("filtro", "nao-lidas");
  form.set("tipo", "financeiro");
  form.set("pagina", "2");
  return { action: () => action.manageNotifications(form), calls, form };
}

test("notification selection forwards only validated data and preserves list state", async () => {
  const s = setup({ goURL: "http://go.internal:8080", activeStore: "123e4567-e89b-12d3-a456-426614174001" });
  await assert.rejects(s.action(), error => {
    const url = new URL(error.message, "https://app.invalid");
    assert.equal(url.pathname, "/operador/notificacoes");
    assert.equal(url.searchParams.get("filtro"), "nao-lidas");
    assert.equal(url.searchParams.get("tipo"), "financeiro");
    assert.equal(url.searchParams.get("pagina"), "2");
    assert.equal(url.searchParams.get("atualizadas"), "1");
    return true;
  });
  const request = s.calls.find(call => call[0] === "fetch");
  assert.equal(request[1], "http://go.internal:8080/api/actions/notifications/manage-selection");
  assert.equal(request[2].headers.authorization, "Bearer operator-jwt");
  assert.equal(request[2].headers["x-active-store"], "123e4567-e89b-12d3-a456-426614174001");
  assert.deepEqual(JSON.parse(request[2].body), { ids: ["123e4567-e89b-12d3-a456-426614174000"], operation: "archive" });
  assert.equal(s.calls.some(call => call[0] === "rpc"), false);
});

test("notification selection falls back only on Go unavailability and rejects invalid input", async () => {
  const unavailable = setup({ goURL: "http://go.internal:8080", goStatus: 503 });
  await assert.rejects(unavailable.action(), /atualizadas=1/);
  assert.equal(unavailable.calls.filter(call => call[0] === "rpc").length, 1);

  const missingSessionRead = setup({ goURL: "http://go.internal:8080", sessionError: new Error("session lookup failed") });
  await assert.rejects(missingSessionRead.action(), /atualizadas=1/);
  assert.equal(missingSessionRead.calls.some(call => call[0] === "fetch"), false);
  assert.equal(missingSessionRead.calls.filter(call => call[0] === "rpc").length, 1);

  const denied = setup({ goURL: "http://go.internal:8080", goStatus: 403 });
  await assert.rejects(denied.action(), /erro=1/);
  assert.equal(denied.calls.some(call => call[0] === "rpc"), false);

  const invalid = setup({ goURL: "http://go.internal:8080" });
  invalid.form.set("ids", "not-a-uuid");
  await assert.rejects(invalid.action(), /erro=1/);
  assert.equal(invalid.calls.some(call => call[0] === "fetch" || call[0] === "rpc"), false);
});
