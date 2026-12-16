import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const { jsx } = jsxRuntime;
const announced = [
  ...Array.from({ length: 105 }, (_, index) => ({
    id: String(index + 1).padStart(4, "0"), title: `Agendado ${index + 1}`, body: "Teste de aviso",
    tone: "info", visible_from: "2090-01-01T00:00:00.000Z", visible_until: null,
  })),
  { id: "0106", title: "Aviso atual", body: "Teste", tone: "info", visible_from: "2020-02-02T00:00:00.000Z", visible_until: "2090-01-01T00:00:00.000Z" },
  { id: "0107", title: "Aviso anterior", body: "Teste", tone: "info", visible_from: "2020-02-01T00:00:00.000Z", visible_until: null },
  { id: "0108", title: "Aviso encerrado", body: "Teste", tone: "info", visible_from: "2020-01-15T00:00:00.000Z", visible_until: "2020-02-01T00:00:00.000Z" },
];

function setup({ visibleError = false, role = "admin", dataset = announced } = {}) {
  const ranges = [], sorts = [];
  const client = { from(table) {
    assert.equal(table, "customer_announcements");
    let options, range, active = false, predicates = [];
    const order = [];
    const query = {
      select(_fields, selection) { options = selection; return query; },
      order(field, opts) { order.push([field, opts?.ascending ?? true]); return query; },
      limit(max) { range = [0, max - 1]; return query; },
      range(from, to) { range = [from, to]; ranges.push(range); sorts.push(order); return query; },
      gt(field, value) { predicates.push(row => row[field] !== null && row[field] > value); return query; },
      lte(field, value) { predicates.push(row => row[field] <= value); return query; },
      or(clause) {
        active = true;
        const prefix = "visible_until.is.null,visible_until.gt.";
        assert.ok(clause.startsWith(prefix));
        const now = clause.slice(prefix.length);
        predicates.push(row => row.visible_until === null || row.visible_until > now);
        return query;
      },
      then(resolve) {
        if (active && visibleError) return resolve({ data: null, error: { message: "unavailable" }, count: null });
        const rows = dataset.filter(row => predicates.every(predicate => predicate(row)));
        rows.sort((left, right) => {
          for (const [field, asc] of order) {
            const compare = left[field].localeCompare(right[field]);
            if (compare !== 0) return asc ? compare : -compare;
          }
          return 0;
        });
        if (options?.count && range && range[0] > 0 && range[0] >= rows.length) {
          return resolve({ data: null, error: { code: "PGRST103" }, count: null });
        }
        const data = range ? rows.slice(range[0], range[1] + 1) : rows;
        return resolve({ data: options?.head ? null : data, count: options?.count === "exact" ? rows.length : null, error: null });
      },
    };
    return query;
  } };
  const imports = { "react/jsx-runtime": jsxRuntime, "next/link": { default: "a" } };
  const { default: Page } = loadTs("src/app/operador/avisos-clientes/page.tsx", {
    ...imports,
    "lucide-react": { Copy: () => null, Megaphone: () => null, Pencil: () => null, Trash2: () => null },
    "@/components/operator/admin-notice-preview": { AdminNoticePreview: ({ live }) => jsx("div", { "data-live": live?.title ?? "" }) },
    "@/components/list-pagination": loadTs("src/components/list-pagination.tsx", imports),
    "@/lib/operator/context": { requireOperator: async () => ({ client, membership: { operator_role: role } }) },
    "@/lib/operator/permissions": { operatorCan: (role, permission) => role === "admin" && permission === "admin" },
    "@/lib/ui/labels": { formatDateTime: value => value },
    "@/components/action-menu": { ActionMenu: ({ children }) => jsx("section", { children }) },
    "@/components/operator/count-up": { CountUp: ({ value }) => value },
    "@/components/operator/settings-form": { SettingsSubmitButton: "button" },
    "@/components/confirm-action": { ConfirmAction: ({ label }) => label },
    "@/components/ui": { ErrorNote: ({ children }) => jsx("p", { role: "alert", children }) },
    "./notice-preview": { CustomerNoticePreview: ({ live }) => jsx("div", { "data-live": live?.title ?? "" }) },
  });
  return { ranges, sorts, render: async params => renderToStaticMarkup(await Page({ searchParams: Promise.resolve(params) })) };
}

test("avisos includes items past the old cap and loads overall totals and current preview outside the page", async () => {
  const { render, ranges, sorts } = setup();
  const first = await render({});
  assert.match(first, /data-live="Aviso atual"/);
  assert.match(first, />2<\/strong>/);
  assert.match(first, />105<\/strong>/);
  assert.match(first, />108<\/strong>/);
  assert.match(first, /P\u00c3\u00a1gina 1 de 3/);
  assert.doesNotMatch(first, /Aviso encerrado|Nenhum aviso no ar/);
  const third = await render({ pagina: "3" });
  assert.match(third, /<strong>Agendado 101<\/strong>/);
  assert.match(third, /<strong>Aviso encerrado<\/strong>/);
  assert.match(third, /data-live="Aviso atual"/);
  assert.match(third, /href="\/operador\/avisos-clientes\?pagina=2"/);
  assert.deepEqual(ranges, [[0, 49], [100, 149]]);
  assert.deepEqual(sorts[0], [["visible_from", false], ["id", true]]);
});

test("a failed preview stays explicit, list stays available and only admins can edit", async () => {
  const html = await setup({ visibleError: true, role: "analyst" }).render({ pagina: "3" });
  assert.match(html, /carregar o aviso/);
  assert.match(html, /<strong>Aviso encerrado<\/strong>/);
  assert.doesNotMatch(html, /data-live=|Publicar aviso|Editar|Duplicar aviso/);
});

test("a saved page that disappears can return to the first page", async () => {
  const html = await setup().render({ pagina: "4" });
  assert.match(html, /avisos nesta p/);
  assert.match(html, /href="\/operador\/avisos-clientes">Voltar/);
  assert.doesNotMatch(html, /Nenhum aviso publicado/);
});
