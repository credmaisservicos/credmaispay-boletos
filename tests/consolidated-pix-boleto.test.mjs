import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const boletos = ["asaas:sandbox:pay_first", "asaas:sandbox:pay_second"];

function setup(kind, outcome) {
  const calls = [];
  const bank = {
    getBankConfig: () => ({ environment: "sandbox" }),
    cancelOpenCharge: async (_config, id) => {
      calls.push(`cancel:${id}`);
      if (id === boletos[1] && outcome === "error") throw new Error("timeout");
      return id !== boletos[1] || outcome === "ok";
    },
    createPixCharge: async () => {
      calls.push("create");
      return { id: "asaas:sandbox:pay_pix", copyPaste: "pix", expiresAt: "2026-11-28T12:00:00Z" };
    },
  };
  const logger = { warn() {}, error() {} };
  const admin = { rpc: async (name, args) => {
    calls.push(name === "reconcile_reserved_installment_boleto" ? `reconcile:${args.p_charge_id}` : name);
    if (name.startsWith("reserve_")) {
      return { data: { reservation_id: "claim", amount_cents: 4000, numbers: [1, 2], boleto_charge_ids: boletos } };
    }
    return { data: null, error: null };
  } };
  const dependencies = {
    "@/lib/bank/asaas": bank,
    "@/lib/customer/session": {
      customerRpc: async () => ({ sale_id: "sale", items: [{}, {}], numbers: [1, 2], amount_cents: 4000 }),
      sha256: value => createHash("sha256").update(value).digest("hex"),
    },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/logger": { logger },
  };
  dependencies["@/lib/bank/reserved-boletos"] = loadTs("src/lib/bank/reserved-boletos.ts", dependencies);
  const module = loadTs(`src/lib/bank/${kind}-charge.ts`, dependencies);
  return { calls, run: () => kind === "payoff" ? module.issuePayoffPix("token", "sale") : module.issueBundlePix({ token: "token", saleId: "sale" }, [1, 2]) };
}

for (const kind of ["payoff", "bundle"]) {
  test(`${kind} replaces confirmed Asaas boletos before creating one Pix`, async () => {
    const { calls, run } = setup(kind, "ok");
    assert.equal((await run()).ok, true);
    assert.deepEqual(calls.slice(1, 6), [...boletos.flatMap(id => [`cancel:${id}`, `reconcile:${id}`]), "create"]);
    assert.equal(calls.at(-1), kind === "payoff" ? "attach_customer_app_sale_payoff_charge" : "attach_reserved_installment_bundle_charge");
  });

  for (const outcome of ["error", "paid"]) {
    test(`${kind} preserves provider confirmation when a later boleto is ${outcome}`, async () => {
      const { calls, run } = setup(kind, outcome);
      assert.deepEqual(await run(), { ok: false, reason: "boleto_replacement_failed" });
      assert.deepEqual(calls.slice(1), [`cancel:${boletos[0]}`, `reconcile:${boletos[0]}`, `cancel:${boletos[1]}`, "release_sale_payment_creation"]);
    });
  }
}
