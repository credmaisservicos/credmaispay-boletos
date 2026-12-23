import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeSource } from "./_source.mjs";
import { test } from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("consultas mantêm documento, finalidade, seleção e confirmação na ordem de uso", () => {
  const form = read("src/components/bureau/consult-form.tsx");
  assert.match(form, /href="#revisar-consulta"/);
  assert.match(form, /id="revisar-consulta" tabIndex=\{-1\}/);
  const anchors = ['name="document"', 'name="purpose"', 'name="items"', 'className="task-review', 'name="fresh"', 'name="consent"', '<PendingSubmit'];
  let previous = -1;
  for (const anchor of anchors) {
    const position = form.indexOf(anchor);
    assert.ok(position > previous, anchor);
    previous = position;
  }
});

test("histórico e exportação usam os filtros na seção de resultados", () => {
  const page = routeSource("src/app/operador/consultas/page.tsx");
  const history = page.slice(page.indexOf('id="cs-historico"'));
  assert.match(page, /<AdminCsvButton/);
  assert.match(history, /className="a2-consult-tabs"/);
  assert.match(history, /aria-label="Filtrar por origem"/);
});
