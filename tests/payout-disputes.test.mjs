import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import * as queryText from "../src/lib/ui/search-params.mjs";
import { loadTs } from "./_ts-module.mjs";

const payout = "00f532c9-e13b-4843-9a48-ad141c4cb87c";
const ticket = "66eda57b-f7a8-4142-a77a-4dbebff928b0";
const states = loadTs("src/lib/support-form-state.ts", {
  "@/lib/ui/search-params.mjs": queryText,
  "@/lib/store/list-filters": loadTs("src/lib/store/list-filters.ts"),
});

function setup({ canReadPayouts = true, created = true, uploadResult = "1", inspectResult = { ext: "pdf" } } = {}) {
  const calls = [];
  const { openPayoutDispute } = loadTs("src/app/actions/operations.ts", {
    zod: { z },
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: path => { throw new Error(path); }, unstable_rethrow: () => {} },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { role: "store_staff", active: true, store_id: "unit-qa" },
      client: { rpc: async (name, args) => { calls.push([name, args]); return { data: { id: ticket, created } }; } },
    }) },
    "@/lib/store/permissions": { storeCan: (_member, capability) => capability !== "repasses_ler" || canReadPayouts },
    "@/lib/support-form-state": states,
    "@/lib/ui/money": loadTs("src/lib/ui/money.ts"),
    "@/lib/attachment-file.mjs": { inspectUpload: async () => inspectResult },
    "@/lib/support-attachments": {
      MAX_OPENING_ATTACHMENT_BYTES: 5 * 1024 * 1024,
      addSupportAttachment: async (_client, id, file) => { calls.push(["upload", id, file.name]); return uploadResult; },
    },
  });
  const form = new FormData();
  form.set("payout_id", payout);
  form.set("body", "O valor creditado diverge do extrato");
  form.set("expected_value", "1.234,56");
  form.set("file", new File(["%PDF-1 synthetic"], "comprovante-qa.pdf", { type: "application/pdf" }));
  return { calls, form, run: () => openPayoutDispute({}, form) };
}

test("opening a payout dispute records the exact cents and uploads only through its private conversation", async () => {
  const app = setup();
  await assert.rejects(app.run(), new RegExp(`/loja/suporte/${ticket}\\?aberto=1.*anexo=1`));
  assert.deepEqual(app.calls, [["open_payout_dispute", { p_payout_id: payout, p_reason: "O valor creditado diverge do extrato", p_expected_cents: 123456 }],
    ["upload", ticket, "comprovante-qa.pdf"]]);
});

test("a duplicate navigates to its existing conversation and storage failure leaves the saved case usable", async () => {
  const duplicate = setup({ created: false });
  await assert.rejects(duplicate.run(), new RegExp(`/loja/suporte/${ticket}\\?existente=1`));
  assert.equal(duplicate.calls.some(([name]) => name === "upload"), false);

  const failed = setup({ uploadResult: "erro" });
  await assert.rejects(failed.run(), new RegExp(`/loja/suporte/${ticket}\\?aberto=1.*anexo=erro`));
  assert.equal(failed.calls.filter(([name]) => name === "open_payout_dispute").length, 1);
});

test("scope, money, and file preflight are checked before opening the case", async () => {
  const denied = setup({ canReadPayouts: false });
  await assert.rejects(denied.run(), /\/acesso-negado/);
  assert.deepEqual(denied.calls, []);
  const invalidMoney = setup();
  invalidMoney.form.set("expected_value", "-100");
  const state = await invalidMoney.run();
  assert.equal(state.values.expected_value, "-100");
  assert.deepEqual(invalidMoney.calls, []);
  const invalidFile = setup({ inspectResult: { error: "tipo" } });
  assert.match((await invalidFile.run()).message, /PDF, JPG ou PNG/);
  assert.deepEqual(invalidFile.calls, []);
});
