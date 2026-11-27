import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { jsx, jsxs, Fragment } from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const { OperatorRelatedNav } = loadTs("src/components/operator/related-nav.tsx", {
  "react/jsx-runtime": { jsx, jsxs, Fragment },
  "next/link": { default: (props) => createElement("a", props) },
  "@/lib/operator/permissions": loadTs("src/lib/operator/permissions.ts"),
});
const render = (current, role) => renderToStaticMarkup(createElement(OperatorRelatedNav, { current, role }));

test("as telas irmãs apresentam a aba atual e explicam a sua função", () => {
  const markup = render("pendencias", "analyst");
  assert.match(markup, /href="\/operador\/caixa">Hoje/);
  assert.match(markup, /href="\/operador\/pendencias" aria-current="page">Pendências/);
  assert.match(markup, /href="\/operador\/tarefas">Meus lembretes/);
  assert.match(markup, /Acompanhe as tarefas da equipe por responsável, etapa e prazo/);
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
  const source = readFileSync(new URL("../src/app/operador/lojas/[id]/page.tsx", import.meta.url), "utf8");
  assert.equal((source.match(/<h2[^>]*>Notas internas<\/h2>/g) ?? []).length, 1);
  assert.match(source, /id="notas"/);
  assert.match(source, /action=\{saveStoreNotes\}/);
});

test("a visão do CPF consulta exposição e histórico apenas com a capacidade de análise", () => {
  const source = readFileSync(new URL("../src/app/operador/cpf/r/[ref]/page.tsx", import.meta.url), "utf8");
  assert.match(source, /canCredit \? client\.rpc\("operator_cpf_principal"/);
  assert.match(source, /canCredit \? client\.from\("bureau_consultations"\)\.select\("id, created_at, status"\)\.eq\("document", cpf\)/);
  assert.match(source, /principal\?\.error \|\| principal\?\.data == null/);
  assert.match(source, /openDocument\(ref\)/);
});
