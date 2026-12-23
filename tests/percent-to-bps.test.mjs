import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const { percentToBps } = loadTs("src/lib/ui/money.ts");

test("percent text becomes integer basis points with up to two decimals", () => {
  for (const [text, bps] of [["0", 0], ["12", 1200], ["12,5", 1250], ["12.50", 1250], [" 3,25 ", 325], ["100", 10000], ["100,00", 10000]]) {
    assert.equal(percentToBps(text), bps, text);
  }
});

test("invalid text and values above the ceiling are rejected", () => {
  for (const text of ["", "abc", "-1", "1,234", "1.2.3", "100,01", "150", "1000"]) assert.ok(Number.isNaN(percentToBps(text)), text);
  assert.equal(percentToBps("150", Number.POSITIVE_INFINITY), 15000);
  assert.equal(percentToBps("999,99", Number.POSITIVE_INFINITY), 99999);
});
