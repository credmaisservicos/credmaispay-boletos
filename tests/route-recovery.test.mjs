import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("layout failures and unit navigation have recovery on the same route", () => {
  assert.match(source("app/global-error.tsx"), /<html lang="pt-BR">\s*<body>\s*<PublicRouteError retry=\{retry\}/);
  assert.match(source("app/unidades/error.tsx"), /retry=\{retry\} homeHref="\/loja"/);
  const rua = source("app/rua/layout.tsx");
  assert.match(rua, /<PendingFeedback\s*\/>/);
  assert.match(rua, /href="#conteudo" className="skip-link"/);
  assert.match(rua, /<main id="conteudo"[^>]*tabIndex=\{-1\}/);
});

test("touch filters and search fields share the minimum target size", () => {
  assert.match(source("styles/tokens.css"), /--hit: 44px/);
  const controls = source("styles/action-controls.css");
  const coarse = controls.slice(controls.indexOf("@media (pointer: coarse)"));
  assert.match(coarse, /\.filter-chip.*[\s\S]*min-height: var\(--hit\)/);
  assert.match(coarse, /\.page-content[^\n]+select[^\n]+min-height: var\(--hit\)/);
});

test("field borders have at least 3:1 contrast against the theme surfaces", () => {
  const css = source("styles/tokens.css");
  const luminance = (hex) => hex.match(/.{2}/g).reduce((sum, byte, index) => {
    const color = Number.parseInt(byte, 16) / 255;
    return sum + [0.2126, 0.7152, 0.0722][index] * (color <= 0.04045 ? color / 12.92 : ((color + 0.055) / 1.055) ** 2.4);
  }, 0);

  const themes = css.split("}").filter((block) => block.includes("--canvas:"));
  assert.equal(themes.length, 3);
  for (const theme of themes) {
    const border = luminance(theme.match(/--line-strong: #([a-f\d]{6})/)?.[1] ?? "");
    for (const [, background] of theme.matchAll(/--(?:canvas|surface|surface-soft): #([a-f\d]{6})/g)) {
      const opposite = luminance(background);
      assert.ok((Math.max(border, opposite) + 0.05) / (Math.min(border, opposite) + 0.05) >= 3);
    }
  }
  assert.match(source("styles/skin.css"), /select, textarea\) \{ border-color: var\(--line-strong\)/);
});
