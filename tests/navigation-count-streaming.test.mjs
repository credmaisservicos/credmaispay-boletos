import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import React from "react";
import { renderToPipeableStream } from "react-dom/server";
import ts from "typescript";

const nativeRequire = createRequire(import.meta.url);
function loadComponent(relative) {
  const file = new URL(`../src/${relative}`, import.meta.url);
  const source = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const output = { exports: {} };
  const localRequire = (name) => {
    if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children), __esModule: true };
    if (name === "next/image") return { default: (props) => React.createElement("img", { ...props, priority: undefined }), __esModule: true };
    if (name === "next/navigation") return { usePathname: () => "/loja" };
    if (name === "@/lib/store/permissions") return { storeCan: () => true };
    if (name === "@/app/actions/auth") return { signOut: "/sair" };
    if (name === "@/components/shell/navigation-count") return loadComponent("components/shell/navigation-count.tsx");
    if (name.startsWith("@/")) return new Proxy({}, { get: () => () => null });
    return nativeRequire(name);
  };
  new Function("require", "module", "exports", source)(localRequire, output, output.exports);
  return output.exports;
}

test("conteúdo da loja chega antes dos contadores e os indicadores aparecem quando disponíveis", async () => {
  const { AppShell } = loadComponent("components/app-shell.tsx");
  let finishCounts;
  const counts = new Promise((resolve) => { finishCounts = resolve; });
  const output = new PassThrough();
  let html = "";
  let contentReady;
  const firstContent = new Promise((resolve) => { contentReady = resolve; });
  output.on("data", (chunk) => { html += chunk.toString(); if (html.includes("CONTEUDO_PRINCIPAL")) contentReady(); });
  const completed = new Promise((resolve, reject) => { output.on("end", resolve); output.on("error", reject); });
  const stream = renderToPipeableStream(React.createElement(AppShell, {
    area: "store", role: "store_admin", counts,
  }, React.createElement("article", null, "CONTEUDO_PRINCIPAL")), {
    onShellReady() { stream.pipe(output); }, onError(error) { output.destroy(error); },
  });
  const abort = setTimeout(() => { stream.abort(); output.destroy(new Error("A página ficou bloqueada aguardando contadores")); }, 2000);
  try {
    await firstContent;
    finishCounts({ "/loja/solicitacoes": 4, "/loja/fichas": 3, "/loja/repasses": 120 });
    await completed;
    assert.equal(html.includes('aria-label="7 pendente(s)"'), true, "O grupo deve somar os contadores quando a leitura terminar");
    assert.equal(html.includes('aria-label="4 pendente(s)"'), true, "O destino deve manter seu próprio contador");
    assert.equal(html.includes("99+"), true, "Contadores grandes mantêm o limite visual");
  } finally { clearTimeout(abort); }
});
