import assert from "node:assert/strict";
import test from "node:test";
import { cpfHref, documentTerm, openDocument, sealDocument, sealQuery, searchTerm } from "../src/lib/security/document-ref.mjs";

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

test("only a full CPF or CNPJ typed in a search counts as a document", () => {
  assert.equal(documentTerm("529.982.247-25"), "52998224725");
  assert.equal(documentTerm(" 52998224725 "), "52998224725");
  assert.equal(documentTerm("12.345.678/0001-95"), "12345678000195");
  for (const text of ["Joana", "Joana 52998224725", "5299822472", "529982247251", "CMP-2026-0001", "", null, ["52998224725"]]) assert.equal(documentTerm(text), null);
});

test("a search query moves the document into a sealed reference and keeps the other filters", () => {
  const sealed = sealQuery("/operador/atendimentos", "q=529.982.247-25&filtro=todos");
  assert.ok(sealed && !sealed.includes("52998224725") && !sealed.includes("q="));
  const params = new URLSearchParams(sealed);
  assert.equal(params.get("filtro"), "todos");
  assert.equal(openDocument(params.get("ref")), "52998224725");
  assert.deepEqual(searchTerm(Object.fromEntries(params)), { term: "52998224725", ref: params.get("ref") });
  // Each page has its own parameter; plain text and unknown pages stay as they are.
  assert.equal(openDocument(new URLSearchParams(sealQuery("/operador/lgpd", "cpf=52998224725&filtro=todos")).get("ref")), "52998224725");
  assert.equal(openDocument(new URLSearchParams(sealQuery("/operador/clientes", "ver=52998224725")).get("ver")), "52998224725");
  assert.equal(sealQuery("/operador/atendimentos", "q=Joana"), null);
  assert.equal(sealQuery("/operador/fila", "q=52998224725"), null);
  assert.deepEqual(searchTerm({ q: " Joana ", ref: "forged" }), { term: "Joana", ref: "" });
});
