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

test("the shared scale is defined once and applied to real CSS", () => {
  const tokens = read("src/styles/tokens.css");
  const globals = read("src/app/globals.css");
  for (let step = 1; step <= 12; step++) {
    assert.ok(tokens.includes(`--space-${step}: ${step * 4}px;`), `space step ${step}`);
  }
  for (const [name, value] of [
    ["radius-small", "8px"], ["radius-control", "12px"], ["radius-card", "20px"], ["radius-pill", "999px"],
    ["text-compact", "12px"], ["text-display", "32px"], ["motion-fast", "150ms"], ["motion-drawer", "220ms"],
  ]) {
    assert.ok(tokens.includes(`--${name}: ${value};`), `token ${name}`);
    assert.ok(globals.includes(`var(--${name})`), `CSS use of ${name}`);
  }
  for (const [alias, token] of [
    ["spacing-panel-card", "space-6"], ["radius-panel-control", "radius-control"],
    ["text-panel-compact", "text-compact"], ["ease-panel", "motion-ease"],
  ]) assert.ok(globals.includes(`--${alias}: var(--${token});`), `Tailwind alias ${alias}`);
});

test("responsive tokens retain the current control, upload and keyboard-hint cutoffs", () => {
  const tokens = read("src/styles/tokens.css");
  const globals = read("src/app/globals.css");
  assert.ok(/@media \(max-width: 560px\)\s*\{\s*:root\s*\{\s*--upload-mode-columns: 1fr/.test(tokens));
  assert.ok(/@media \(max-width: 850px\)\s*\{\s*:root\s*\{\s*--control-height: var\(--space-12\)/.test(tokens));
  assert.ok(/@media \(max-width: 1100px\)\s*\{\s*:root\s*\{\s*--topbar-shortcut-display: none/.test(tokens));
  assert.ok(/\.upload-mode \{[^}]*grid-template-columns: var\(--upload-mode-columns\)/.test(globals));
  assert.ok(/\.topbar-search kbd \{[^}]*display: var\(--topbar-shortcut-display\)/.test(globals));
  assert.ok(/@media \(max-width: 1100px\)\s*\{\s*\.font-steps \{ display: none;/.test(globals));
  assert.ok(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*transition-duration: \.01ms !important/.test(globals));
});
