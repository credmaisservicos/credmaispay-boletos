import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("global search does not open the mobile keyboard automatically", () => {
  for (const path of ["src/components/search-results.tsx", "src/app/operador/busca/search-results.tsx"]) {
    assert.doesNotMatch(read(path), /<input[^>]*\bautoFocus\b/);
  }
});

test("header search reserves a token-sized input and places the focus ring around the form", () => {
  const css = read("src/styles/mono.css");
  assert.ok(/\.topbar \.topbar-search\s*\{[^}]*height:\s*auto;[^}]*min-height:\s*var\(--hit,\s*var\(--control-height\)\)/.test(css));
  assert.ok(/\.topbar \.topbar-search > input\[type="search"\]\s*\{[^}]*min-width:\s*var\(--hit,\s*var\(--control-height\)\)[^}]*min-height:\s*var\(--hit,\s*var\(--control-height\)\)/.test(css));
  assert.ok(/\.topbar \.topbar-search:focus-within\s*\{[^}]*outline:\s*2px solid var\(--ink\)[^}]*outline-offset:\s*2px/.test(css));
});

test("responsive store dashboard has native desktop headers and labelled mobile card values", () => {
  const page = read("src/app/loja/page.tsx");
  assert.match(page, /<DataTable[^>]*scrollClassName="bento-recent-table"/);
  assert.match(page, /<th scope="col">Cliente<\/th>/);
  assert.match(page, /<th scope="col"><span className="screen-reader-only">Ação<\/span><\/th>/);
  assert.match(page, /<ol className="bento-recent-cards" role="list" aria-labelledby="store-recent-applications">/);
  assert.match(page, /aria-label=\{`Abrir solicitação \$\{row.protocol\} de \$\{name\}`\}/);
  for (const label of ["Produto", "Situação", "Valor"]) {
    assert.ok(page.includes(`<dt className="screen-reader-only">${label}</dt>`), `missing accessible mobile ${label} label`);
  }
});

test("operator queue data cells have labels independent of the visual grid header", () => {
  const page = read("src/app/operador/fila/page.tsx");
  for (const label of ["Valor da venda:", "Tempo de espera:", "Etapa:"]) {
    assert.ok(page.includes(`screen-reader-only">${label}`), `missing accessible ${label} label`);
  }
});
