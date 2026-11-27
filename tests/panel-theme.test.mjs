import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("the root declares the font that the layout actually loads", () => {
  const layout = read("src/app/layout.tsx");
  const tokens = read("src/styles/tokens.css");
  const styles = [read("src/app/globals.css"), read("src/styles/mono.css"), read("src/styles/skin.css")];
  assert.match(layout, /variable:\s*"--font-manrope"/);
  assert.match(layout, /import "@\/styles\/tokens.css"/);
  assert.match(tokens, /--font-ui:\s*var\(--font-manrope, -apple-system\)/);
  styles.forEach(css => assert.doesNotMatch(css, /--font-ui:/));
});

test("dark and contrast palettes override the bento palette at the root and inside both shells", () => {
  const globals = read("src/app/globals.css");
  const tokens = read("src/styles/tokens.css");
  for (const theme of ["dark", "contrast"]) {
    assert.ok(!globals.includes(`html[data-theme="${theme}"] {`));
    assert.ok(tokens.includes(`html[data-theme="${theme}"]:root :is(.store-shell, .operator-shell)`));
  }
  const contrast = tokens.split('html[data-theme="contrast"]:root')[2].split("}")[0];
  assert.match(contrast, /--canvas:\s*#ffffff;.*--surface:\s*#ffffff;/);
  assert.match(contrast, /--panel-canvas:\s*var\(--canvas\);/);
  assert.match(contrast, /--line:\s*#000000;.*--line-strong:\s*#000000;/);
  assert.match(contrast, /--ink:\s*#000000;/);
  assert.match(contrast, /--brand:\s*#0033cc;.*--on-brand:\s*#ffffff;/);
});
