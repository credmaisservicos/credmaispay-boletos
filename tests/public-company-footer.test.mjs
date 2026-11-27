import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);

test("the public footer displays the configured company and falls back to the platform contact", async () => {
  const jsx = { "react/jsx-runtime": require("react/jsx-runtime") };
  let info = { legal_name: "Credora QA", cnpj: "11222333000181", address: "Rua QA, 10", phone: "11900001111", email: "sac@example.invalid" };
  const legal = loadTs("src/components/legal-page.tsx", { ...jsx, "@/lib/supabase/public-rpc-view": {
    readPublicRpc: async (name, args) => {
      assert.equal(name, "public_legal_info");
      assert.deepEqual(args, {});
      return info ? { status: "ok", data: info } : { status: "unavailable" };
    },
  } });
  const Page = loadTs("src/app/crediario-digital/page.tsx", {
    ...jsx, "./site.module.css": { default: {} }, "next/server": { connection: async () => {} }, "@/lib/public-site": loadTs("src/lib/public-site.ts"), "@/components/legal-page": legal,
  }).default;
  const configured = JSON.stringify(await Page());
  for (const fragment of ["Credora QA", "11.222.333/0001-81", "Rua QA, 10", "sac@example.invalid", "Custo Efetivo Total"]) {
    assert.ok(configured.includes(fragment), fragment);
  }
  info = null;
  const unavailable = JSON.stringify(await Page());
  assert.ok(unavailable.includes("Atendimento pelo app do cliente ou pelo painel da loja."));
  assert.doesNotMatch(unavailable, /11222333000181|sac@example\.invalid/);
});
