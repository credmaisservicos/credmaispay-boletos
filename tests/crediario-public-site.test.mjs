import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");

test("public crediário is a native page with local registration and customer access", () => {
  const page = read("src/app/crediario-digital/page.tsx");
  assert.match(page, /<h1>/);
  assert.match(page, /href="\/cadastro-loja"/);
  assert.match(page, /href="\/cliente"/);
  assert.doesNotMatch(page, /site-crediario|redirect\(/);
  assert.doesNotMatch(read("next.config.ts"), /destination: "\/site-crediario/);
  assert.equal(existsSync(new URL("public/site-crediario/index.html", root)), false);
  assert.equal(existsSync(new URL("scripts/build-site-crediario.py", root)), false);
});
