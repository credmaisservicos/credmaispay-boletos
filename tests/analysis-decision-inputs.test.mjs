import assert from "node:assert/strict";
import test from "node:test";
import { parseMoneyCents, percentToBps } from "../src/lib/ui/money.ts";

// The decision form now shows Brazilian amounts ("4.000,00") and percents ("11,99"); the same parsers read them back.
test("decision inputs in Brazilian format parse to the same cents and basis points", () => {
  const moneyInput = (cents) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
  for (const cents of [0, 1, 99, 400000, 249000, 123456789]) assert.equal(parseMoneyCents(moneyInput(cents)), cents);
  assert.equal(percentToBps("11,99"), 1199);
  assert.equal(percentToBps("11.99"), 1199);
  assert.ok(Number.isNaN(percentToBps("100,01")));
});
