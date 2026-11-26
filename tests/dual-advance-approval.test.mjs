import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

test("the advance action confirms finance access and makes the second approval visible", async () => {
  const paths = new Map([
    ["awaiting_second", "?antecipacao=aguardando"],
    ["own_request", "?erro=aprovar-propria"],
    ["changed", "?erro=antecipacao-alterada"],
    ["approved", "?antecipacao=aprovada"],
  ]);
  for (const [state, suffix] of paths) {
    const calls = [];
    const { approveStoreAdvance } = loadTs("src/app/actions/payments.ts", {
      zod: { z },
      "next/cache": { revalidatePath() {} },
      "next/navigation": { redirect: path => { throw Error(path); } },
      "@/lib/auth/access": { getAccessContext: async () => ({
        membership: { active: true, role: "operator", operator_role: "finance" },
        client: { rpc: async () => { calls.push("approve"); return { data: state, error: null }; } },
      }) },
      "@/lib/operator/permissions": { operatorCan: (role, operation) => role === "finance" && operation === "finance" },
      "@/lib/auth/step-up": { requireFreshMfa: async () => { calls.push("mfa"); } },
    });
    const data = new FormData();
    data.set("payout_id", "756fdc46-b161-4503-ab22-a321a034c1d9");
    await assert.rejects(approveStoreAdvance(data), error => error.message === `/operador/repasses${suffix}`);
    assert.deepEqual(calls, ["mfa", "approve"]);
  }
});
