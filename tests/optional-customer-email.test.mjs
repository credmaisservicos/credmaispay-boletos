import assert from "node:assert/strict";
import test from "node:test";
import * as emails from "../src/lib/customer/email.ts";
import { loadTs } from "./_ts-module.mjs";

test("legacy cleanup matches only the generated spelling and CPF stored on the same row", () => {
  const cpf = "00000000000";
  assert.equal(emails.isLegacyImportedCustomerEmail(cpf, "sem-email+00000000000@cliente.invalid"), true);
  for (const email of [null, "SEM-EMAIL+00000000000@cliente.invalid", "sem-email+11111111111@cliente.invalid",
    "sem-email+00000000000@cliente.invalid ", "sem-email+00000000000@example.test", "contato@cliente.invalid"]) {
    assert.equal(emails.isLegacyImportedCustomerEmail(cpf, email), false);
  }
  assert.equal(emails.isLegacyImportedCustomerEmail("x", "sem-email+x@cliente.invalid"), false);
});

test("the customer sender skips reserved and absent email and keeps WhatsApp and valid mail available", async () => {
  const sent = [];
  const { sendCustomerMessageDelivery } = loadTs("src/lib/messages/delivery.ts", {
    "@/lib/customer/email": emails,
    "@/lib/whatsapp/evolution": { toWhatsAppNumber: value => value, sendTextWithFallback: async () => "accepted" },
    "@/lib/email/layout": { emailFromText: () => "<p>QA</p>" },
    fetch: async (_url, request) => { sent.push(JSON.parse(request.body).to); return { ok: true }; },
  }, { RESEND_API_KEY: "synthetic-test", RESEND_FROM_EMAIL: "app@example.test" });
  const message = { phone: "11990000000", whatsappText: "QA", emailText: "QA", emailSubject: "QA", idempotencyKey: "synthetic-test" };
  for (const email of [null, "", "sem-email+00000000000@Cliente.INVALID", "fake email", "qa@cliente.invalid "]) {
    assert.deepEqual(await sendCustomerMessageDelivery({ ...message, email }), { email: "skipped", whatsapp: "accepted" });
  }
  assert.deepEqual(sent, []);
  assert.deepEqual(await sendCustomerMessageDelivery({ ...message, email: " qa@example.test " }), { email: "accepted", whatsapp: "accepted" });
  assert.deepEqual(sent, [["qa@example.test"]]);
});
