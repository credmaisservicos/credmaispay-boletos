import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { loadTs } from "./_ts-module.mjs";

const { homePaymentFocus } = loadTs("src/app/cliente/(app)/payment-state.ts");
const payment = (saleId, { late = false, ...options } = {}) => ({
  purchase: { sale_id: saleId },
  due_on: late ? "2026-11-20" : "2026-11-30",
  late,
  ...options,
});
const review = new Set(["proof"]);
const updating = new Set(["updating"]);

test("home chooses a real payment and prioritizes an overdue instrument", () => {
  const future = payment("future", { number: 1 });
  const late = payment("late", { late: true, digitable_line: "12345" });
  const stale = payment("proof", { late: true, digitable_line: "12345" });
  assert.deepEqual(homePaymentFocus([stale, future, late], review, updating, true), { kind: "ready", item: late });
  assert.deepEqual(homePaymentFocus([stale, future], review, updating, true), { kind: "ready", item: future });
});

test("home highlights the proof under review before an update or unavailable instrument", () => {
  const unavailable = payment("unavailable");
  const proof = payment("proof", { pix: "stale" });
  const update = payment("updating", { boleto_url: "https://example.test/boleto" });
  assert.deepEqual(homePaymentFocus([unavailable, update, proof], review, updating, true), { kind: "review", item: proof });
  assert.deepEqual(homePaymentFocus([unavailable, update], review, updating, true), { kind: "updating", item: update });
  assert.deepEqual(homePaymentFocus([unavailable], review, updating, true), { kind: "awaiting", item: unavailable });
  assert.equal(homePaymentFocus([], review, updating, true), null);
});

test("Rua has three tabs and marks related pages in their home section", () => {
  const require = createRequire(import.meta.url);
  const source = readFileSync(new URL("../src/app/rua/field-nav.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  let pathname;
  const module = { exports: {} };
  new Function("require", "module", "exports", outputText)((name) => {
    if (name === "next/navigation") return { usePathname: () => pathname };
    if (name === "next/link") return { default: "a" };
    if (name === "lucide-react") return new Proxy({}, { get: () => "span" });
    return require(name);
  }, module, module.exports);
  for (const [path, current] of [
    ["/rua", "/rua"], ["/rua/agenda", "/rua"], ["/rua/nova", "/rua"],
    ["/rua/oportunidades/um/ficha", "/rua/oportunidades"],
    ["/rua/metas", "/rua/comissoes"], ["/rua/comissoes", "/rua/comissoes"],
  ]) {
    pathname = path;
    const html = renderToStaticMarkup(React.createElement(module.exports.FieldModuleNav));
    assert.deepEqual([...html.matchAll(/<a[^>]+href="([^"]+)"/g)].map(match => match[1]), ["/rua", "/rua/oportunidades", "/rua/comissoes"]);
    assert.deepEqual([...html.matchAll(/<a[^>]+aria-current="page"[^>]+href="([^"]+)"|<a[^>]+href="([^"]+)"[^>]+aria-current="page"/g)].map(match => match[1] ?? match[2]), [current]);
    for (const label of ["Hoje", "Contatos", "Ganhos"]) assert.match(html, new RegExp(`>${label}</a>`));
  }
});
