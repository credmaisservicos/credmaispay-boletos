import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as previewPolicy from "../src/lib/preview/policy.mjs";
import { loadTs } from "./_ts-module.mjs";

const { jsx, jsxs } = jsxRuntime;
const makeMaterial = (id, attributes) => ({
  id, title: id, kind: "post", mime_type: "application/pdf", object_path: `materiais/${id}.pdf`,
  active: true, audience: "segment", segment: "otica", deletion_pending: false, created_at: "2026-11-26T18:00:00Z",
  ...attributes,
});
const archived = Array.from({ length: 205 }, (_, index) => makeMaterial(`old-${String(index + 1).padStart(3, "0")}`, {
  title: `Cartaz Ótica 100%_* [X] #${index + 1}`, kind: "cartaz", active: false, created_at: "2026-11-01T18:00:00Z",
}));
const latest = Array.from({ length: 210 }, (_, index) => makeMaterial(`new-${String(index + 1).padStart(3, "0")}`, {
  audience: index === 0 ? "all" : "segment",
}));
const materials = [
  ...latest, ...archived,
  makeMaterial("literal-decoy", { title: "Cartaz Ótica 100XX [X]", kind: "cartaz", active: false }),
  makeMaterial("active-decoy", { title: "Cartaz Ótica 100%_* [X] ativo", kind: "cartaz" }),
];
const filter = { tipo: "cartaz", situacao: "desativados", q: "  ÓTICA 100%_* [X]  " };

async function setup() {
  const { getPreviewAccessContext } = loadTs("src/lib/preview/client.ts", {
    "next/headers": { cookies: async () => ({ get: () => ({ value: "operator" }) }) },
    "@/lib/preview/policy.mjs": previewPolicy,
    "@/lib/preview/fixtures": { PREVIEW_TABLES: { marketing_materials: materials, marketing_material_cleanup: [
      { material_id: "old-201" }, { material_id: "new-042" },
    ] } },
  });
  const { client } = await getPreviewAccessContext(["operator"]);
  const queries = [], from = client.from;
  client.from = table => {
    const calls = [];
    queries.push({ table, calls });
    return new Proxy(from(table), {
      get(target, field, proxy) {
        const method = Reflect.get(target, field);
        return typeof method === "function" ? (...args) => {
          if (field !== "then") calls.push([field, ...args]);
          const result = method.apply(target, args);
          return result === target ? proxy : result;
        } : method;
      },
    });
  };
  const imports = { "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" } };
  const { default: Page } = loadTs("src/app/operador/materiais/page.tsx", {
    ...imports,
    "@/components/list-pagination": loadTs("src/components/list-pagination.tsx", imports),
    "@/lib/operator/context": { requireOperator: async () => ({ client }) },
    "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async (_, scope) => {
      assert.equal(scope, "materials");
      return { data: [], error: null };
    } },
    "@/lib/store/registration": { STORE_SEGMENTS: { otica: "Ótica" } },
    "lucide-react": { ImagePlus: () => null, Search: () => null },
    "@/components/operator/count-up": { CountUp: ({ value }) => value },
    "@/components/ui/list-toolbar": { ListToolbar: ({ tabs = [] }) => tabs.map(tab => `${tab.label} ${tab.count ?? ""}`).join(" | ") },
    "@/components/ui": { ErrorNote: ({ children }) => jsx("p", { role: "alert", children }) },
    "@/components/action-menu": { ActionMenu: ({ children }) => jsx("div", { children }) },
    "@/components/confirm-action": { ConfirmAction: ({ label }) => label },
    "@/components/operator/material-edit": { MaterialEdit: () => null },
    "@/components/operator/material-upload": { MaterialUpload: () => null, OpticalMaterialBatchUpload: () => null },
    "./operator-material-preview": { OperatorMaterialPreview: ({ material }) => jsx("strong", { children: material.title }) },
    "@/components/pending-submit": { PendingSubmit: ({ children, className }) => jsx("button", { className, children }) },
    "@/components/material-card": {
      MATERIAL_KINDS: { post: "Post", cartaz: "Cartaz" },
      downloadName: () => "arquivo.pdf",
      MaterialCard: ({ material, footer }) => jsxs("article", { children: [jsx("strong", { children: material.title }), footer] }),
    },
  });
  return { queries, render: async params => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) })) };
}

test("the filtered gallery reaches the 201st matching old material and retains literal search", async () => {
  const { queries, render } = await setup();
  const html = await render({ ...filter, pagina: "5" });
  assert.match(html, /P\u00c3\u00a1gina 5 de 5/);
  assert.match(html, /<strong>Cartaz Ótica 100%_\* \[X\] #201<\/strong>/);
  assert.match(html, /<strong>Cartaz Ótica 100%_\* \[X\] #205<\/strong>/);
  assert.doesNotMatch(html, /literal-decoy|ativo<\/strong>|#200<\/strong>/);
  assert.match(html, /tipo=cartaz&amp;situacao=desativados/);
  assert.match(html, />Voltar/);
  assert.match(html, />Todos<span>417<\/span>/);
  assert.match(html, />Cartaz<span>207<\/span>/);
  const pageQuery = queries.find(query => query.calls.some(([method]) => method === "range"));
  const filters = pageQuery.calls.filter(([method]) => ["eq", "regexIMatch", "order", "range"].includes(method));
  assert.deepEqual(filters, [
    ["eq", "kind", "cartaz"], ["eq", "active", false],
    ["regexIMatch", "title", String.raw`ótica 100%_\* \[x\]`],
    ["order", "created_at", { ascending: false }], ["order", "id"], ["range", 200, 249],
  ]);
  assert.match(html, /name="id" value="old-201".*Tentar limpeza de arquivos/s);
  const cleanup = queries.find(query => query.table === "marketing_material_cleanup");
  assert.deepEqual(cleanup.calls.at(-1), ["in", "material_id", archived.slice(200).map(row => row.id)]);
  assert.match(html, /name="id" value="new-001"/);
  assert.match(html, /Entre os 200 materiais mais recentes/);
});

test("a missing gallery page links to its filtered first page and unsupported filters are ignored", async () => {
  const { render } = await setup();
  const html = await render({ ...filter, pagina: "9" });
  assert.match(html, /Nenhum material nesta p/);
  assert.match(html, /tipo=cartaz&amp;situacao=desativados/);
  assert.match(html, />Voltar/);
  const defaults = await render({ tipo: "constructor", situacao: "invalid" });
  assert.match(defaults, /P\u00c3\u00a1gina 1 de 9/);
  assert.doesNotMatch(defaults, /tipo=constructor|situacao=invalid/);
});
