import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";
import * as customerEmail from "../src/lib/customer/email.ts";

let providerOutcome = "timeout";
let providerAccepted = false;
let providerSendCount = 0;
let senderConfig = { managed: false, instance_names: [] };
const evolution = loadTs("src/lib/whatsapp/evolution.ts", {
  "server-only": {},
  "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async () => ({ data: senderConfig, error: null }) }) },
  fetch: async (url) => {
    const path = String(url);
    if (path.includes("/instance/fetchInstances")) {
      return new Response(JSON.stringify([{ instance: { instanceName: "qa", owner: "5511999999999:2@s.whatsapp.net", apikey: "provider-secret" } }]), { status: 200 });
    }
    if (path.includes("/instance/connectionState/")) {
      return new Response(JSON.stringify({ instance: { state: "open" } }), { status: 200 });
    }
    if (path.includes("/message/sendText/")) {
      providerSendCount++;
      if (providerOutcome === "timeout") {
        providerAccepted = true;
        throw new TypeError("timeout after provider acceptance");
      }
      return new Response(JSON.stringify({ message: "rejected" }), { status: 422 });
    }
    throw new Error("unexpected Evolution request");
  },
}, {
  EVOLUTION_API_URL: "https://evolution.invalid",
  EVOLUTION_API_KEY: "test-key",
  EVOLUTION_INSTANCE: "qa",
});
const delivery = loadTs("src/lib/messages/delivery.ts", {
  "server-only": {},
  "@/lib/customer/email": customerEmail,
  "@/lib/email/layout": { emailFromText: () => "<p>cobrança</p>" },
  "@/lib/whatsapp/evolution": evolution,
});
const welcome = loadTs("src/lib/messages/welcome.ts", {
  "server-only": {},
  "@/lib/logger": {},
  "@/lib/messages/templates": {},
  "@/lib/messages/delivery": delivery,
});

const saleId = "00000000-0000-4000-8000-000000000001";

test("an intentionally empty managed sender list does not restore the legacy environment instance", async () => {
  senderConfig = { managed: true, instance_names: [] };
  evolution.invalidateEvolutionSenderCache();
  assert.deepEqual(await evolution.getEvolutionConfigs(), []);
  senderConfig = { managed: false, instance_names: [] };
  evolution.invalidateEvolutionSenderCache();
});

test("connected number lookup returns the owner phone without provider credentials", async () => {
  const number = await evolution.getEvolutionInstanceNumber({ baseUrl: "https://evolution.invalid", apiKey: "test-key", instance: "qa" });
  assert.equal(number, "5511999999999");
});

function collectionAction(queueError = false) {
  const calls = [];
  const reserved = new Set();
  const rows = {
    sales: { id: saleId, application_id: "app-1", store_id: "store-1", status: "active" },
    applications: { protocol: "QA-1", customer_id: "customer-1" },
    installments: [{ installment_number: 1, due_on: "2020-01-01", amount_cents: 10000, boleto_url: null, digitable_line: null }],
    stores: { name: "Loja QA" },
    customers: { full_name: "Cliente QA", phone: "11999999999", email: null, cpf: "12345678901" },
    contact_optouts: [],
  };
  const client = {
    from(table) {
      const query = {
        select() { return query; },
        eq() { return query; },
        not() { return query; },
        is() { return query; },
        lt() { return query; },
        maybeSingle() { return Promise.resolve({ data: rows[table] ?? null }); },
        order() { return Promise.resolve({ data: rows[table] ?? [] }); },
        then(resolve, reject) { return Promise.resolve({ data: rows[table] ?? [] }).then(resolve, reject); },
      };
      return query;
    },
    async rpc(name, args) {
      if (name === "collection_policy_calendar") return { data: { late_fee_bps: 200, late_interest_monthly_bps: 100, holidays: [] }, error: null };
      calls.push({ name, args });
      if (name === "collection_queue_today" && queueError) return { data: null, error: { code: "offline" } };
      if (name === "claim_collection_send") {
        const claimed = args.p_channels.filter((channel) => !reserved.has(channel));
        claimed.forEach((channel) => reserved.add(channel));
        return { data: claimed, error: null };
      }
      if (name === "release_collection_send") args.p_channels.forEach((channel) => reserved.delete(channel));
      return { data: null, error: null };
    },
  };
  const action = loadTs("src/app/actions/collection-send.ts", {
    "next/cache": { revalidatePath() {} },
    "next/navigation": { redirect(path) { throw new Error(`redirect:${path}`); } },
    zod: { z: { uuid: () => ({ safeParse: (value) => ({ success: value === saleId, data: value }) }) } },
    "@/lib/auth/access": { getAccessContext: async () => ({ client, membership: { active: true, role: "operator", operator_role: "admin" } }) },
    "@/lib/billing/late-charges": { effectiveDueOn: (day) => day, lateChargesCents: () => 0, readCollectionPolicy: () => ({}) },
    "@/lib/messages/delivery": delivery,
    "@/lib/messages/collection-contact": { collectionNoticeContact: async () => ({ footer: "Preferências no app" }) },
    "@/lib/messages/welcome": welcome,
    "@/lib/operator/permissions": { operatorCan: () => true },
  });
  return {
    calls,
    sendBatch: (returnTo, channels = ["whatsapp"]) => action.sendCollectionToAll({
      get: (key) => key === "return_to" ? returnTo : null,
      getAll: (key) => key === "channel" ? channels : [],
    }),
    send: () => action.sendCollectionNow({
      get: (key) => key === "sale_id" ? saleId : key === "return_to" ? "/operador/cobranca-hoje" : null,
      getAll: (key) => key === "channel" ? ["whatsapp"] : [],
    }),
  };
}

