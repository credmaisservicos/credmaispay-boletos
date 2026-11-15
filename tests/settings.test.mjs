import assert from "node:assert/strict";
import test from "node:test";
import { findSettings, SETTINGS_SECTIONS } from "../src/app/operador/configuracoes/sections.ts";

test("settings search ignores accents, matches keywords, and keeps every option", () => {
  assert.deepEqual(findSettings("cobranca").map(({ slug }) => slug), ["cobranca", "descontos", "ofertas"]);
  assert.deepEqual(findSettings("WhatsApp").map(({ slug }) => slug), ["integracoes"]);
  assert.equal(findSettings("").length, SETTINGS_SECTIONS.length);
  assert.deepEqual(findSettings("termo-inexistente"), []);
});
