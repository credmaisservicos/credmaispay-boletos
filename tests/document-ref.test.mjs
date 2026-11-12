import assert from "node:assert/strict";
import test from "node:test";
import { cpfHref, documentTerm, openDocument, sealDocument, sealedParams, sealQuery, searchTerm } from "../src/lib/security/document-ref.mjs";
import { isValidCnpj } from "../src/lib/validation/cnpj.ts";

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
  assert.equal(sealQuery("/operador/caixa", "q=52998224725"), null);
  assert.deepEqual(searchTerm({ q: " Joana ", ref: "forged" }), { term: "Joana", ref: "" });
});

test("the alphanumeric CNPJ counts as a document only with valid check digits", () => {
  assert.equal(documentTerm("12.ABC.345/01DE-35"), "12ABC34501DE35");
  assert.equal(documentTerm(" 12abc34501de35 "), "12ABC34501DE35");
  for (const text of ["12ABC34501DE36", "12ABC34501DE3", "12ABC34501DEAB", "ABCDEFGHIJKL12", "Joana Silva 12", "CMP-2026-0001"]) assert.equal(documentTerm(text), null);
  // Same rule as the form validator, on every check digit pair of one base.
  for (let check = 0; check < 100; check++) {
    const cnpj = `12ABC34501DE${String(check).padStart(2, "0")}`;
    assert.equal(documentTerm(cnpj) !== null, isValidCnpj(cnpj), cnpj);
  }
  const token = sealDocument("12ABC34501DE35", { secret, now });
  assert.equal(openDocument(token, { secret, now }), "12ABC34501DE35");
  const sealed = new URLSearchParams(sealQuery("/loja/fichas", "q=12.ABC.345%2F01DE-35"));
  assert.ok(!sealed.has("q"));
  assert.equal(openDocument(sealed.get("ref")), "12ABC34501DE35");
});

test("the remaining search pages and the operator store file seal a typed document", () => {
  for (const path of ["/operador/fila", "/operador/solicitacoes", "/operador/vendas", "/operador/pre-aprovados", "/operador/pendencias", "/loja/solicitacoes", "/loja/fichas", "/operador/lojas/11111111-1111-4111-8111-111111111111"]) {
    const sealed = new URLSearchParams(sealQuery(path, "q=529.982.247-25&filtro=x"));
    assert.equal(openDocument(sealed.get("ref")), "52998224725", path);
    assert.equal(sealed.get("filtro"), "x", path);
    assert.ok(!sealed.has("q"), path);
  }
  for (const path of ["/operador/lojas/nova", "/operador/lojas/11111111-1111-4111-8111-111111111111/cadastro", "/operador/lojas"]) assert.equal(sealedParams(path), null, path);
});
