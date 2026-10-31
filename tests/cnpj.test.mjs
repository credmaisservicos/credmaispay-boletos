import assert from "node:assert/strict";
import test from "node:test";
import { isValidCnpj } from "../src/lib/validation/cnpj.ts";

test("accepts a valid CNPJ with or without punctuation", () => {
  assert.equal(isValidCnpj("11.222.333/0001-81"), true);
  assert.equal(isValidCnpj("11222333000181"), true);
});

test("rejects repeated digits, incomplete values, and bad check digits", () => {
  assert.equal(isValidCnpj("00.000.000/0000-00"), false);
  assert.equal(isValidCnpj("11.222.333/0001-80"), false);
  assert.equal(isValidCnpj("123"), false);
});
