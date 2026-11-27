import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import { loadTs } from "./_ts-module.mjs";
import { ACTIVE_UNIT_COOKIE, parseUnitId } from "../src/lib/store/active-unit.mjs";

const MATRIX = "11111111-1111-4111-8111-111111111111";
const BRANCH = "22222222-2222-4222-8222-222222222222";
const NOTICE = `/unidades/antecipacao-enviada?unidade=${BRANCH}`;

test("a store tariff notice shows the effective date and the changed amounts", () => {
  const { notificationText, notificationHref } = loadTs("src/lib/ui/notifications.ts");
  const event = { event_type: "fee.tariff_scheduled", application_id: null, href: null, details: {
    store: "Unidade QA", effective_on: "2027-01-31", commission_from: 500, commission_to: 600,
    monthly_from: 12900, monthly_to: 14200, setup_from: 9990, setup_to: 9990,
  } };
  const text = notificationText(event, "store");
  assert.match(text, /Unidade QA.*31\/01\/2027.*5,00% para 6,00%.*129,00.*142,00/);
  assert.doesNotMatch(text, /Adesão/);
  assert.equal(notificationHref(event, "store"), "/loja/mensalidade");
});

test("opening an advance notification selects the authorized branch instead of the current matrix", async () => {
  let row = { store_id: BRANCH, role: "store_staff", staff_profile: "caixa" };
  const cookies = [];
  const calls = [];
  const { selectUnitForNavigation } = loadTs("src/app/actions/units.ts", {
    "next/headers": { cookies: async () => ({ set: (...args) => cookies.push(args) }) },
    "next/cache": { revalidatePath() {} },
    "@/lib/auth/access": { getAccessContext: async () => ({ membership: { active: true, role: "store_admin", store_id: MATRIX } }) },
    "@/lib/store/daily-cash": { cashDay: value => value },
    "@/lib/store/active-unit.mjs": { ACTIVE_UNIT_COOKIE, parseUnitId },
    "@/lib/store/permissions": loadTs("src/lib/store/permissions.ts"),
    "@/lib/supabase/server": { createSupabaseServerClient: async ({ unit }) => {
      calls.push(unit);
      return { rpc: async () => ({ data: [row] }) };
    } },
  });
  const form = new FormData();
  form.set("unit_id", BRANCH);
  form.set("destination", "antecipacoes-enviadas");
  assert.deepEqual(await selectUnitForNavigation(form), { href: "/loja/repasses?filtro=concluidos#extrato", unitId: BRANCH });
  assert.deepEqual(calls, [BRANCH]);
  assert.deepEqual(cookies[0].slice(0, 2), [ACTIVE_UNIT_COOKIE, BRANCH]);

  row = { ...row, staff_permissions: { repasses_ler: false } };
  assert.deepEqual(await selectUnitForNavigation(form), { href: "/unidades?erro=acesso" });
  row = { ...row, store_id: MATRIX, role: "store_admin" };
  assert.deepEqual(await selectUnitForNavigation(form), { href: "/unidades?erro=acesso" });
  assert.equal(cookies.length, 1);
});

test("advance push only reaches staff entitled to view the branch's advance history", async () => {
  const filterCalls = [];
  const sent = [];
  const tableRows = {
    user_memberships: [{ user_id: "manager", role: "store_admin" },
      { user_id: "seller", role: "store_staff", staff_profile: "vendedor" },
      { user_id: "cashier", role: "store_staff", staff_profile: "caixa" },
      { user_id: "blocked", role: "store_staff", staff_profile: "caixa", staff_permissions: { repasses_ler: false } }],
    push_subscriptions: [{ id: "subscription", endpoint: "https://push.example.invalid", p256dh: "fake", auth: "fake" }],
  };
  const chain = table => new Proxy({}, { get: (_, key) => key === "then"
    ? resolve => resolve({ data: tableRows[table] })
    : (...args) => { filterCalls.push([table, key, ...args]); return chain(table); } });
  const admin = { from: chain, rpc: async (name, args) => {
    if (name === "claim_payout_notices") return { data: [{ store_id: BRANCH, amount_cents: 1000, payout_count: 1 }] };
    assert.equal(name, "store_notification_recipients");
    assert.deepEqual(args, { p_store_id: BRANCH, p_kind: "payout_completed", p_channel: "push", p_user_ids: ["manager", "cashier"] });
    return { data: args.p_user_ids };
  } };
  const { pushPayoutNotices } = loadTs("src/lib/push/send.ts", {
    "web-push": { default: { sendNotification: async (_, payload) => sent.push(JSON.parse(payload)) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/store/permissions": loadTs("src/lib/store/permissions.ts"),
  }, { VAPID_PUBLIC_KEY: "fake", VAPID_PRIVATE_KEY: "fake" });

  assert.equal(await pushPayoutNotices(admin), 1);
  assert.deepEqual(filterCalls.find(call => call[0] === "push_subscriptions" && call[1] === "in"),
    ["push_subscriptions", "in", "user_id", ["manager", "cashier"]]);
  assert.ok(filterCalls.some(call => call[0] === "push_subscriptions" && call[1] === "eq" && call[2] === "store_id" && call[3] === BRANCH));
  assert.equal(sent[0].url, NOTICE);
});

test("opening an advance notice preserves the tab where another unit was in use", async () => {
  const handlers = {};
  const opened = [];
  const origin = "https://store.example.invalid";
  runInNewContext(readFileSync(new URL("../public/painel-sw.js", import.meta.url), "utf8"), {
    URL, self: { location: { origin }, addEventListener: (type, handler) => { handlers[type] = handler; }, clients: {
      openWindow: async target => opened.push(target),
      matchAll: () => assert.fail("a unit notification must not navigate another tab"),
    } },
  });
  let completion;
  handlers.notificationclick({ notification: { data: { url: NOTICE }, close() {} }, waitUntil: value => { completion = value; } });
  await completion;
  assert.deepEqual(opened, [`${origin}${NOTICE}`]);
});
