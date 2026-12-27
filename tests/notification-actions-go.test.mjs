import test from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./_ts-module.mjs";

function setup({ goBackendURL, goStatus = 204, fetchError = null, updateError = null, activeStore = null } = {}) {
  const calls = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: "operator-jwt" } } }) },
    from: table => {
      calls.push(["from", table]);
      const query = {
        update: value => { calls.push(["update", value]); return query; },
        eq: (...args) => { calls.push(["eq", ...args]); return query; },
        is: (...args) => { calls.push(["is", ...args]); return query; },
        then: (resolve, reject) => Promise.resolve({ error: updateError }).then(resolve, reject),
      };
      return query;
    },
  };
  const action = loadTs("src/app/actions/notifications.ts", {
    "next/navigation": { redirect: url => { throw new Error(url); } },
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator" }, unit: { multi: Boolean(activeStore) }, user: { id: "own-user" }, client }) },
    "@/lib/store/list-filters": { storeListPage: value => Number(value) || 1 },
    "@/lib/store/active-unit": { requestUnitSelection: async () => ({ requested: activeStore, explicit: false }) },
    "@/lib/ui/notifications": { notificationTypeFilter: value => value === "financeiro" ? { key: "financeiro" } : null },
    fetch: async (url, options) => {
      calls.push(["fetch", String(url), options]);
      if (fetchError) throw fetchError;
      return new Response(null, { status: goStatus });
    },
  }, { GO_BACKEND_INTERNAL_URL: goBackendURL });
  const form = new FormData();
  form.set("filtro", "nao-lidas");
  form.set("tipo", "financeiro");
  form.set("pagina", "2");
  return { action: () => action.markAllNotificationsRead(form), calls };
}

test("notification action forwards the session and preserves list state after Go succeeds", async () => {
  const s = setup({ goBackendURL: "http://go.internal:8080", activeStore: "123e4567-e89b-12d3-a456-426614174000" });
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
  assert.equal(request[1], "http://go.internal:8080/api/actions/notifications/read-all");
  assert.equal(request[2].headers.authorization, "Bearer operator-jwt");
  assert.equal(request[2].headers["x-active-store"], "123e4567-e89b-12d3-a456-426614174000");
  assert.equal(s.calls.some(call => call[0] === "from"), false);
});

test("notification action safely falls back for unavailable Go and shows Go authorization errors", async () => {
  const unavailable = setup({ goBackendURL: "http://go.internal:8080", goStatus: 503 });
  await assert.rejects(unavailable.action(), /atualizadas=1/);
  assert.ok(unavailable.calls.some(call => call[0] === "from" && call[1] === "user_notifications"));
  assert.ok(unavailable.calls.some(call => call[0] === "eq" && call[1] === "user_id" && call[2] === "own-user"));

  const denied = setup({ goBackendURL: "http://go.internal:8080", goStatus: 403 });
  await assert.rejects(denied.action(), /erro=1/);
  assert.equal(denied.calls.some(call => call[0] === "from"), false);
});
