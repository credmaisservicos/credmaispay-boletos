import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const ID = "00000000-0000-4000-8000-000000000101";
const EXPIRY = "2026-11-30";

function setup({ credit = true, count = 1 } = {}) {
  const calls = [];
  const actions = loadTs("src/app/actions/credit-lists.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: url => { throw Object.assign(new Error(url), { url }); } },
    "zod": { z },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "operator", operator_role: "analyst" }, client: {
      async rpc(...args) { calls.push(args); return { data: count, error: null }; },
    } }) },
    "@/lib/operator/permissions": { operatorCan: () => credit },
  });
  return { actions, calls };
}

function form(value = `${ID}:${EXPIRY}`) {
  const data = new FormData();
  data.append("selection", value);
  data.append("selection", value);
  data.set("return_to", "/operador/pre-aprovados?filtro=expiring");
  return data;
}

test("bulk extensions and revocations send a single atomic command with the reviewed expiry", async () => {
  for (const [action, operation, outcome] of [["extendPreapprovals", "extend", "prorrogado"], ["revokePreapprovals", "revoke", "revogado"]]) {
    const { actions, calls } = setup();
    await assert.rejects(actions[action](form()), error => error.url === `/operador/pre-aprovados?filtro=expiring&preaprovado=${outcome}&n=1`);
    assert.deepEqual(calls, [["operator_change_preapproval_batch", { p_ids: [ID], p_validities: [EXPIRY], p_operation: operation }]]);
  }
});

test("bulk actions reject invalid dates and non-credit callers and report stale selections accurately", async () => {
  const { actions, calls } = setup({ count: 0 });
  await assert.rejects(actions.extendPreapprovals(form(`${ID}:2026-02-31`)), error => error.url.endsWith("erro=selecao"));
  assert.deepEqual(calls, []);
  await assert.rejects(actions.extendPreapprovals(form()), error => error.url.endsWith("erro=preaprovado"));
  const forbidden = setup({ credit: false });
  await assert.rejects(forbidden.actions.revokePreapprovals(form()), error => error.url === "/acesso-negado");
  assert.deepEqual(forbidden.calls, []);
});
