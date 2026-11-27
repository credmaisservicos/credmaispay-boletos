import assert from "node:assert/strict";
import test from "node:test";
import { classifyVisit } from "./e2e/smoke-classify.mjs";

const clean = { page: "/loja/vendas", ready: true, finalPath: "/loja/vendas", overflow: 0, errors: [], mainStatus: 200, iframes: [] };

test("smoke passes a clean page and keeps iframe failures apart from the main document", () => {
  assert.deepEqual(classifyVisit(clean), { problems: [], iframeProblems: [] });
  const withFrame = classifyVisit({ ...clean, iframes: [{ status: 404, path: "/api/documentos/x" }] });
  assert.deepEqual(withFrame.problems, []);
  assert.deepEqual(withFrame.iframeProblems, ["iframe /api/documentos/x HTTP 404"]);
});

test("smoke reports main document errors, timeouts, overflow and unexpected redirects", () => {
  const { problems } = classifyVisit({ ...clean, ready: false, mainStatus: 500, finalPath: "/entrar", overflow: 12, errors: ["TypeError: x"] });
  assert.deepEqual(problems, ["timeout de carregamento", "HTTP 500", "redirecionou para /entrar", "horizontal scroll 12px", "TypeError: x"]);
  assert.deepEqual(classifyVisit({ ...clean, page: "/operador", finalPath: "/operador/inicio", expectedRedirect: true }).problems, []);
});

test("customer pages bounced to the login without the demo flag count as skipped, never as passed", () => {
  const outcome = classifyVisit({ ...clean, page: "/cliente/parcelas", finalPath: "/cliente", customer: true });
  assert.match(outcome.skipped, /demo do cliente desativada/);
  assert.equal(classifyVisit({ ...clean, page: "/cliente", finalPath: "/cliente", customer: true }).skipped, undefined);
});

test("an error after bouncing to customer login is never skipped", () => {
  const outcome = classifyVisit({
    ...clean, page: "/cliente/parcelas", finalPath: "/cliente", customer: true, mainStatus: 500,
    iframes: [{ status: 404, path: "/documento" }],
  });
  assert.equal(outcome.skipped, undefined);
  assert.ok(outcome.problems.includes("HTTP 500"));
  assert.deepEqual(outcome.iframeProblems, ["iframe /documento HTTP 404"]);
});

test("a protected route must redirect to the actual 404 denial page", () => {
  const visit = { ...clean, page: "/operador/funcoes", expectedDenialPath: "/acesso-negado" };
  assert.deepEqual(classifyVisit({ ...visit, finalPath: "/acesso-negado", mainStatus: 404 }), {
    problems: [], iframeProblems: [], denied: true,
  });
  assert.equal(classifyVisit({ ...visit, finalPath: "/operador/funcoes" }).problems.length, 1);
  assert.equal(classifyVisit({ ...visit, finalPath: "/acesso-negado", mainStatus: 500 }).denied, undefined);
});
