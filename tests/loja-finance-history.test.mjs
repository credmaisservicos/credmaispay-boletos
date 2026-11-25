import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as activeUnit from "../src/lib/store/active-unit.mjs";

const unitId = "11111111-1111-4111-8111-111111111111";
const visitedDay = "2026-11-22";

function setup({ authorized = true, unitRole = "store_admin" } = {}) {
  const source = readFileSync(new URL("../src/app/actions/units.ts", import.meta.url), "utf8");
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
