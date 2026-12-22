import assert from "node:assert/strict";
import test from "node:test";
import { z } from "zod";
import { loadTs } from "./_ts-module.mjs";

const queue = "/operador/repasses";
const pair = n => ({ payout_id: `879e3487-7c32-48a9-bbe2-a1946e8da07${n}`, approval_id: `8880ff52-b377-4569-aa71-5ba9ada1e87${n}` });

function action({ role = "finance", preview = false, sandbox = false, staleMfa = false, data = 2, error = null } = {}) {
  const calls = [];
  const { approveStoreAdvanceBatch } = loadTs("src/app/actions/advance-batch.ts", {
    zod: { z },
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "next/cache": { revalidatePath: path => calls.push(["refresh", path]) },
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: role },
      client: { rpc: async (method, args) => { calls.push([method, args]); return { data, error }; } },
    }) },
    "@/lib/auth/step-up": { requireFreshMfa: async (_client, path) => {
      calls.push(["mfa", path]);
      if (staleMfa) throw new Error("challenge");
    } },
    "@/lib/operator/permissions": { operatorCan: (held, needed) => held === needed || held === "admin" },
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/bank/asaas-api": { getBankConfig: () => ({ environment: sandbox ? "sandbox" : "production" }) },
  });
  return { calls, invoke(selected = [pair(1), pair(2)], confirmed = true) {
    const form = new FormData();
    for (const item of selected) form.append("aval", `${item.payout_id}:${item.approval_id}`);
    form.set("aprovar", "2");
    if (confirmed) form.set("conferido", "yes");
    return approveStoreAdvanceBatch(form);
  } };
}

test("batch sends exactly the selected original approval IDs to one atomic RPC after MFA", async () => {
  const flow = action();
  const items = [pair(2), pair(4)];
  await assert.rejects(flow.invoke(items), { message: `${queue}?aprovar=2&avales=2#a-aprovar` });
  assert.deepEqual(flow.calls, [["mfa", `${queue}?aprovar=2#a-aprovar`], ["approve_store_advance_batch", { p_items: items }], ["refresh", queue]]);
});

test("permissions, sandbox, preview, missing confirmation and malformed or excessive batches stop before MFA and RPC", async () => {
  for (const [options, selected, confirmed, message] of [
    [{ role: "analyst" }, undefined, true, "/acesso-negado"],
    [{ sandbox: true }, undefined, true, `${queue}?aprovar=2&erro=aval-lote-ambiente#a-aprovar`],
    [{ preview: true }, undefined, true, `${queue}?aprovar=2&erro=aval-lote-ambiente#a-aprovar`],
    ...[
      [undefined, false], [[], true], [[pair(1), pair(1)], true],
      [[pair(1), { ...pair(2), approval_id: pair(1).approval_id }], true],
      [Array.from({ length: 7 }, (_, i) => pair(i)), true], [[{ payout_id: pair(1).payout_id, approval_id: "invalid" }], true],
    ].map(([selected, confirmed]) => [{}, selected, confirmed, `${queue}?aprovar=2&erro=aval-lote-selecao#a-aprovar`]),
  ]) {
    const flow = action(options);
    await assert.rejects(flow.invoke(selected, confirmed), { message });
    assert.deepEqual(flow.calls, []);
  }
});

test("expired MFA stops approval and an unusable RPC acknowledgement never announces success", async () => {
  const old = action({ staleMfa: true });
  await assert.rejects(old.invoke(), { message: "challenge" });
  assert.deepEqual(old.calls, [["mfa", `${queue}?aprovar=2#a-aprovar`]]);
  for (const [options, reason] of [[{ error: { code: "P0J18" } }, "alterado"], [{ error: { code: "28000" } }, "mfa"], [{ data: 1 }, "falha"], [{ data: null, error: { code: "XX000" } }, "falha"]]) {
    const failed = action(options);
    await assert.rejects(failed.invoke(), { message: `${queue}?aprovar=2&erro=aval-lote-${reason}#a-aprovar` });
    assert.deepEqual(failed.calls.map(([operation]) => operation), ["mfa", "approve_store_advance_batch"]);
  }
});

