import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const preferences = loadTs("src/lib/customer/contact-preferences.ts");
const cnpj = loadTs("src/lib/validation/cnpj.ts");
const { collectionNoticeContact } = loadTs("src/lib/messages/collection-contact.ts", {
  "@/lib/customer/contact-preferences": preferences,
  "@/lib/validation/cnpj": cnpj,
}, { APP_URL: "https://crediario.example.invalid" });

test("collection notices keep SAC and a fixed authenticated preference link without D16 evidence", async () => {
  const client = { rpc: async () => ({ data: { support_email: "sac@example.invalid" }, error: null }) };
  const contact = await collectionNoticeContact(client);
  assert.equal(contact.credor, "");
  assert.match(contact.footer, /Atendimento \(SAC\).*sac@example\.invalid/);
  assert.match(contact.footer, /https:\/\/crediario\.example\.invalid\/cliente\?preferencias=1/);
  assert.doesNotMatch(contact.footer, /CNPJ/);
});

test("a validated creditor gets the configured name and formatted CNPJ, while incomplete identification is dropped", async () => {
  const get = (data) => collectionNoticeContact({ rpc: async () => ({ data, error: null }) });
  const complete = await get({ creditor: "Credora de QA", cnpj: "12ABC34501DE35" });
  assert.equal(complete.credor, "Credora de QA");
  assert.equal(complete.cnpj, "12.ABC.345/01DE-35");
  assert.match(complete.footer, /Credor Credora de QA · CNPJ 12\.ABC\.345\/01DE-35/);
  const incomplete = await get({ creditor: "Cadastro incompleto", cnpj: "1234" });
  assert.equal(incomplete.credor, "");
  assert.doesNotMatch(incomplete.footer, /Cadastro incompleto/);
});
