import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { PassThrough } from "node:stream";
import React from "react";
import { renderToPipeableStream, renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const nativeRequire = createRequire(import.meta.url);
function loadComponent(relative, pathname = "/loja") {
  const file = new URL(`../src/${relative}`, import.meta.url);
  const source = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const output = { exports: {} };
  const localRequire = (name) => {
    if (name === "next/link") return { default: ({ children, ...props }) => React.createElement("a", props, children), __esModule: true };
    if (name === "next/image") return { default: (props) => React.createElement("img", { ...props, priority: undefined }), __esModule: true };
    if (name === "next/navigation") return { usePathname: () => pathname };
    if (name === "@/lib/store/permissions" || (name === "./permissions" && relative === "lib/store/navigation.ts")) return loadComponent("lib/store/permissions.ts");
    if (name === "@/lib/store/navigation") return loadComponent("lib/store/navigation.ts");
    if (name === "@/lib/operator/permissions") return loadComponent("lib/operator/permissions.ts");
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
    assert.equal(html.includes('aria-label="7 pendente(s)"'), true, "O módulo reúne as pendências de solicitações e fichas online");
    assert.equal(html.includes('aria-label="4 pendente(s)"'), true, "O destino deve manter seu próprio contador");
    assert.equal(html.includes("99+"), true, "Contadores grandes mantêm o limite visual");
  } finally { clearTimeout(abort); }
});

test("diretório da loja respeita o perfil da unidade e a situação de acesso", () => {
  const { storeNavigation } = loadComponent("lib/store/navigation.ts");
  const paths = (member, options) => storeNavigation(member, options).flatMap(group => group.items.flatMap(item => item.tabs.map(tab => tab.href)));
  const owner = { role: "store_admin" };
  const full = paths(owner, { multiUnit: true });
  assert.equal(new Set(full).size, full.length);
  for (const path of ["simulador", "consulta", "consultas", "consultas/recarga", "caixa", "equipe", "produtos/estoque", "etiquetas"]) assert.ok(full.includes(`/loja/${path}`));
  assert.ok(!paths(owner).includes("/loja/equipe"));
  assert.deepEqual(paths(owner, { blocked: true }), ["/loja/mensalidade", "/loja/suporte"]);
  const cashier = paths({ role: "store_staff", staff_profile: "caixa" });
  for (const path of ["caixa", "consultas/recarga", "consultas/historico", "produtos"]) assert.ok(cashier.includes(`/loja/${path}`));
  for (const path of ["agenda", "simulador", "recompra", "consultas", "consulta", "produtos/estoque"]) assert.ok(!cashier.includes(`/loja/${path}`));
  const seller = paths({ role: "store_staff", staff_profile: "vendedor", staff_permissions: { consultas: false, produtos: false } });
  for (const path of ["mensalidade", "consultas", "consultas/recarga", "etiquetas", "produtos/estoque"]) assert.ok(!seller.includes(`/loja/${path}`));
  assert.ok(seller.includes("/loja/consultas/historico"));
});

test("atalhos móveis mantêm Solicitações como destino e indicam o módulo aberto", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/loja/solicitacoes/nova");
  const html = renderToStaticMarkup(React.createElement(AppShell, { area: "store", role: "store_admin" }));
  const mobileNav = html.match(/<nav class="mobile-tabbar"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  assert.match(mobileNav, /href="\/loja\/solicitacoes" aria-current="page"[^>]*>[\s\S]*?Solicitações/);
  assert.doesNotMatch(mobileNav, /href="\/loja\/solicitacoes\/nova"/);
});

test("atalhos do financeiro e do analista levam às suas rotinas", () => {
  const { AppShell } = loadComponent("components/app-shell.tsx", "/operador/conciliacao");
  const mobileNav = (operatorRole) => renderToStaticMarkup(React.createElement(AppShell, { area: "operator", operatorRole }))
    .match(/<nav class="mobile-tabbar"[^>]*>(.*?)<\/nav>/s)?.[1] ?? "";
  assert.match(mobileNav("finance"), /href="\/operador\/conciliacao" aria-current="page"/);
  assert.match(mobileNav("analyst"), /href="\/operador\/fila"/);
});
