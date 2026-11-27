import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const tag = "platform-panel-notice";
const activeStore = { active: true, role: "store_admin", store_id: "qa-unit" };
const ok = (text, until = null) => ({ data: { notice_text: text, notice_until: until }, error: null });
const failed = () => ({ data: null, error: { message: "fixture unavailable" } });

function notices({ admin = ok("Aviso global"), scoped = ok("Leitura autorizada"), preview = false, url = "https://db-fixture.invalid" } = {}) {
  const cache = new Map(), calls = [];
  let previewMode = preview, currentUrl = url, adminResponse = admin, scopedResponse = scoped;
  const client = (kind, result) => ({ from(table) {
    assert.equal(table, "platform_settings");
    return { select(columns) {
      assert.equal(columns, "notice_text, notice_until");
      return { eq(key, value) {
        assert.equal(key, "singleton");
        assert.equal(value, true);
        return { async maybeSingle() { calls.push(kind); return result(); } };
      } };
    } };
  } });
  const { loadPlatformNotice, PLATFORM_NOTICE_TAG } = loadTs("src/lib/notice.ts", {
    "next/cache": { unstable_cache: (read, keys, options) => async () => {
      assert.deepEqual(options.tags, [tag]);
      assert.equal(options.revalidate, 30);
      const key = JSON.stringify(keys);
      if (!cache.has(key)) cache.set(key, await read());
      return cache.get(key);
    } },
    "@/lib/preview/client": { isPreviewMode: async () => previewMode },
    "@/lib/supabase/env": { getServerSupabaseConfig: () => currentUrl ? { url: currentUrl } : null },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => client("shared", () => adminResponse) },
  });
  return { calls, cache, tag: PLATFORM_NOTICE_TAG, read: (membership = activeStore) => loadPlatformNotice(client("scoped", () => scopedResponse), membership),
    admin: result => { adminResponse = result; }, scoped: result => { scopedResponse = result; },
    preview: value => { previewMode = value; }, source: value => { currentUrl = value; } };
}

test("authorized panels reuse only the global notice across reads and isolate databases and preview", async () => {
  const app = notices();
  assert.equal(app.tag, tag);
  assert.equal(await app.read(), "Aviso global");
  assert.equal(await app.read(), "Aviso global");
  assert.deepEqual(app.calls, ["shared"]);
  app.preview(true);
  assert.equal(await app.read(), "Leitura autorizada");
  app.preview(false);
  app.source("https://qa:pass-nao-cacheada@db-scratch.invalid/other?session=nao-cacheada");
  app.admin(ok("Aviso de outra instalação"));
  assert.equal(await app.read(), "Aviso de outra instalação");
  assert.doesNotMatch(JSON.stringify([...app.cache]), /pass-nao-cacheada|session|nao-cacheada/);
  app.source(null);
  assert.equal(await app.read(), "Leitura autorizada");
  assert.deepEqual(app.calls, ["shared", "scoped", "shared", "scoped"]);
});

test("a signed-out, inactive or unscoped session cannot reach either notice reader", async () => {
  const app = notices();
  for (const membership of [null, { ...activeStore, active: false }, { ...activeStore, store_id: null }, { ...activeStore, role: "field_agent" }]) {
    assert.equal(await app.read(membership), null);
    assert.deepEqual(app.calls, []);
  }
});

test("expired notices disappear before cache age and external edits are read after the hard limit", async (t) => {
  const began = Date.parse("2026-11-27T15:00:00Z");
  let now = began;
  t.mock.method(Date, "now", () => now);
  const app = notices({ admin: ok("Manutenção fictícia", new Date(began + 10_000).toISOString()) });
  assert.equal(await app.read(), "Manutenção fictícia");
  now = began + 10_000;
  assert.equal(await app.read(), null);
  assert.deepEqual(app.calls, ["shared"]);
  app.scoped(ok("Edição direta"));
  now = began + 30_000;
  assert.equal(await app.read(), "Edição direta");
  assert.deepEqual(app.calls, ["shared", "scoped"]);
  app.scoped(failed());
  assert.equal(await app.read(), null, "never serve stale notice if the live read fails");
});

