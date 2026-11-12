import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(path) {
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("module", "exports", js)(module, module.exports);
  return module.exports;
}

const { quickTime } = load("../src/lib/operator/quick-times.ts");
// Brazil is UTC-3 all year: 09:00 BRT is 12:00Z.
test("quick times land on Brazil hours", () => {
  const thursdayMorning = new Date("2026-11-12T13:00:00Z"); // Thu 10:00 BRT
  assert.equal(quickTime("1h", thursdayMorning).toISOString(), "2026-11-12T14:00:00.000Z");
  assert.equal(quickTime("tarde", thursdayMorning).toISOString(), "2026-11-12T21:00:00.000Z");
  assert.equal(quickTime("amanha", thursdayMorning).toISOString(), "2026-11-13T12:00:00.000Z");
  assert.equal(quickTime("segunda", thursdayMorning).toISOString(), "2026-11-16T12:00:00.000Z");
});
test("evening and Monday edge cases", () => {
  const thursdayNight = new Date("2026-11-13T01:30:00Z"); // Thu 22:30 BRT
  assert.equal(quickTime("tarde", thursdayNight).toISOString(), "2026-11-13T12:00:00.000Z");
  const monday = new Date("2026-11-16T13:00:00Z"); // Mon 10:00 BRT → next Monday
  assert.equal(quickTime("segunda", monday).toISOString(), "2026-11-23T12:00:00.000Z");
});