async function sendWithinCollectionHours(send) {
  const original = Intl.DateTimeFormat;
  Intl.DateTimeFormat = class extends original {
    constructor(locale, options) { super(locale, options); this.locale = locale; this.options = options; }
    format(date) {
      if (this.locale === "en-CA") return "2026-11-22";
      if (this.options?.hour === "numeric") return "12";
      return super.format(date);
    }
  };
  try {
    await assert.rejects(send(), /^Error: redirect:/);
  } finally {
    Intl.DateTimeFormat = original;
  }
}

test("a WhatsApp timeout after acceptance keeps the claim and blocks a duplicate retry", async () => {
  providerOutcome = "timeout";
  providerAccepted = false;
  providerSendCount = 0;
  evolution.invalidateEvolutionSenderCache();
  const action = collectionAction();
  await sendWithinCollectionHours(action.send);
  assert.equal(providerAccepted, true);
  assert.equal(action.calls.some((call) => call.name === "release_collection_send"), false);
  await sendWithinCollectionHours(action.send);
  assert.equal(providerSendCount, 1);
});

test("a definitive WhatsApp rejection releases the collection claim for retry", async () => {
  providerOutcome = "rejected";
  providerAccepted = false;
  providerSendCount = 0;
  evolution.invalidateEvolutionSenderCache();
  const action = collectionAction();
  await sendWithinCollectionHours(action.send);
  await sendWithinCollectionHours(action.send);
  assert.deepEqual(action.calls.find((call) => call.name === "release_collection_send")?.args, {
    p_sale_id: saleId,
    p_channels: ["whatsapp"],
  });
  assert.equal(providerSendCount, 2);
});

test("batch collection keeps the visible filters while loading the full daily queue", async () => {
  const { sendBatch, calls } = collectionAction();
  const path = "/operador/cobranca-hoje?razao=nunca&loja=Loja+QA&q=Maria+Silva*";
  await assert.rejects(sendBatch(path), (error) =>
    error.message === "redirect:" + path + "&cobranca=lote&enviadas=0&total=0");
  assert.deepEqual(calls.map(({ name }) => name), ["collection_queue_today"]);

  await assert.rejects(sendBatch(path, []), (error) =>
    error.message === "redirect:" + path + "&cobranca=erro");
  await assert.rejects(sendBatch("https://example.invalid/operador/cobranca-hoje", []), (error) =>
    error.message === "redirect:/operador/cobranca-hoje?cobranca=erro");
});

test("batch collection reports an unavailable queue instead of claiming zero sends", async () => {
  const { sendBatch } = collectionAction(true);
  await assert.rejects(sendBatch("/operador/cobranca-hoje"), (error) =>
    error.message === "redirect:/operador/cobranca-hoje?cobranca=falhou&motivo=indisponivel");
});