test("backend errors and invalid notice data never populate the shared cache", async () => {
  const app = notices({ admin: failed(), scoped: failed() });
  assert.equal(await app.read(), null);
  app.admin(ok("Aviso inválido", "invalid-time"));
  assert.equal(await app.read(), null);
  assert.equal(app.cache.size, 0);
  app.admin(ok("Resposta restaurada"));
  assert.equal(await app.read(), "Resposta restaurada");
  assert.deepEqual(app.calls, ["shared", "scoped", "shared", "scoped", "shared"]);
});

function settings(path, response, role = "admin") {
  const effects = [];
  const actions = loadTs(`src/app/actions/${path}.ts`, {
    zod: { z },
    "next/cache": { updateTag: value => effects.push(["tag", value]), revalidatePath: (...args) => effects.push(["route", ...args]) },
    "next/navigation": { redirect: href => { throw new Error(href); } },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: role },
      client: { rpc: async (name, data) => { effects.push(["rpc", name, data]); return response; } } }) },
    "@/lib/auth/step-up": { requireFreshMfa: async () => effects.push(["mfa"]) },
    "@/lib/operator/permissions": { operatorCan: (held, needed) => held === needed },
    "@/lib/notice": { PLATFORM_NOTICE_TAG: tag },
    "@/lib/operator/settings-history": { REVERTIBLE_SETTINGS: new Set(["notice_until", "hours_start"]) },
    "@/app/operador/configuracoes/sections": { SETTINGS_SECTIONS: [] },
  });
  return { actions, effects };
}

test("saving or clearing the banner invalidates only after the write and refreshes its operator page", async () => {
  for (const text of ["Aviso fictício", ""]) {
    const form = new FormData();
    form.set("notice_text", text);
    const admin = settings("improvements", { error: null });
    await assert.rejects(admin.actions.savePlatformNotice(form), { message: "/operador/configuracoes/avisos?aviso=1" });
    assert.deepEqual(admin.effects, [["rpc", "set_platform_notice", { p_text: text, p_until: null }],
      ["tag", tag], ["route", "/operador/configuracoes/avisos"]]);
    const error = settings("improvements", failed());
    await assert.rejects(error.actions.savePlatformNotice(form), { message: "/operador/configuracoes/avisos?erro=aviso" });
    assert.deepEqual(error.effects.map(([effect]) => effect), ["rpc"]);
    const denied = settings("improvements", { error: null }, "finance");
    await assert.rejects(denied.actions.savePlatformNotice(form), { message: "/acesso-negado" });
    assert.deepEqual(denied.effects, []);
  }
});

test("history invalidates direct notice reversals and completed second approval, not requests or errors", async () => {
  const id = "f8dfbdee-08dc-495e-8955-7e4dc334d55b";
  for (const [method, result, key, invalidates] of [
    ["revertSettingsChange", "approved", "notice_until", true],
    ["revertSettingsChange", "approved", "hours_start", false],
    ["revertSettingsChange", "awaiting_second", "notice_until", false],
    ["approveFinancialSetting", "approved", null, true],
    ["approveFinancialSetting", "changed", null, false],
    ["approveFinancialSetting", "scheduled", null, false],
  ]) {
    const admin = settings("settings-revert", { data: result, error: null });
    const form = new FormData();
    form.set("event", id);
    form.set("approval_id", id);
    if (key) form.set("keys", key);
    await assert.rejects(admin.actions[method](form), { message: /^\/operador\// });
    assert.deepEqual(admin.effects.filter(([effect]) => effect === "tag"), invalidates ? [["tag", tag]] : []);
    assert.deepEqual(admin.effects.slice(0, 2).map(([effect]) => effect), ["mfa", "rpc"]);
  }
});
