import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function bundle(reservation) {
  const calls = [];
  const { issueBundlePix } = loadTs("src/lib/bank/bundle-charge.ts", {
    "@/lib/bank/asaas": {
      getBankConfig: () => ({}),
      createPixCharge: () => { throw new Error("An existing Pix must not create a new provider charge"); },
    },
    "@/lib/customer/session": {
      customerRpc: async (name) => {
        calls.push(name);
        return { sale_id: "qa-sale", protocol: "QA", amount_cents: 2000, items: [{}, {}], numbers: [1, 2], pix_copy_paste: "stale-quote-pix", pix_expires_at: new Date(Date.now() + 3600000).toISOString() };
      },
    },
    "@/lib/supabase/admin": {
      createSupabaseAdminClient: () => ({ rpc: async (name) => { calls.push(name); return { data: reservation, error: null }; } }),
    },
  });
  const request = () => issueBundlePix({ linkToken: "A".repeat(43) }, [1, 2]);
  return { request, calls };
}

test("a quote made before a public link pause cannot release its cached bundle Pix", async () => {
  const { calls, request } = bundle({ busy: true });
  assert.deepEqual(await request(), { ok: false, reason: "failed" });
  assert.deepEqual(calls, ["pay_link_bundle", "reserve_installment_bundle"]);
});

test("an eligible public payment uses only the current bundle code checked under the reservation lock", async () => {
  const expiresAt = new Date(Date.now() + 3600000).toISOString();
  const { calls, request } = bundle({ copyPaste: "current-qa-pix", expiresAt, amountCents: 2010, numbers: [1, 2] });
  assert.deepEqual(await request(), { ok: true, pix: { copyPaste: "current-qa-pix", expiresAt, amountCents: 2010, count: 2, numbers: [1, 2] } });
  assert.deepEqual(calls, ["pay_link_bundle", "reserve_installment_bundle"]);
});

