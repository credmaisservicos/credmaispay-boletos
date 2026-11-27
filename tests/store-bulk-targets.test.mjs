import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("bulk select-all and row checkboxes keep native behavior inside clickable 44px labels", () => {
  const jsx = (type, props) => ({ type, props });
  const { BulkCheck, BulkSelectAll } = loadTs("src/components/store/bulk-actions.tsx", {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: { useState: () => [{ all: false, some: true }, () => {}], useEffect() {} },
  });
  const row = BulkCheck({ id: "row-a", draft: true, label: "Selecionar cliente de teste" });
  const header = BulkSelectAll();
  for (const control of [row, header]) {
    assert.equal(control.type, "label");
    assert.ok(control.props.className.split(" ").includes("lv-check-target"));
    const native = [control.props.children].flat().find(node => node.type === "input");
    assert.equal(native.props.type, "checkbox");
    assert.ok(native.props["aria-label"]);
  }
  assert.equal(row.props.children.props.form, "lv-bulk");
  assert.equal(row.props.children.props.name, "ids");
  assert.equal(row.props.children.props.value, "row-a");
  const headerInput = {};
  header.props.children[0].props.ref(headerInput);
  assert.equal(headerInput.indeterminate, true);

  const css = readFileSync(new URL("../src/app/loja/vendas.css", import.meta.url), "utf8");
  assert.match(css, /\.lv-check-target\s*\{[^}]*inline-size:\s*44px;[^}]*block-size:\s*44px;/);
});

test("the two mobile card tables keep column semantics and one accessible set of controls", () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const fichas = read("src/app/loja/fichas/page.tsx");
  const applications = read("src/app/loja/solicitacoes/page.tsx");
  for (const page of [fichas, applications]) {
    const table = page.match(/<table\b[\s\S]*?<\/table>/g);
    assert.equal(table?.length, 1);
    assert.match(table[0], /<table\b[^>]*\brole="table"[^>]*\baria-label="[^"]+"/);
    assert.match(table[0], /<thead\b[^>]*\bclassName="store-card-table-head"/);
    for (const [tag, role] of [["thead", "rowgroup"], ["tbody", "rowgroup"], ["tr", "row"], ["th", "columnheader"], ["td", "cell"]]) {
      for (const [start] of table[0].matchAll(new RegExp(`<${tag}\\b[^>]*`, "g"))) {
        assert.ok(start.includes(`role="${role}"`), start);
        if (tag === "th") assert.ok(start.includes('scope="col"'), start);
      }
    }
  }
  assert.equal([...applications.matchAll(/<BulkSelectAll\b/g)].length, 1);
  assert.doesNotMatch(applications.match(/<thead\b[\s\S]*?<\/thead>/)[0], /<BulkSelectAll\b/);
  assert.match(fichas, /<label className="lv-check-target"><input[^>]*\bform="fichas-bulk"/);
  assert.match(read("src/app/loja/vendas.css"), /thead\.store-card-table-head\s*\{[^}]*display:\s*block;[^}]*clip-path:\s*inset\(50%\)/);
});
