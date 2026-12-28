import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { loadTs } from "./_ts-module.mjs";
import { readSource } from "./_source.mjs";

const unitId = "11111111-1111-4111-8111-111111111111";
const visitedDay = "2026-11-22";

function setup({ authorized = true, unitRole = "store_admin" } = {}) {
  const source = readFileSync(new URL("../src/app/actions/units.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const redirects = [], cookiesSet = [], queried = [];
  const mocks = {
    "next/headers": { cookies: async () => ({ set: (...args) => cookiesSet.push(args) }) },
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect(href) { redirects.push(href); throw new Error("REDIRECT"); } },
    "zod": {},
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "store_admin" } }) },
    "@/lib/store/active-unit.mjs": activeUnit,
    "@/lib/store/daily-cash": { cashDay: (value) => value === visitedDay ? value : "2026-11-25" },
    "@/lib/store/permissions": loadTs("src/lib/store/permissions.ts"),
    "@/lib/store/registration": {},
    "@/lib/supabase/server": { createSupabaseServerClient: async ({ unit }) => ({
      rpc: async (name) => { queried.push([unit, name]); return { data: authorized ? [{ store_id: unitId, role: unitRole }] : [] }; },
    }) },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", js)((name) => {
    assert.ok(Object.hasOwn(mocks, name), name);
    return mocks[name];
  }, module, module.exports);
  return { ...module.exports, redirects, cookiesSet, queried };
}

function request(destination, day = visitedDay) {
  const form = new FormData();
  form.set("unit_id", unitId);
  if (destination !== undefined) form.set("destination", destination);
  form.set("day", day);
  return form;
}

test("unit selection uses a fixed finance destination and only forwards a compatible day", async () => {
  for (const [destination, day, expected] of [
    ["caixa", visitedDay, "/loja/caixa?dia=2026-11-22"],
    ["recebimentos", visitedDay, "/loja/repasses?credito=2026-11-22#credito"],
    ["revisao", visitedDay, "/loja/repasses?filtro=revisao#extrato"],
    ["financeiro", "2026-02-30", "/loja/financeiro"],
    ["https://example.com", visitedDay, "/loja"],
    ["/loja/caixa?dia=unsafe", visitedDay, "/loja"],
    [undefined, visitedDay, "/loja"],
  ]) {
    const runtime = setup();
    await assert.rejects(runtime.selectUnit(request(destination, day)), /REDIRECT/);
    assert.deepEqual(runtime.queried, [[unitId, "current_unit"]]);
    assert.deepEqual(runtime.redirects, [expected]);
    assert.equal(runtime.cookiesSet[0]?.[1], unitId);
  }
});

test("an unavailable or staff-only target unit cannot be selected through the owner finance shortcut", async () => {
  for (const options of [{ authorized: false }, { unitRole: "store_staff" }]) {
    const runtime = setup(options);
    await assert.rejects(runtime.selectUnit(request("caixa")), /REDIRECT/);
    assert.deepEqual(runtime.redirects, ["/unidades?erro=acesso"]);
    assert.deepEqual(runtime.cookiesSet, []);
  }
});

test("a drill-down returns the exact destination and unit to a fresh document navigation", async () => {
  const runtime = setup();
  const form = request("solicitacao");
  const application = "22222222-2222-4222-8222-222222222222";
  form.set("record_id", application);
  assert.deepEqual(await runtime.selectUnitForNavigation(form), {
    href: `/loja/solicitacoes/${application}`, unitId,
  });
  assert.deepEqual(runtime.queried, [[unitId, "current_unit"]]);
  assert.deepEqual(runtime.redirects, [], "a Server Action redirect would forward the old tab header");
  assert.equal(runtime.cookiesSet[0]?.[1], unitId);
});

