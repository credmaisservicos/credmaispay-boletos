import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("push reminder cron claims a bounded batch that fits its execution window", async () => {
  const originalDateTimeFormat = Intl.DateTimeFormat;
  Intl.DateTimeFormat = class {
    format() { return "12"; }
  };
  try {
    const calls = [];
    const admin = {
      from(table) {
        assert.equal(table, "installments");
        return { select() { return this; }, in: async (_, ids) => { calls.push({ name: "installments", ids }); return { data: [] }; } };
      },
      async rpc(name, args) {
        calls.push({ name, args });
        if (name === "claim_push_due_reminder_jobs") return {
          data: Array.from({ length: Math.min(11, args.p_limit) }, (_, i) => ({ installment_id: `installment-${i}`, cpf: "12345678901", kind: "due_today", amount_cents: 1000, store_name: "Loja" })),
          error: null,
        };
        return { data: true, error: null };
      },
    };
    const module = loadTs("src/lib/push/send.ts", {
      "server-only": {},
      "web-push": {},
      "@/lib/operator/permissions": { operatorCan: () => true },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => null },
      "@/lib/logger": { logger: { warn() {}, error() {} } },
    }, { VAPID_PUBLIC_KEY: "public", VAPID_PRIVATE_KEY: "private" });

    const result = await module.pushDueReminders(admin);
    const claim = calls.find((call) => call.name === "claim_push_due_reminder_jobs");
    assert.equal(claim?.args.p_limit, 10);
    assert.equal(calls.find((call) => call.name === "installments").ids.length, 10);
    assert.equal(calls.filter((call) => call.name === "finish_push_due_reminder").length, 10);
    assert.equal(result.claimed, 10);
  } finally {
    Intl.DateTimeFormat = originalDateTimeFormat;
  }
});
