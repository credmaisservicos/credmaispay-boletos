import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as jsxRuntime from "react/jsx-runtime";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const publication = "00000000-0000-4000-8000-000000000001";
const store = "00000000-0000-4000-8000-000000000002";
const url = `/operador/configuracoes/contratos-loja/encerramento?versao=${publication}&loja=${store}`;

function previewPage(result, { preview = false, stepUp = false } = {}) {
  const calls = [];
  const Page = loadTs("src/app/operador/configuracoes/contratos-loja/encerramento/page.tsx", {
    "react/jsx-runtime": jsxRuntime,
    "next/link": { default: ({ href, children }) => createElement("a", { href }, children) },
    zod: { z },
    "@/lib/ui/labels": loadTs("src/lib/ui/labels.ts", { "../format.ts": loadTs("src/lib/format.ts") }),
    "@/lib/operator/context": {
      requireOperatorPermission: async capability => {
        calls.push(["capability", capability]);
        return { client: { rpc: async (...input) => { calls.push(input); return result; } } };
      },
    },
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/auth/step-up": { requireFreshMfa: async (_, path) => {
      calls.push(["mfa", path]);
      if (stepUp) throw new Error("step up");
    } },
  }).default;
  return { calls, render: async (params = {}) => renderToStaticMarkup(await Page({
    searchParams: Promise.resolve({ versao: publication, loja: store, ...params }),
  })) };
}

test("the reviewed closure list links to an explicit operator preview", () => {
  const listing = readFileSync(new URL("../src/app/operador/configuracoes/contratos-loja/page.tsx", import.meta.url), "utf8");
  assert.match(listing, /item\.reviewed_at && <Link[^>]+encerramento[^>]+>[^<]*encerramento<\/Link>/);
});

test("closure preview reads counts after the administrator code and displays only an operational snapshot", async () => {
  const view = previewPage({ data: {
    store_name: "Loja QA", pre_applications: { opened: 2 }, applications: { in_review: 3 },
    sales: { active: 1 }, advances: { processing: 1 },
  }, error: null });
  const html = await view.render();
  assert.deepEqual(view.calls, [
    ["capability", "admin"], ["mfa", url],
    ["store_terms_closure_preview", { p_publication_id: publication, p_store_id: store }],
  ]);
  assert.match(html, /Loja QA/);
  assert.match(html, /<td>Em an.{1,3}lise<\/td><td>3<\/td>/);
  assert.match(html, /<td>Em processamento<\/td><td>1<\/td>/);
  assert.doesNotMatch(html, /<form|<button|R\$/);
});

test("closure preview identifies the reviewed request and distinguishes a similarly named unit", async () => {
  const view = previewPage({ data: {
    store_name: "Loja QA",
    request: { location: "Bairro QA · São Paulo/SP", version: "1.0",
      requested_at: "2026-11-25T17:00:00+00:00", reviewed_at: "2026-11-26T19:00:00+00:00" },
    pre_applications: {}, applications: {}, sales: {}, advances: {},
  }, error: null });
  const html = await view.render();
  assert.match(html, /Loja QA/);
  assert.match(html, /Bairro QA · São Paulo\/SP/);
  assert.match(html, /<span>Vers[^<]*<\/span><strong>1\.0<\/strong>/);
  assert.match(html, /<span>Pedido registrado<\/span><strong>25\/11\/2026, 14:00<\/strong>/);
  assert.match(html, /<span>Confer[^<]*<\/span><strong>26\/11\/2026, 16:00<\/strong>/);
  assert.doesNotMatch(html, /<form|<button|R\$/);
});

test("an unavailable or invalid preview reports absent data without presenting empty balances", async () => {
  for (const result of [{ data: null, error: null }, { data: null, error: { code: "42501" } }, { data: { store_name: "QA" }, error: null }]) {
    const view = previewPage(result);
    const html = await view.render();
    assert.match(html, /Não foi possível consultar a prévia/);
    assert.doesNotMatch(html, /<dl>/);
  }
});

test("an available preview with no operations shows an empty state in every group", async () => {
  const view = previewPage({ data: {
    store_name: "Loja QA", pre_applications: {}, applications: {}, sales: {}, advances: {},
  }, error: null });
  const html = await view.render();
  assert.equal(Array.from(html.matchAll(/Nenhum registro nesta unidade/g)).length, 4);
});

test("invalid navigation and demo do not query, and the code prompt precedes the database call", async () => {
  const invalid = previewPage();
  await invalid.render({ loja: "invalid" });
  assert.deepEqual(invalid.calls, [["capability", "admin"]]);
  const demo = previewPage(null, { preview: true });
  await demo.render();
  assert.deepEqual(demo.calls, [["capability", "admin"]]);
  const locked = previewPage(null, { stepUp: true });
  await assert.rejects(locked.render(), /step up/);
  assert.deepEqual(locked.calls, [["capability", "admin"], ["mfa", url]]);
});
