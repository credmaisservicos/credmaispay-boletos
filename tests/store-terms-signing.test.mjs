import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const { storeTermsCodeHash } = loadTs("src/lib/contracts/store-terms-signing.ts");

test("OTP verification is bound to the challenge and to the delivery channel", () => {
  const base = storeTermsCodeHash("synthetic-key", "challenge-a", "phone", "123456");
  assert.match(base, /^[a-f0-9]{64}$/);
  assert.notEqual(base, storeTermsCodeHash("synthetic-key", "challenge-a", "email", "123456"));
  assert.notEqual(base, storeTermsCodeHash("synthetic-key", "challenge-b", "phone", "123456"));
  assert.notEqual(base, storeTermsCodeHash("different-key", "challenge-a", "phone", "123456"));
});

test("signing sends distinct codes only to the contacts returned by the database", async () => {
  const offer = "c9812b68-53e5-4ea8-aed9-7339f5369921";
  const actor = "4551fc15-9ffb-4ccc-b447-937707716619";
  const provider = [];
  const { requestStoreTermsCodes } = loadTs("src/app/actions/store-terms-signing.ts", {
    zod: { z },
    "@/lib/auth/access": { requireRole: async () => ({ user: { id: actor }, client: { rpc: async () => ({
      data: { id: offer, accepted: false, challenge_id: null }, error: null,
    }) } }) },
    "@/lib/contracts/store-terms-signing": { storeTermsCodeHash },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/messages/welcome": { sendCustomerMessage: async message => {
      provider.push(message);
      return { whatsapp: Boolean(message.phone), email: Boolean(message.email) };
    } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => {
      assert.equal(name, "begin_store_terms_signing");
      assert.equal(args.p_offer, offer);
      assert.equal(args.p_actor, actor);
      assert.match(args.p_phone_hash, /^[a-f0-9]{64}$/);
      assert.match(args.p_email_hash, /^[a-f0-9]{64}$/);
      return { data: { id: args.p_id, phone: "11999999999", email: "responsavel@example.invalid" }, error: null };
    } }) },
  }, { CRON_SECRET: "synthetic-key" });
  const form = new FormData();
  form.set("offer", offer);
  form.set("authority", "yes");
  form.set("email", "terceiro@example.invalid");
  const result = await requestStoreTermsCodes({}, form);
  assert.equal(result.success, true);
  assert.equal(provider.length, 2);
  const phone = provider.find(message => message.phone);
  const email = provider.find(message => message.email);
  assert.equal(phone.phone, "11999999999");
  assert.equal(email.email, "responsavel@example.invalid");
  assert.equal(phone.email, undefined);
  assert.equal(email.phone, undefined);
  assert.notEqual(phone.whatsappText.match(/\d{6}/)?.[0], email.emailCode);
  assert.doesNotMatch(result.message, /\d{6}/);
});

test("consulting signing status clears an expired challenge without sending other codes", async () => {
  const offer = "c9812b68-53e5-4ea8-aed9-7339f5369921";
  let challenge = "4551fc15-9ffb-4ccc-b447-937707716619";
  let privilegedReads = 0;
  const { requestStoreTermsCodes } = loadTs("src/app/actions/store-terms-signing.ts", {
    zod: { z },
    "@/lib/auth/access": { requireRole: async roles => {
      assert.deepEqual(roles, ["store_admin"]);
      return { client: { rpc: async name => {
        assert.equal(name, "store_terms_signing_context");
        return { data: { id: offer, accepted: false, challenge_id: challenge }, error: null };
      } } };
    } },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { privilegedReads++; return null; } },
  });
  const form = new FormData();
  form.set("offer", offer);
  form.set("intent", "status");
  assert.equal((await requestStoreTermsCodes({}, form)).challenge, challenge);
  challenge = null;
  const next = await requestStoreTermsCodes({}, form);
  assert.equal(next.success, true);
  assert.equal(next.challenge, null);
  assert.equal(privilegedReads, 0);
  form.delete("intent");
  assert.match((await requestStoreTermsCodes({}, form)).message, /declaração/);
  form.set("authority", "yes");
  const failed = await requestStoreTermsCodes(next, form);
  assert.match(failed.message, /indisponível/);
  assert.equal(failed.challenge, null);
  form.set("offer", "incorrect-offer");
  form.set("intent", "status");
  assert.match((await requestStoreTermsCodes({}, form)).message, /indisponível/);
});