test("a denied drill-down leaves the previous browser unit in place", async () => {
  const runtime = setup({ authorized: false });
  const form = request("ficha");
  form.set("record_id", "22222222-2222-4222-8222-222222222222");
  assert.deepEqual(await runtime.selectUnitForNavigation(form), { href: "/unidades?erro=acesso" });
  assert.deepEqual(runtime.cookiesSet, []);
});

test("the unit button remembers the confirmed unit before full navigation and preserves it on denial", async () => {
  const source = readFileSync(new URL("../src/components/store/unit-select-button.tsx", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const formData = request("solicitacao");
  const href = "/loja/solicitacoes/22222222-2222-4222-8222-222222222222";
  for (const result of [{ href: "/unidades?erro=acesso" }, { href, unitId }]) {
    const order = [];
    const dataset = {};
    let pending;
    const jsx = (type, props) => ({ type, props });
    const module = { exports: {} };
    const mocks = {
      react: {
        useEffect() {}, useRef: current => ({ current }),
        useState: () => ["", () => {}], useTransition: () => [false, (action) => { pending = action(); }],
      },
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "@/app/actions/units": {
        selectUnit() {},
        async selectUnitForNavigation(body) { assert.equal(body, formData); order.push("authorization"); return result; },
      },
      "@/lib/store/active-unit.mjs": activeUnit,
    };
    const browser = {
      sessionStorage: { setItem(key, value) { order.push([key, value]); } },
      location: { assign(path) { order.push(path); assert.equal(dataset.unitSwitchConfirmed, ""); } },
    };
    new Function("require", "module", "exports", "window", "document", "FormData", js)(
      (name) => mocks[name], module, module.exports, browser, { documentElement: { dataset } }, function () { return formData; },
    );
    const form = module.exports.UnitSelectButton({ unitId, destination: "solicitacao" });
    assert.equal(form.props["data-unit-switch"], true);
    form.props.onSubmit({ defaultPrevented: true });
    assert.deepEqual(order, []);
    form.props.onSubmit({ preventDefault() {} });
    await pending;
    assert.deepEqual(order, result.unitId ? ["authorization", [activeUnit.TAB_UNIT_KEY, unitId], href] : ["authorization"]);
  }
});

test("an unscoped multi-unit download cannot reuse the browser cookie to read data", async () => {
  const source = readFileSync(new URL("../src/lib/auth/access.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  for (const [explicit, units, denied] of [[false, 2, true], [false, 1, false], [true, 2, false]]) {
    const storeClient = {
      auth: {
        getUser: async () => ({ data: { user: { id: "tester", factors: [{ status: "verified" }] } } }),
        mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal2" } }) },
      },
      from: () => ({
        select() { return this; }, eq() { return this; },
        maybeSingle: async () => ({ data: { active: true, role: "store_admin", store_id: unitId } }),
      }),
      rpc: async (name) => {
        if (name === "store_access_terms_required") return { data: false };
        assert.equal(name, "current_unit");
        return { data: [{ store_id: unitId, role: "store_admin", units }] };
      },
    };
    const deniedClient = {};
    const modules = {
      "next/navigation": {},
      "next/server": { connection: async () => {} },
      "@/lib/preview/client": { isPreviewMode: async () => false },
      "@/lib/maintenance/year-end": { isYearEndMaintenanceActive: () => false, isYearEndMaintenanceAdminMembership: () => true },
      "@/lib/supabase/server": {
        createSupabaseServerClient: async (options) => options?.unit === "invalid" ? deniedClient : storeClient,
      },
      "@/lib/store/active-unit.ts": { requestUnitSelection: async () => ({ requested: unitId, explicit, download: true }) },
      "@/lib/store/active-unit.mjs": activeUnit,
    };
    const module = { exports: {} };
    new Function("require", "module", "exports", js)((name) => modules[name], module, module.exports);
    const access = await module.exports.getAccessContext();
    assert.equal(access.client, denied ? deniedClient : storeClient);
    assert.equal(access.membership.store_id, denied ? null : unitId);
  }
});