test("the queue reviews only its current page and displays the exact masked details before submission", async () => {
  const selection = pair(2);
  const amount_cents = 9599;
  const advance = { id: selection.payout_id, store_id: "qa-store", store_name: "Unidade fictícia", amount_cents, gross_cents: 10099, commission_cents: 500, payout_method: "pix", created_at: "2026-11-27T10:00:00Z" };
  const review = { ...selection, store_id: advance.store_id, store_name: advance.store_name, amount_cents, payout_method: "pix", masked_destination: "••••0916" };
  const jsx = (type, props) => ({ type, props });
  const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree?.props ? [tree, ...nodes(tree.props.children)] : [];
  const label = tree => Array.isArray(tree) ? tree.map(label).join("") : tree?.props ? label(tree.props.children) : String(tree ?? "");
  for (const mode of ["enabled", "preview", "sandbox"]) {
    const reviews = [];
    const { default: Page } = loadTs("src/app/operador/repasses/page.tsx", {
      "react/jsx-runtime": { jsx, jsxs: jsx },
      "@/lib/operator/context": { requireOperator: async () => ({ user: { id: "qa-operator" }, membership: { operator_role: "finance" }, client: { rpc: async (name, args) => {
        if (name === "review_store_advance_batch") { reviews.push(args); return { data: [review], error: null }; }
        return { data: [], error: null };
      }, from: () => ({ select: () => ({ eq: () => ({ gte: () => ({ lt: async () => ({ data: [], error: null }) }) }) }) }) } }) },
      "@/lib/operator/permissions": { operatorCan: () => true },
      "@/lib/preview/client": { isPreviewMode: async () => mode === "preview" },
      "@/lib/bank/asaas-api": { getBankConfig: () => ({ environment: mode === "sandbox" ? "sandbox" : "production" }) },
      "@/lib/supabase/admin": { createSupabaseAdminClient: () => null },
      "@/lib/queries/operator-stores": { loadOperatorStoreOptions: async () => ({ data: [], error: null }) },
      "@/lib/operator/payouts": {
        ADVANCE_PAGE: 6, OPERATOR_PAYOUT_FILTERS: [], readOperatorPayoutFilters: () => ({ filter: { key: "pendentes" } }),
        loadOperatorPayoutPage: async () => ({ rows: [], error: null, count: 0, page: 1 }),
        loadAdvanceQueue: async () => ({ rows: [advance], count: 7, page: 2, amount_cents, oldest_at: null, error: null }),
        loadAdvanceDestinations: async () => new Map(),
      },
      "@/lib/ui/labels": { PAYOUT_STATUS: {}, formatCents: String, formatDateTime: String, todayInBrazil: () => "2026-12-22" },
      "@/app/actions/advance-batch": { approveStoreAdvanceBatch: "approve-batch" },
    });
    const tree = nodes(await Page({ searchParams: Promise.resolve({ aprovar: "2" }) }));
    const dialog = tree.find(node => node.type?.name === "BatchAdvanceReview");
    if (mode !== "enabled") { assert.deepEqual(reviews, []); assert.equal(dialog, undefined); continue; }
    assert.deepEqual(reviews, [{ p_payout_ids: [selection.payout_id] }]);
    const form = dialog.type(dialog.props).props.children;
    assert.equal(form.props.action, "approve-batch");
    const checkbox = nodes(form).find(node => node.props.name === "aval");
    assert.equal(checkbox.props.checked, undefined);
    assert.equal(checkbox.props.value, `${selection.payout_id}:${selection.approval_id}`);
    assert.match(label(form), /Unidade fictícia.*Líquido 9599 · Chave Pix ••••0916/s);
    assert.ok(nodes(form).find(node => node.props.name === "conferido" && node.props.required));
  }
});
