import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("global search does not open the mobile keyboard automatically", () => {
  for (const path of ["src/components/search-results.tsx", "src/app/operador/busca/search-results.tsx"]) {
    assert.doesNotMatch(read(path), /<input[^>]*\bautoFocus\b/);
  }
});

test("responsive store dashboard values retain a spoken label when table headers are hidden", () => {
  const page = read("src/app/loja/page.tsx");
  for (const label of ["Cliente:", "Produto:", "Situação:", "Valor:", "Ação:"]) {
    assert.ok(page.includes(`screen-reader-only">${label}`), `missing accessible ${label} label`);
  }
});

test("operator queue data cells have labels independent of the visual grid header", () => {
  const page = read("src/app/operador/fila/page.tsx");
  for (const label of ["Valor da venda:", "Tempo de espera:", "Etapa:"]) {
    assert.ok(page.includes(`screen-reader-only">${label}`), `missing accessible ${label} label`);
  }
});
