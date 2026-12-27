import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const presetId = "123e4567-e89b-12d3-a456-426614174001";

function setup({ goURL, goStatus = 200, goBody = { id: presetId }, fetchError = null, rpcID = presetId } = {}) {
  const calls = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: "operator-jwt" } } }) },
    rpc: async (...args) => { calls.push(["rpc", ...args]); return { data: rpcID, error: null }; },
  };
  const actions = loadTs("src/app/actions/personal-organization.ts", {
    "next/navigation": { redirect: url => { throw new Error(url); } },
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    zod: require("zod"),
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator" }, user: { id: "operator-id" }, client }) },
    "@/lib/customer/session": {},
    "@/lib/operator/report-presets": { parseReportDefinition: () => ({ base: "vendas", de: "", ate: "", loja: "", status: "", c: ["id"] }) },
    "@/lib/store/list-filters": { storeListPage: () => 1 },
    "@/lib/store/active-unit": {},
    "@/lib/ui/notifications": { notificationTypeFilter: () => null },
    fetch: async (url, options) => {
      calls.push(["fetch", String(url), options]);
      if (fetchError) throw fetchError;
      return new Response(goStatus === 204 ? null : JSON.stringify(goBody), { status: goStatus });
    },
  }, { GO_BACKEND_INTERNAL_URL: goURL });
  return { actions, calls };
}

test("report preset save uses Go and preserves the success redirect", async () => {
  const { actions, calls } = setup({ goURL: "http://go.internal:8080" });
  const form = new FormData();
  form.set("preset_title", "Vendas do mês");
  form.set("base", "vendas");
  form.set("c", "id");
  await assert.rejects(actions.saveReportPreset(form), error => error.message === `/operador/relatorios/montar?modelo=${presetId}&salvo=1`);
  const request = calls.find(call => call[0] === "fetch");
  assert.equal(request[1], "http://go.internal:8080/api/actions/operator/report-presets");
  assert.deepEqual(JSON.parse(request[2].body), {
    operation: "save", title: "Vendas do mês", definition: { base: "vendas", de: "", ate: "", loja: "", status: "", c: ["id"] },
  });
  assert.equal(calls.some(call => call[0] === "rpc"), false);
});

test("report preset falls back before Go is attempted but never replays an uncertain write", async () => {
  const withoutGo = setup({ rpcID: presetId });
  const form = new FormData();
  form.set("preset_title", "Vendas do mês");
  form.set("base", "vendas");
  await assert.rejects(withoutGo.actions.saveReportPreset(form), error => error.message.includes(`modelo=${presetId}`));
  assert.equal(withoutGo.calls.filter(call => call[0] === "rpc").length, 1);

  const unavailable = setup({ goURL: "http://go.internal:8080", fetchError: new Error("connection lost") });
  await assert.rejects(unavailable.actions.saveReportPreset(form), error => error.message.includes("erro=modelo"));
  assert.equal(unavailable.calls.some(call => call[0] === "rpc"), false);
});

test("report preset delete accepts only the Go no-content contract", async () => {
  const { actions, calls } = setup({ goURL: "http://go.internal:8080", goStatus: 204 });
  const form = new FormData();
  form.set("id", presetId);
  form.set("operation", "delete");
  await assert.rejects(actions.manageReportPreset(form), error => error.message === "/operador/relatorios/montar?excluido=1");
  assert.equal(calls.some(call => call[0] === "rpc"), false);
  assert.deepEqual(JSON.parse(calls.find(call => call[0] === "fetch")[2].body), { operation: "delete", id: presetId });
});
