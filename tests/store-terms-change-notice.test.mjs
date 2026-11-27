import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

test("the worker sends the reviewed version and real annex changes to only the claimed channel", async () => {
  const context = { version: "2.0", effective_on: "2027-01-15", notice_days: 30, before_version: "1.0", company: "Credora QA",
    store_name: "Loja QA", store_legal_name: "Loja QA Ltda.", representative_name: "Responsável QA",
    template: readFileSync(new URL("../docs/contratos/lojas/11-aviso-alteracao.md", import.meta.url), "utf8"),
    before_annex: "| Mensalidade | R$ 10,00 |\n| Comissão | 5% |", after_annex: "| Mensalidade | R$ 15,00 |\n| Comissão | 5% |" };
  const offer = "204302f1-3e3e-4924-ba99-0604d154cb33";
  const jobs = [
    { offer_id: offer, channel: "email", recipient: "recipient@example.invalid", context },
    { offer_id: offer, channel: "whatsapp", recipient: "11999999999", context },
  ];
  const delivered = [], finishes = [];
  const { deliverStoreTermsChangeNotice } = loadTs("src/lib/contracts/store-terms-change-notice.ts", {
    zod: { z }, "./store-terms": loadTs("src/lib/contracts/store-terms.ts"),
    "@/lib/messages/delivery": { sendCustomerMessageDelivery: async request => {
      delivered.push(request);
      return request.email ? { email: "accepted", whatsapp: "skipped" } : { email: "skipped", whatsapp: "unknown" };
    } },
  }, { STORE_HOST: "example.invalid" });
  const admin = { async rpc(name, args) {
    if (name === "claim_store_terms_change_notice") return { data: jobs.shift() ?? null, error: null };
    assert.equal(name, "finish_store_terms_change_notice");
    finishes.push(args);
    return { data: true, error: null };
  } };
  assert.equal(await deliverStoreTermsChangeNotice(admin), "unknown");
  assert.deepEqual(finishes.map(item => [item.p_offer, item.p_channel, item.p_outcome]), [
    [offer, "email", "accepted"], [offer, "whatsapp", "unknown"],
  ]);
  assert.equal(delivered[0].email, "recipient@example.invalid");
  assert.equal(delivered[0].phone, undefined);
  assert.match(delivered[0].emailText, /1\.0.*Mensalidade: R\$ 10,00/);
  assert.match(delivered[0].emailText, /2\.0.*Mensalidade: R\$ 15,00/);
  assert.doesNotMatch(delivered[0].emailText, /Comissão/);
  assert.equal(delivered[1].phone, "11999999999");
  assert.equal(delivered[1].email, undefined);
  assert.match(delivered[1].whatsappText, /15\/01\/2027/);
  assert.match(delivered[1].whatsappText, /https:\/\/example\.invalid\/loja\/contratos#alteracao-contratual/);
});
