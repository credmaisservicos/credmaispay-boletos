import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";
import { routeSource } from "./_source.mjs";

const { OperatorRelatedNav } = loadTs("src/components/operator/related-nav.tsx", {
  "react/jsx-runtime": { jsx, jsxs, Fragment },
  "next/link": { default: (props) => createElement("a", props) },
  "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
  // Module tabs the panel shows at the top: Caixa de entrada and Cobrança.
  "@/lib/operator/navigation": { operatorNavigation: () => [{ items: [
    { tabs: [{ href: "/operador/caixa" }, { href: "/operador/pendencias" }, { href: "/operador/tarefas" }] },
    { tabs: [{ href: "/operador/entregas" }, { href: "/operador/cobrancas/lembretes" }] },
  ] }] },
});
const render = (current, role) => renderToStaticMarkup(createElement(OperatorRelatedNav, { current, role }));

test("as telas irmãs apresentam a aba atual e explicam a sua função", () => {
  const markup = render("painel", "analyst");
  assert.match(markup, /href="\/operador\/painel" aria-current="page">Visão gerencial/);
  assert.match(markup, /href="\/operador\/indicadores">Indicadores/);
  assert.match(markup, /Acompanhe os resultados e as prioridades de cada loja/);
});

test("os atalhos não repetem as abas do módulo já mostradas no topo", () => {
  assert.equal(render("pendencias", "analyst"), "");
  const messages = render("envios", "admin");
  assert.doesNotMatch(messages, /cobrancas\/lembretes/);
  assert.match(messages, /href="\/operador\/mensagens">Textos das mensagens/);
});

test("as abas de tesouraria e ajustes acompanham a autorização dos destinos", () => {
  assert.doesNotMatch(render("financeiro", "analyst"), /\/operador\/tesouraria/);
  assert.match(render("financeiro", "finance"), /\/operador\/tesouraria/);
  assert.doesNotMatch(render("envios", "finance"), /\/operador\/mensagens/);
  assert.match(render("envios", "admin"), /\/operador\/mensagens/);
  assert.doesNotMatch(render("indicacoes", "finance"), /\/operador\/configuracoes\/indicacoes/);
  assert.match(render("comunicados", "admin"), /\/operador\/configuracoes\/avisos/);
});

test("as notas internas da loja têm um único local de edição e leitura", () => {
  const source = routeSource("src/app/operador/lojas/[id]/page.tsx");
  assert.equal((source.match(/<h2[^>]*>Notas internas<\/h2>/g) ?? []).length, 1);
  assert.match(source, /id="notas"/);
  assert.match(source, /action=\{saveStoreNotes\}/);
});

test("a visão do CPF consulta exposição e histórico apenas com a capacidade de análise", () => {
  const source = readFileSync(new URL("../src/app/operador/cpf/r/[ref]/page.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(!canCredit\) redirect\("\/operador\/clientes"\);[\s\S]*client\.rpc\("operator_cpf_principal"/);
  assert.match(source, /client\.from\("bureau_consultations"\)\.select\("id, created_at, status"\)\.eq\("document", cpf\)/);
  assert.match(source, /principal\?\.error \|\| principal\?\.data == null/);
  assert.match(source, /openDocument\(ref\)/);
});
