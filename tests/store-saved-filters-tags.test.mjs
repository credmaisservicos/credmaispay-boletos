import assert from "node:assert/strict";
import test from "node:test";
import { normalizeStoreSavedFilter } from "../src/lib/store/saved-filters.ts";
import { normalizeCustomerTag } from "../src/lib/store/customer-tags.ts";

test("saved store filters keep only the keys each list understands", () => {
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "filtro=acao&q=Ana&de=2026-11-01&ate=2026-11-12&min=100,00&quem=eu&ordem=valor&loja=1"),
    "filtro=acao&q=Ana&de=2026-11-01&ate=2026-11-12&min=100%2C00&quem=eu&ordem=valor&loja=1");
  assert.equal(normalizeStoreSavedFilter("clientes", "filtro=atraso&bairro=Centro&valor=500&etiqueta=  Cliente   VIP "), "filtro=atraso&bairro=Centro&valor=500&etiqueta=cliente+vip");
  // Keys of the other list, paging, the preview drawer and unknown keys are refused.
  assert.equal(normalizeStoreSavedFilter("clientes", "de=2026-11-01"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "etiqueta=vip"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "pagina=2"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "ver=00000000-0000-4000-8000-000000000001"), null);
  assert.equal(normalizeStoreSavedFilter("clientes", "q=a&q=b"), null);
  assert.equal(normalizeStoreSavedFilter("outra", "q=a"), null);
});

test("saved store filter values are checked and empty values dropped", () => {
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "de=ontem"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "min=abc"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "quem=<script>"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "quem=00000000-0000-4000-8000-000000000001"), "quem=00000000-0000-4000-8000-000000000001");
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "loja=2"), null);
  assert.equal(normalizeStoreSavedFilter("solicitacoes", "filtro=Acao!"), null);
  assert.equal(normalizeStoreSavedFilter("clientes", `q=${"x".repeat(101)}`), null);
  assert.equal(normalizeStoreSavedFilter("clientes", "q=&bairro="), "");
  assert.equal(normalizeStoreSavedFilter("clientes", "x".repeat(1001)), null);
  // The stored query never passes 300 characters (database check).
  assert.equal(normalizeStoreSavedFilter("clientes", `q=${"a".repeat(100)}&bairro=${"b".repeat(100)}&etiqueta=${"c".repeat(24)}&filtro=atraso&valor=1`).length <= 300, true);
});

test("customer tags are trimmed, lower case and 1 to 24 characters", () => {
  assert.equal(normalizeCustomerTag("  Cliente   VIP "), "cliente vip");
  assert.equal(normalizeCustomerTag("Ótica Infantil"), "ótica infantil");
  assert.equal(normalizeCustomerTag("a"), "a");
  assert.equal(normalizeCustomerTag("x".repeat(24)), "x".repeat(24));
  assert.equal(normalizeCustomerTag("x".repeat(25)), null);
  assert.equal(normalizeCustomerTag("   "), null);
  assert.equal(normalizeCustomerTag("vip\u0000"), null);
  assert.equal(normalizeCustomerTag(42), null);
});

test("store logo type comes from the file bytes", async () => {
  const { sniffStoreLogo } = await import("../src/lib/store/store-logo.ts");
  assert.deepEqual(sniffStoreLogo(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])), { mime: "image/png", ext: "png" });
  assert.deepEqual(sniffStoreLogo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), { mime: "image/jpeg", ext: "jpg" });
  assert.deepEqual(sniffStoreLogo(new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ")), { mime: "image/webp", ext: "webp" });
  assert.equal(sniffStoreLogo(new TextEncoder().encode("RIFF\u0000\u0000\u0000\u0000WAVE")), null);
  assert.equal(sniffStoreLogo(new TextEncoder().encode("<svg xmlns=")), null);
  assert.equal(sniffStoreLogo(new Uint8Array([0x25, 0x50, 0x44, 0x46])), null);
  assert.equal(sniffStoreLogo(new Uint8Array([])), null);
});
