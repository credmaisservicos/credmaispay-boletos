import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const ink = (() => {
  try { return loadTs("src/lib/signature/ink.ts"); } catch { return {}; }
})();

test("a touch without movement or visible pixels cannot be saved as a counter signature", () => {
  assert.equal(typeof ink.movedEnoughToSign, "function");
  assert.equal(ink.movedEnoughToSign({ x: 20, y: 20 }, { x: 20, y: 20 }), false);
  assert.equal(ink.movedEnoughToSign({ x: 20, y: 20 }, { x: 23, y: 20 }), true);
  assert.equal(ink.hasSignatureInk(Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0)), false);
  assert.equal(ink.hasSignatureInk(Uint8Array.of(0, 0, 0, 0, 17, 17, 17, 255)), true);
});

test("keyboard users can skip the optional handwritten signature and get an announcement", () => {
  const source = readFileSync(new URL("../src/components/store/signature-pad.tsx", import.meta.url), "utf8");
  assert.match(source, /Pular assinatura manuscrita/);
  assert.match(source, /role="status"/);
  assert.match(source, /aceite digital do contrato/);
});
