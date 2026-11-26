import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

test("a store with overdue fees can cancel its application", async () => {
  const calls = [];
  const { cancelApplication } = loadTs("src/app/actions/cancellations.ts", {
    zod: { z },
    "next/cache": { revalidatePath: () => undefined },
    "next/navigation": { redirect: (path) => { throw new Error(path); } },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "store_admin" },
      client: { rpc: async (name) => { calls.push(name); return { data: true, error: null }; } },
    }) },
    "@/lib/bank/sale-cancellation": {},
    "@/lib/operator/permissions": {},
    "@/lib/store/permissions": { storeCan: () => true },
  });
  const id = "a10deec6-a7e6-440d-8c7b-524ba8f97614";
  const form = new FormData();
  form.set("application_id", id);
  form.set("reason", "Cliente desistiu");
  form.set("confirm", "yes");
  await assert.rejects(cancelApplication(form), { message: `/loja/solicitacoes/${id}?cancelado=1` });
  assert.deepEqual(calls, ["cancel_application"]);
});
