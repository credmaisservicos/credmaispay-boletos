import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

test("a panel page keeps the title, unit and actions in the same accessible order", () => {
  const { PageHeader } = loadTs("src/components/ui/page-header.tsx", { "react/jsx-runtime": jsx });
  const html = renderToStaticMarkup(createElement(PageHeader, {
    title: "Importar produtos", description: "Ótica QA", lead: createElement("nav", { "aria-label": "Trilha" }, "Produtos"),
    actions: createElement("a", { href: "/modelos/importacao/produtos.csv", download: true }, "Baixar modelo"), className: "om-rise",
  }));
  assert.match(html, /^<header class="ob-hello om-rise"><div><nav .*<\/nav><h1>Importar produtos<\/h1><p>Ótica QA<\/p><\/div><div class="ob-acts">/);
  assert.match(html, /download="">Baixar modelo<\/a>/);
  assert.equal(renderToStaticMarkup(createElement(PageHeader, { title: "Monitoramento" })),
    '<header class="ob-hello"><div><h1>Monitoramento</h1></div></header>');
});

test("panel badges include a text state alongside the visual tone", () => {
  const { StatusBadge } = loadTs("src/components/ui/status-badge.tsx", { "react/jsx-runtime": jsx });
  const html = renderToStaticMarkup(createElement(StatusBadge, { tone: "pending", label: "Estoque baixo · 2 un." }));
  assert.equal(html, '<span class="status-pill status-pending">Estoque baixo · 2 un.</span>');
});

test("form fields keep the visible label, control and description on the same grid item", () => {
  const { Field } = loadTs("src/components/ui/field.tsx", { "react/jsx-runtime": jsx });
  const html = renderToStaticMarkup(createElement(Field, { htmlFor: "name", label: "Nome do produto", wide: true },
    createElement("input", { id: "name", name: "name", required: true, "aria-describedby": "name-help" }),
    createElement("small", { id: "name-help" }, "Use o nome do catálogo."),
  ));
  assert.match(html, /^<div class="form-field form-field-wide"><label for="name">Nome do produto<\/label><input /);
  assert.match(html, /aria-describedby="name-help"/);
  assert.match(html, /<small id="name-help">Use o nome do catálogo\.<\/small><\/div>$/);
});

test("the shared notice announces feedback and keeps its recovery action", () => {
  const { Notice } = loadTs("src/components/ui/notice.tsx", { "react/jsx-runtime": jsx });
  const html = renderToStaticMarkup(createElement(Notice, {},
    "Há um rascunho salvo. ", createElement("button", { type: "button" }, "Recuperar"),
  ));
  assert.equal(html, '<div class="info-banner" role="status">Há um rascunho salvo. <button type="button">Recuperar</button></div>');
});
