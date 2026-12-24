import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { loadTs } from "./_ts-module.mjs";
import * as activeUnit from "../src/lib/store/active-unit.mjs";
import { readSource } from "./_source.mjs";

const require = createRequire(import.meta.url);
const moved = (destination) => new Error(destination);
const redirect = (destination) => { throw moved(destination); };

function page(path, imports, globals = {}, exportName = "default") {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8"); // raw: compiled
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("require", "exports", ...Object.keys(globals), outputText)(
    (name) => imports[name] ?? require(name), exports, ...Object.values(globals),
  );
  return exports[exportName];
}

test("the root sends only an unconfigured local sandbox to the interactive demo", async () => {
  let configured = false;
  let panel = null;
  const env = { NODE_ENV: "development" };
  const Home = page("app/page.tsx", {
    "next/navigation": { redirect },
    "next/headers": { headers: async () => new Headers() },
    "@/lib/supabase/env": { getPublicSupabaseConfig: () => configured ? {} : null },
    "@/components/public-home": { PublicHome: "public-site" },
    "./instalar/panel-host": { panelForHost: () => panel },
    "next/link": { default: "link" },
    "react/jsx-runtime": { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    "lucide-react": { CircleAlert: "icon" },
  }, { process: { env } });

  await assert.rejects(Home, moved("/demo"));
  panel = "operator";
  assert.match(JSON.stringify(await Home()), /Tentar novamente/);
  panel = null;
  env.NODE_ENV = "production";
  assert.match(JSON.stringify(await Home()), /Tentar novamente/);
  configured = true;
  await assert.rejects(Home, moved("/entrar"));
});

test("post-login routing follows the verified role and requires an active membership", async () => {
  let context = null;
  const searchParams = Promise.resolve({ filtro: "recebidas" });
  const StartPage = page("app/inicio/page.tsx", {
    "next/navigation": { redirect },
    "@/lib/auth/access": { getAccessContext: async () => context },
    "@/lib/auth/payout-notice-target": loadTs("src/lib/auth/payout-notice-target.ts", { "@/lib/store/active-unit.mjs": activeUnit }),
    "@/lib/operator/function-roles": { OPERATOR_FUNCTION_HOME: "/operador/funcoes" },
    "@/lib/operator/navigation": {
      operatorHomeHref(role, query) {
        assert.equal(role, "finance");
        assert.deepEqual(query, { filtro: "recebidas" });
        return "/operador/financeiro?filtro=recebidas";
      },
    },
  });
  const start = () => StartPage({ searchParams });
  await assert.rejects(start, moved("/entrar"));
  context = { membership: null };
  await assert.rejects(start, moved("/acesso-negado"));
  context = { membership: null, operatorFunction: "auditor" };
  await assert.rejects(start, moved("/operador/funcoes"));
  context = { membership: { active: false, role: "operator" } };
  await assert.rejects(start, moved("/acesso-negado"));
  context = { membership: { active: true, role: "operator", operator_role: "finance" } };
  await assert.rejects(start, moved("/operador/financeiro?filtro=recebidas"));
  context = { membership: { active: true, role: "field_agent" } };
  await assert.rejects(start, moved("/rua"));
  for (const role of ["store_admin", "store_staff"]) {
    context = { membership: { active: true, role }, unit: { needsChoice: true }, client: { rpc: async () => ({ data: null }) } };
    await assert.rejects(start, moved(role === "store_admin" ? "/inicio/matriz" : "/unidades"));
    context.unit.needsChoice = false;
    await assert.rejects(start, moved("/loja"));
  }
  let offer;
  let required = false;
  const reads = [];
  context = {
    membership: { active: true, role: "store_admin" },
    unit: { needsChoice: true },
    client: { rpc: async name => {
      reads.push(name);
      return name === "store_terms_required" ? { data: required, error: null } : offer;
    } },
  };
  await assert.rejects(StartPage({ searchParams: Promise.resolve({ matriz: "1" }) }), moved("/unidades"));
  assert.deepEqual(reads, []);
  context.unit.needsChoice = false;
  const id = "c9812b68-53e5-4ea8-aed9-7339f5369921";
  offer = { data: { id, accepted: false }, error: null };
  await assert.rejects(start, moved("/loja"));
  assert.deepEqual(reads.splice(0), ["store_terms_required"]);
  required = true;
  for (const [response, route] of [
    [{ data: { id, accepted: false }, error: null }, "/loja/contratos"],
    [{ data: { id, accepted: true }, error: null }, "/loja"],
    [{ data: null, error: null }, "/loja"],
    [{ data: null, error: { message: "unavailable" } }, "/loja"],
  ]) {
    offer = response;
    await assert.rejects(start, moved(route));
  }
  assert.deepEqual(reads, Array.from({ length: 4 }, () => ["store_terms_required", "store_terms_signing_context"]).flat());
});

test("the demo preserves a saved sale alongside requests without installments", () => {
  const readDemoRows = page("components/demo/demo-storage.ts", {
    "@/lib/billing/payment-terms": { addPaymentDays: () => "2026-12-10" },
    "@/lib/demo/model": { demoSeedRequests: [], demoStorageKey: "test" },
  }, {}, "readDemoRows");
  const request = { customerName: "Cliente exemplo", application: { id: "CP-1", storeId: "store-example", status: "submitted" } };
  const purchase = { customerName: "Cliente exemplo", application: { id: "CP-2", storeId: "store-example", status: "sale_completed", installments: [] } };
  assert.deepEqual(readDemoRows({ getItem: () => JSON.stringify([request, purchase]) }), [request, purchase]);
});
