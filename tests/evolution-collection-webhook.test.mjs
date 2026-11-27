import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
const secret = "Synthetic_Inbound_Secret_000000000000000";
const env = { EVOLUTION_INBOUND_ENABLED: "1", EVOLUTION_INBOUND_TOKEN: secret, EVOLUTION_INBOUND_INSTANCES: "qa-a" };
const now = 1795738000;

function setup({ enabled = true, outcome = "recorded" } = {}) {
  const calls = [];
  const parser = loadTs("src/lib/whatsapp/collection-inbound.ts", { zod: require("zod") }, enabled ? env : {});
  const route = loadTs("src/app/api/webhooks/evolution/route.ts", {
    "next/server": { NextResponse: Response },
    "@/lib/http/bounded-body": loadTs("src/lib/http/bounded-body.ts"),
    "@/lib/security/secret": loadTs("src/lib/security/secret.ts"),
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => {
      calls.push("admin");
      return { rpc: async (name, args) => { calls.push({ name, args }); return { data: outcome, error: null }; } };
    } },
    "@/lib/whatsapp/collection-inbound": parser,
  });
  const payload = { event: "messages.upsert", instance: "qa-a", apikey: "separate-unused", data: {
    key: { fromMe: false, remoteJid: "5511980007000@s.whatsapp.net", id: "incoming-id" },
    messageTimestamp: now,
    message: { extendedTextMessage: { text: "Quero conversar sobre a parcela", contextInfo: { stanzaId: "outgoing-id" } } },
  } };
  const post = (body = payload, authorization = `Bearer ${secret}`) => route.POST(new Request("https://example.invalid/api/webhooks/evolution", {
    method: "POST", headers: { "content-type": "application/json", ...(authorization ? { authorization } : {}) }, body: JSON.stringify(body),
  }));
  return { calls, payload, post };
}

test("webhook remains disabled by default, and payload apikey does not authenticate a request", async () => {
  const disabled = setup({ enabled: false });
  assert.equal((await disabled.post()).status, 404);
  assert.deepEqual(disabled.calls, []);
  for (const header of ["", secret, "Bearer wrong-secret"]) {
    const s = setup();
    assert.equal((await s.post({ ...s.payload, apikey: secret }, header)).status, 401);
    assert.deepEqual(s.calls, []);
  }
});

test("authenticated replies pass the exact quote, sender and instance through the service RPC", async () => {
  const s = setup();
  const res = await s.post();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(s.calls[1], { name: "process_evolution_collection_reply", args: {
    p_instance: "qa-a", p_message_id: "incoming-id", p_quoted_id: "outgoing-id", p_jid: "5511980007000@s.whatsapp.net",
    p_sent_at: new Date(now * 1000).toISOString(), p_message: "Quero conversar sobre a parcela",
  } });
});

test("unsupported events never write to the database", async () => {
  for (const shape of ["unknown-instance", "group", "own", "no-quote", "conflicting-quote"]) {
    const s = setup();
    if (shape === "unknown-instance") s.payload.instance = "unregistered";
    if (shape === "group") s.payload.data.key.remoteJid = "123456@g.us";
    if (shape === "own") s.payload.data.key.fromMe = true;
    if (shape === "no-quote") s.payload.data.message = { conversation: "SAIR" };
    if (shape === "conflicting-quote") s.payload.data.contextInfo = { stanzaId: "unrelated" };
    assert.equal((await s.post()).status, 200);
    assert.deepEqual(s.calls, []);
  }
});

test("accepted outbound messages expose a correlation receipt only for the exact direct recipient", async () => {
  const number = "5511980007000";
  const configs = [{ baseUrl: "https://evolution.example.invalid", apiKey: "fixture", instance: "qa-a" }];
  const get = (remoteJid) => loadTs("src/lib/whatsapp/evolution.ts", {
    fetch: async (url) => new Response(JSON.stringify(url.includes("connectionState")
      ? { instance: { state: "open" } }
      : { key: { id: "outgoing-id", fromMe: true, remoteJid } })),
  }).sendTextWithFallbackReceipt(number, "Aviso sintético", configs);
  assert.deepEqual(await get(`${number}@s.whatsapp.net`), {
    status: "accepted", receipt: { instance: "qa-a", id: "outgoing-id", jid: `${number}@s.whatsapp.net` },
  });
  assert.deepEqual(await get("5511980007001@s.whatsapp.net"), { status: "accepted", receipt: undefined });
  assert.deepEqual(await get("opaque@lid"), { status: "accepted", receipt: undefined });
});
