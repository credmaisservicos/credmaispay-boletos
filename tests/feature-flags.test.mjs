import assert from "node:assert/strict";
import test from "node:test";
import * as zod from "zod";
import { loadTs } from "./_ts-module.mjs";

const unit = "61000000-0000-4000-8000-000000000001";

test("the store helper uses the caller's unit and accepts only an explicit enabled result", async () => {
  const { isEnabled } = loadTs("src/lib/store/feature-flags.ts", { "server-only": {}, react: { cache: fn => fn } });
  const client = { rpc: async (name, args) => {
    assert.equal(name, "store_feature_enabled");
    assert.deepEqual(args, { p_key: "qa_flag", p_store: unit });
    return { data: true, error: null };
  } };
  assert.equal(await isEnabled(client, "qa_flag", unit), true);
  for (const response of [{ data: "true" }, { data: true, error: { code: "42501" } }, { data: false }]) {
    assert.equal(await isEnabled({ rpc: async () => response }, "qa_flag", unit), false);
  }
  assert.equal(await isEnabled({ rpc: async () => { throw Error("offline"); } }, "qa_flag", unit), false);
});

function changeFixture(result) {
  const calls = [];
  const back = "/operador/configuracoes/funcoes-em-teste";
  const client = { rpc: async (name, args) => { calls.push([name, args]); return result; } };
  const { saveFeatureFlag } = loadTs("src/app/actions/feature-flags.ts", {
    zod,
    "next/cache": { revalidatePath: path => calls.push(["revalidate", path]) },
    "next/navigation": { redirect: url => { throw Error(url); } },
    "@/lib/operator/context": { requireOperatorPermission: async capability => { calls.push(["permission", capability]); return { client }; } },
    "@/lib/auth/step-up": { requireFreshMfa: async (_client, href) => calls.push(["mfa", href]) },
  });
  return { back, calls, update: (state = "pilot", stores = [unit]) => {
    const form = new FormData();
    form.set("key", "qa_flag");
    form.set("state", state);
    form.set("revision", "4");
    stores.forEach(store => form.append("store", store));
    return saveFeatureFlag(form);
  } };
}

test("only administrators with fresh MFA can change allowlists through the server action", async () => {
  const fixture = changeFixture({ data: true, error: null });
  await assert.rejects(() => fixture.update(), /salvo=1/);
  assert.deepEqual(fixture.calls, [
    ["permission", "admin"], ["mfa", `${fixture.back}?funcao=qa_flag`],
    ["operator_set_feature_flag", { p_key: "qa_flag", p_state: "pilot", p_store_ids: [unit], p_expected_revision: 4 }],
    ["revalidate", fixture.back],
  ]);
});

test("pilot requires a unit list, stale saves are explained and global changes ignore submitted units", async () => {
  const fixture = changeFixture({ data: null, error: { code: "P4092" } });
  await assert.rejects(() => fixture.update("pilot", []), /erro=unidades/);
  assert.deepEqual(fixture.calls, [["permission", "admin"]]);
  await assert.rejects(() => fixture.update("off", [unit]), /erro=alterada/);
  assert.deepEqual(fixture.calls.at(-1), ["operator_set_feature_flag", { p_key: "qa_flag", p_state: "off", p_store_ids: [], p_expected_revision: 4 }]);
});
