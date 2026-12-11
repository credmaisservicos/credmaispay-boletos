import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { z } from "zod";
import * as react from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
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

test("the store contract presents the offered version, annex comparison and closure in separate dialogs", async () => {
  const offerId = "204302f1-3e3e-4924-ba99-0604d154cb33";
  const acceptedId = "609e2f41-2954-4755-9d6b-d2968d6c754b";
  const query = {
    select() { return this; }, eq() { return this; }, order() { return this; },
    limit() { return this; }, in() { return this; },
    async maybeSingle() { return { data: null, error: null }; },
  };
  const responses = {
    store_terms_signing_context: { id: offerId, title: "Contrato QA", body: "Texto do contrato de teste",
      annex: "Condições vigentes de teste", version: "1.0", effective_on: "2026-12-20",
      representative_name: "Responsável QA", accepted: false, challenge_id: null, acceptance_text: "Texto de aceite de teste" },
    store_terms_upcoming_notice: { previous_version: "1.0", version: "2.0", effective_on: "2027-01-15",
      previous_body: "Cláusula anterior", upcoming_body: "Cláusula revisada",
      previous_annex: "Mensalidade de R$ 10,00", upcoming_annex: "Mensalidade de R$ 15,00" },
    store_terms_closure_context: { acceptance_id: acceptedId, requested_at: null, reviewed_at: null },
    store_terms_matrix_history: [],
  };
  const { default: Page } = loadTs("src/app/loja/contratos/page.tsx", {
    zod: { z }, "react/jsx-runtime": jsxRuntime,
    "@/components/modal-action": loadTs("src/components/modal-action.tsx", {
      react, "react/jsx-runtime": jsxRuntime, "lucide-react": { X: () => null },
    }),
    "@/components/chronicle/page-header": { SettingsHeading: ({ title }) => react.createElement("h1", null, title) },
    "@/components/operator/settings-form": { SettingsSubmitButton: ({ children }) => react.createElement("button", null, children) },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/ui/labels": { formatDay: value => value },
    "@/lib/store/context": { requireStore: async () => ({
      membership: { role: "store_admin" }, storeName: "Loja QA",
      client: { from: () => query, rpc: async name => ({ data: responses[name], error: null }) },
    }) },
    "./signing-form": { StoreTermsSigningForm: ({ offerId: id }) => react.createElement("div", { "data-offer": id }) },
  });
  const html = renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  const dialogs = [...html.matchAll(/<dialog[^>]*aria-labelledby[^>]*>.*?<\/dialog>/g)].map(match => match[0]);
  assert.ok(dialogs.some(dialog => /Comparar condições comerciais.*Mensalidade de R\$ 10,00.*Mensalidade de R\$ 15,00/.test(dialog)));
  assert.ok(dialogs.some(dialog => /Comparar contrato e anexos.*Cláusula anterior.*Cláusula revisada/.test(dialog)));
  assert.ok(dialogs.some(dialog => /Conferir antes de assinar.*Texto de aceite de teste/.test(dialog)));
  assert.ok(dialogs.some(dialog => dialog.includes("Solicitar encerramento") && dialog.includes(acceptedId)));
  assert.ok(html.includes(`data-offer="${offerId}"`));
});
