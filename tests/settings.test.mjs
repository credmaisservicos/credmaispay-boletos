import assert from "node:assert/strict";
import test from "node:test";
import { findSettings, SETTINGS_SECTIONS } from "../src/app/operador/configuracoes/sections.ts";
import { readSource } from "./_source.mjs";

test("settings search ignores accents, matches keywords, and keeps every option", () => {
  assert.deepEqual(findSettings("cobranca").map(({ slug }) => slug), ["cobranca", "descontos", "ofertas"]);
  assert.deepEqual(findSettings("WhatsApp").map(({ slug }) => slug), ["integracoes"]);
  assert.equal(findSettings("").length, SETTINGS_SECTIONS.length);
  assert.deepEqual(findSettings("termo-inexistente"), []);
});

test("settings shows category links without requiring expansion", () => {
  const source = readSource(new URL("../src/app/operador/configuracoes/page.tsx", import.meta.url));
  const directory = readSource(new URL("../src/app/operador/configuracoes/settings-directory.tsx", import.meta.url));
  assert.match(source, /SettingsDirectory/);
  assert.match(directory, /a2-settings-grid/);
  assert.match(directory, /<Link key=\{section\.slug\}/);
  assert.doesNotMatch(source + directory, /<details/);
});
