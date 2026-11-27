import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const id = "00f532c9-e13b-4843-9a48-ad141c4cb87c";

test("only a matching, fresh provider check reaches confirmation", async () => {
  const calls = [];
  let matched = false;
  const { verifyStorePixChange } = loadTs("src/lib/bank/store-pix-change.ts", {
    zod: { z },
    "./store-signup-pix": { verifyExternalSignupPixOwner: async (...args) => {
      assert.deepEqual(args, ["conta-qa@example.invalid", "EMAIL", ["52998224725"]]);
      return matched;
    } },
  });
  const client = { rpc: async (name, args) => {
    calls.push([name, args]);
    return { data: name === "read_store_pix_change_verification"
      ? { type: "EMAIL", key: "conta-qa@example.invalid", document: "52998224725", proof: "b".repeat(64) }
      : true };
  } };

  assert.equal(await verifyStorePixChange(client, id), false);
  assert.deepEqual(calls.map(([name]) => name), ["read_store_pix_change_verification"]);
  matched = true;
  assert.equal(await verifyStorePixChange(client, id), true);
  assert.deepEqual(calls.at(-1), ["confirm_store_pix_change_verification", { p_id: id, p_proof: "b".repeat(64) }]);
});

test("sends separate masked notices and keeps ambiguous provider outcomes visible", async () => {
  const sent = [];
  const completed = [];
  const claimed = new Map();
  const { deliverStorePixChangeNotices } = loadTs("src/lib/bank/store-pix-change.ts", {
    zod: { z },
    "@/lib/messages/delivery": { sendCustomerMessageDelivery: async message => {
      sent.push(message);
      if (message.phone) throw new Error("provider acknowledgement unavailable");
      return { email: "accepted", whatsapp: "skipped" };
    } },
  }, { STORE_HOST: "loja.example.invalid" });

  const client = { rpc: async (name, args) => {
    if (name === "finish_store_pix_change_notice") {
      completed.push(args);
      return { data: true };
    }
    const { p_channel: channel, p_claim: token } = args;
    if (claimed.has(channel)) return { data: null };
    claimed.set(channel, token);
    return { data: {
      channel, recipient: channel === "email" ? "responsavel-qa@example.invalid" : "11900000000",
      store_name: "Loja QA", key_type: "EMAIL", key_mask: "••••alid",
    } };
  } };
  await deliverStorePixChangeNotices(client, id);
  await deliverStorePixChangeNotices(client, id);

  assert.equal(sent.length, 2);
  for (const message of sent) {
    assert.notEqual(Boolean(message.email), Boolean(message.phone));
    assert.match(message.emailText, /••••alid/);
    assert.match(message.emailText, /24 horas/);
    assert.match(message.emailText, /https:\/\/loja\.example\.invalid\/loja\/repasses\/conta/);
  }
  assert.deepEqual(completed.map(({ p_channel, p_outcome, p_claim }) => [p_channel, p_outcome, p_claim === claimed.get(p_channel)]).sort(),
    [["email", "accepted", true], ["whatsapp", "unknown", true]]);
});

test("finance actions always step up before the service client or any approval RPC", async () => {
  const steps = [];
  const { reviewStorePixChange } = loadTs("src/app/actions/store-pix-change.ts", {
    zod: { z },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "finance" },
      client: { rpc: async () => { steps.push("rpc"); } },
    }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/auth/step-up": { requireFreshMfa: async () => { steps.push("step-up"); throw new Error("fresh MFA required"); } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => { steps.push("service"); } },
  });
  for (const mode of ["review", "notices", "activate"]) {
    const form = new FormData();
    form.set("id", id);
    form.set("mode", mode);
    form.set("confirm", "yes");
    await assert.rejects(reviewStorePixChange(form), /fresh MFA required/);
  }
  assert.deepEqual(steps, ["step-up", "step-up", "step-up"]);
});

test("the first approval stops before delivery and only the second schedules notices", async () => {
  const steps = [];
  let state = "awaiting_review";
  let next = "awaiting_second";
  const { reviewStorePixChange } = loadTs("src/app/actions/store-pix-change.ts", {
    zod: { z },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "finance" },
      client: { rpc: async name => {
        steps.push(name);
        return { data: name === "store_pix_change_review" ? { status: state, external: true } : next };
      } },
    }) },
    "@/lib/operator/permissions": { operatorCan: () => true },
    "@/lib/auth/step-up": { requireFreshMfa: async () => {} },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({}) },
    "@/lib/bank/store-pix-change": {
      verifyStorePixChange: async () => { steps.push("verify"); return true; },
      deliverStorePixChangeNotices: async () => { steps.push("notices"); },
    },
  });

  const form = new FormData();
  form.set("id", id);
  form.set("mode", "review");
  form.set("confirm", "yes");
  await assert.rejects(reviewStorePixChange(form), /resultado=awaiting_second$/);
  assert.deepEqual(steps.splice(0), ["store_pix_change_review", "verify", "approve_store_pix_change"]);
  state = "awaiting_second";
  next = "notices_pending";
  await assert.rejects(reviewStorePixChange(form), /resultado=notices_pending$/);
  assert.deepEqual(steps.splice(0), ["store_pix_change_review", "verify", "approve_store_pix_change", "notices"]);
  form.set("mode", "activate");
  state = "contest_period";
  await assert.rejects(reviewStorePixChange(form), /resultado=contest_period$/);
  assert.deepEqual(steps, ["store_pix_change_review"]);
});
