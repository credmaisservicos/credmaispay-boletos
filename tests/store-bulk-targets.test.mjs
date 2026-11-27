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
    assert.equal(control.props.className, "lv-check-target");
    assert.equal(control.props.children.type, "input");
    assert.equal(control.props.children.props.type, "checkbox");
    assert.ok(control.props.children.props["aria-label"]);
  }
  assert.equal(row.props.children.props.form, "lv-bulk");
  assert.equal(row.props.children.props.name, "ids");
  assert.equal(row.props.children.props.value, "row-a");
  const headerInput = {};
  header.props.children.props.ref(headerInput);
  assert.equal(headerInput.indeterminate, true);

  const css = readFileSync(new URL("../src/app/loja/vendas.css", import.meta.url), "utf8");
  assert.match(css, /\.lv-check-target\s*\{[^}]*inline-size:\s*44px;[^}]*block-size:\s*44px;/);
});
