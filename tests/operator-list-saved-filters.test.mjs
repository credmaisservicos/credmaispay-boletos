import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { z } from "zod";
import * as unit from "../src/lib/store/active-unit.mjs";
import * as directory from "../src/lib/operator/store-directory.mjs";
import { loadTs } from "./_ts-module.mjs";

const user = "00000000-0000-4000-8000-000000000081";
const shop = "00000000-0000-0000-0000-000000000082";
const id = "00000000-0000-4000-8000-000000000083";
const lists = loadTs("src/lib/operator/saved-list-filters.ts", {
  "@/lib/store/active-unit.mjs": unit,
  "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
  "@/lib/operator/store-directory.mjs": directory,
  "@/lib/ui/labels": { formatDay: value => value },
});

function actions() {
  const events = [];
  const redirect = path => { throw new Error(path); };
  const client = { from: (table) => ({
    insert(row) { events.push(["insert", table, row]); return { error: null }; },
    select(columns) {
      const where = [];
      const result = {
        eq(key, value) { where.push([key, value]); return result; },
        order() { return result; },
        limit(limit) {
          events.push(["select", table, columns, Object.fromEntries(where), limit]);
          return { data: [{ id, query: events[0][2].query }], error: null };
        },
      };
      return result;
    },
    delete() {
      const where = [];
      const result = {
        eq(key, value) { where.push([key, value]); return result; },
        select() { events.push(["delete", table, Object.fromEntries(where)]); return { data: [{ id }], error: null }; },
      };
      return result;
    },
  }) };
  const functions = loadTs("src/app/actions/operator-saved-filters.ts", {
    "next/cache": { revalidatePath: path => events.push(["revalidate", path]) },
    "next/navigation": { redirect },
    "@/lib/operator/context": { requireOperator: async () => ({ client, user: { id: user } }) },
    "@/lib/operator/saved-list-filters": lists,
    zod: { z },
  });
  return { ...functions, client, events };
}

function form(scope, query) {
  const data = new FormData();
  data.set("scope", scope);
  data.set("query", query);
  data.set("id", id);
  data.set("name", "123.456.789-01");
  return data;
}

const cases = [
  ["cobrancas", "dia=2026-11-27&filtro=sem-boleto&loja=" + shop, "filtro=sem-boleto&loja=" + shop + "&dia=2026-11-27", "Sem boleto · Loja QA · 2026-11-27"],
  ["vencidas", "loja=" + shop + "&faixa=8-30", "faixa=8-30&loja=" + shop, "8 a 30 dias · Loja QA"],
  ["lojas", "ordem=atraso&filtro=incompleto", "filtro=incompleto&ordem=atraso", "Cadastro incompleto · Maior atraso"],
];

for (const [scope, input, query, title] of cases) {
  test(scope + " saves, opens and removes the validated preset for the current operator", async () => {
    const a = actions();
    const data = form(scope, input);
    const pathname = "/operador/" + scope;
    await assert.rejects(a.saveOperatorListFilter(data), error => {
      const route = new URL(error.message, "https://example.invalid");
      assert.equal(route.pathname, pathname);
      assert.equal(route.searchParams.get("filtro_salvo"), "salvo");
      route.searchParams.delete("filtro_salvo");
      assert.equal(route.searchParams.toString(), query);
      return true;
    });
    const name = createHash("sha256").update(query).digest("hex").slice(0, 40);
    assert.deepEqual(a.events[0], ["insert", "operator_saved_filters", { user_id: user, page: scope, name, query }]);
    const ui = loadTs("src/components/operator/list-saved-filters.tsx", {
      "react/jsx-runtime": jsxRuntime,
      "next/link": { default: props => createElement("a", props) },
      "lucide-react": { Trash2: () => null },
      "@/app/actions/operator-saved-filters": a,
      "@/components/pending-submit": { PendingSubmit: ({ pendingLabel, ...props }) => createElement("button", props) },
      "@/lib/operator/saved-list-filters": lists,
    });
    const saved = await lists.loadOperatorListFilters(a.client, scope, user);
    assert.deepEqual(a.events.at(-1), ["select", "operator_saved_filters", "id, query", { user_id: user, page: scope }, 10]);
    const html = renderToStaticMarkup(ui.OperatorListSavedFilters({
      scope, current: input, saved,
      storeNames: new Map([[shop, "Loja QA"]]), searching: true, feedback: "salvo",
    }));
    assert.ok(html.includes(title));
    assert.ok(html.includes(pathname + "?" + query.replaceAll("&", "&amp;")));
    assert.match(html, /aria-current="true"/);
    assert.doesNotMatch(html, /123\.456\.789|[a-f0-9]{40}/);
    const route = readFileSync(new URL("../src/app" + pathname + "/page.tsx", import.meta.url), "utf8");
    assert.ok(route.replace(/\s+/g, " ").includes(scope === "cobrancas" ? "<BillingSavedFilters" : '<OperatorListSavedFilters scope="' + scope + '"'));
    await assert.rejects(a.deleteOperatorListFilter(data), /filtro_salvo=removido/);
    assert.deepEqual(a.events.at(-2), ["delete", "operator_saved_filters", { id, user_id: user, page: scope }]);
  });
}

test("untrusted scope, free text, sealed references and invalid options cannot be written", async () => {
  const a = actions();
  for (const [scope, raw] of [
    ["fila", "filtro=abertas"], ["cobrancas", "q=CPF%20123.456.789-01"], ["cobrancas", "filtro=pagas&ref=opaque"],
    ["cobrancas", "dia=2026-02-31"], ["vencidas", "faixa=8-30&faixa=mais-30"], ["vencidas", "filtro=pagas"],
    ["lojas", "ordem=Joao"], ["lojas", "q=123.456.789-01"], ["lojas", "filtro=todas&ordem=nome"],
    ["lojas", "ordem=atraso&previa=" + shop], ["vencidas", "faixa=8-30&pagina=2"],
  ]) {
    await assert.rejects(a.saveOperatorListFilter(form(scope, raw)));
  }
  assert.deepEqual(a.events, []);
});
