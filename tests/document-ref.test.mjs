import assert from "node:assert/strict";
import test from "node:test";
import { cpfHref, openDocument, sealDocument } from "../src/lib/security/document-ref.mjs";

const secret = "test-secret", now = Date.parse("2026-11-12T12:00:00Z");

test("a sealed CPF opens back and hides the digits", () => {
  const token = sealDocument("52998224725", { secret, now });
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  assert.ok(!token.includes("52998224725"));
  assert.equal(openDocument(token, { secret, now }), "52998224725");
  assert.equal(openDocument(sealDocument("12345678000195", { secret, now }), { secret, now }), "12345678000195");
});

test("the reference expires", () => {
  const token = sealDocument("52998224725", { secret, now, ttl: 60 });
  assert.equal(openDocument(token, { secret, now: now + 59_000 }), "52998224725");
  assert.equal(openDocument(token, { secret, now: now + 60_000 }), null);
});

test("a tampered, foreign or malformed reference is refused", () => {
  const token = sealDocument("52998224725", { secret, now });
  for (const index of [0, 20, token.length - 3]) {
    const flipped = token.slice(0, index) + (token[index] === "A" ? "B" : "A") + token.slice(index + 1);
    assert.equal(openDocument(flipped, { secret, now }), null);
  }
  assert.equal(openDocument(token, { secret: "other-secret", now }), null);
  for (const bad of [undefined, "", "52998224725", "x".repeat(60), `${token}!`]) assert.equal(openDocument(bad, { secret, now }), null);
});

test("only document-shaped values are sealed", () => {
  for (const bad of ["12", "abc", "529.982.247-25", "1".repeat(15), null]) assert.equal(sealDocument(bad, { secret, now }), null);
});

test("operator links never carry the CPF", () => {
  const href = cpfHref("529.982.247-25", "#notas");
  assert.match(href, /^\/operador\/cpf\/r\/[A-Za-z0-9_-]+#notas$/);
  assert.ok(!href.includes("52998224725"));
  assert.equal(openDocument(href.slice("/operador/cpf/r/".length, -"#notas".length)), "52998224725");
});
