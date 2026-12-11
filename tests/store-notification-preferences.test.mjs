import assert from "node:assert/strict";
import test from "node:test";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const store = "20000000-0000-4000-9000-000000000001";
const target = { area: "store", storeId: store, noticeKind: "credit_approved", userIds: ["allowed", "paused"], title: "Aviso QA", body: "Sintético", url: "/loja" };

function pushTest(filtered) {
  const calls = [];
  const payloads = [];
  const admin = {
    rpc: async (name, args) => { calls.push([name, args]); return filtered; },
    from: name => {
      calls.push([name]);
      const chain = new Proxy({}, { get: (_, key) => key === "then"
        ? resolve => resolve({ data: [{ id: "subscription", endpoint: "https://push.example.invalid", p256dh: "fake", auth: "fake" }] })
        : (...args) => { calls.push([key, ...args]); return chain; } });
      return chain;
    },
  };
  const { sendPush } = loadTs("src/lib/push/send.ts", {
    "web-push": { default: { sendNotification: async (_, json) => payloads.push(JSON.parse(json)) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/logger": { logger: { warn() {} } },
  }, { VAPID_PUBLIC_KEY: "fake", VAPID_PRIVATE_KEY: "fake" });
  return { sendPush, calls, payloads };
}

test("store push uses the event and unit filter before reading devices", async () => {
  const { sendPush, calls, payloads } = pushTest({ data: ["allowed"] });
  assert.equal((await sendPush(target)).sent, 1);
  assert.deepEqual(calls[0], ["store_notification_recipients", { p_store_id: store, p_kind: "credit_approved", p_channel: "push", p_user_ids: ["allowed", "paused"] }]);
  assert.ok(calls.some(([operation, key, value]) => operation === "in" && key === "user_id" && value.join() === "allowed"));
  assert.equal(payloads.length, 1);
});

test("store push does not look up devices when everyone paused it or the preference lookup failed", async () => {
  for (const filtered of [{ data: [] }, { error: { code: "UNAVAILABLE" } }]) {
    const { sendPush, calls, payloads } = pushTest(filtered);
    assert.equal((await sendPush(target)).sent, 0);
    assert.equal(calls.length, 1);
    assert.deepEqual(payloads, []);
  }
});

test("customer push uses the original CPF filter and no store preferences", async () => {
  const { sendPush, calls } = pushTest({ error: { code: "UNAVAILABLE" } });
  assert.equal((await sendPush({ area: "customer", customerCpf: "00000000191", title: "Aviso QA", body: "Sintético", url: "/cliente" })).sent, 1);
  assert.deepEqual(calls[0], ["push_subscriptions"]);
  assert.ok(calls.some(([op, key, value]) => op === "eq" && key === "customer_cpf" && value === "00000000191"));
});

test("settings action updates the signed-in unit and rejects stale, forbidden and preview submissions", async () => {
  const calls = [];
  let role = "store_admin";
  let preview = false;
  const permissions = loadTs("src/lib/store/permissions.ts");
  const { saveStoreNotificationPreference } = loadTs("src/app/loja/notificacoes/preferencias/actions.ts", {
    "next/navigation": { redirect: path => { throw new Error(path); } },
    "@/lib/preview/client": { isPreviewMode: async () => preview },
    "@/lib/store/context": { requireStore: async allowBlocked => {
      assert.equal(allowBlocked, true);
      return { storeId: store, membership: { role }, client: { rpc: async (...args) => { calls.push(args); return { data: true }; } } };
    } },
    "@/lib/store/notification-preferences": loadTs("src/lib/store/notification-preferences.ts", { "@/lib/store/permissions": permissions }),
  });
  const form = new FormData();
  for (const [key, value] of Object.entries({ unidade: store, tipo: "setup_block_warning", canal: "email", ativar: "nao" })) form.set(key, value);
  await assert.rejects(saveStoreNotificationPreference(form), /preferencias\?salvo=1$/);
  assert.deepEqual(calls, [["set_store_notification_preference", { p_expected_store_id: store, p_kind: "setup_block_warning", p_channel: "email", p_enabled: false }]]);
  form.set("unidade", "another-unit");
  await assert.rejects(saveStoreNotificationPreference(form), /preferencias\?erro=1$/);
  form.set("unidade", store);
  role = "store_staff";
  await assert.rejects(saveStoreNotificationPreference(form), /preferencias\?erro=1$/);
  role = "store_admin";
  form.set("canal", "whatsapp");
  await assert.rejects(saveStoreNotificationPreference(form), /preferencias\?erro=1$/);
  preview = true;
  await assert.rejects(saveStoreNotificationPreference(form), /preferencias$/);
  assert.equal(calls.length, 1);
});

test("settings render per-channel controls and suppress actions when preferences cannot be read", async () => {
  let failure = false;
  const permissions = loadTs("src/lib/store/permissions.ts");
  const { default: Page } = loadTs("src/app/loja/notificacoes/preferencias/page.tsx", {
    "@/components/chronicle/page-header": loadTs("src/components/chronicle/page-header.tsx", { "react/jsx-runtime": jsxRuntime }),
    "react/jsx-runtime": jsxRuntime,
    "next/link": { default: "a" },
    "./actions": { saveStoreNotificationPreference: () => {} },
    "@/components/ui": { ErrorNote: ({ children }) => jsxRuntime.jsx("aside", { children }) },
    "@/lib/push/send": { vapidPublicKey: () => null },
    "@/components/pending-submit": { PendingSubmit: ({ children, className, disabled }) => jsxRuntime.jsx("button", { children, className, disabled }) },
    "@/lib/preview/client": { isPreviewMode: async () => false },
    "@/lib/store/context": { requireStore: async () => ({ storeId: store, storeName: "Unidade QA", membership: { role: "store_admin" }, client: {
      rpc: async name => {
        assert.equal(name, "store_notification_preferences");
        return failure ? { error: { code: "XX000" } } : { data: [{ kind: "setup_block_warning", channel: "email" }] };
      },
    } }) },
    "@/lib/store/notification-preferences": loadTs("src/lib/store/notification-preferences.ts", { "@/lib/store/permissions": permissions }),
  });
  const render = async () => renderToStaticMarkup(await Page({ searchParams: Promise.resolve({}) }));
  const html = await render();
  assert.match(html, /Unidade QA.*Pausar push.*Lembrete de bloqueio.*Pausar push.*Ativar e-mail.*Resumo mensal.*Pausar e-mail/);
  assert.match(html, /WhatsApp ainda não estão disponíveis/);
  assert.match(html, /Push neste aparelho/);
  assert.doesNotMatch(html, /href="\/loja\/conta"/);
  failure = true;
  const unavailable = await render();
  assert.match(unavailable, /Não foi possível carregar suas preferências/);
  assert.doesNotMatch(unavailable, /<form/);
});
