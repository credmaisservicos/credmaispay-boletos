import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const secret = "health-cron-test";
const health = loadTs("src/lib/health.ts");
const request = () => new Request("https://qa.example.invalid/api/cron/saude", {
  method: "POST", headers: { authorization: "Bearer " + secret }, body: "",
});

function setup({ emailFails = false, acceptOnePhone = false } = {}) {
  const emailPayloads = [], whatsappPayloads = [], waves = [];
  const now = new Date().toISOString();
  const beats = Object.keys(health.HEARTBEAT_LIMITS).map((job) => ({ job, last_run_at: now, last_ok_at: now, last_error: null, details: {} }));
  const dataFor = {
    system_heartbeats: beats,
    system_heartbeat_failures: [],
    user_memberships: [{ user_id: "synthetic-operator" }],
    asaas_webhook_log: null,
  };
  const admin = {
    from(table) {
      assert.ok(Object.hasOwn(dataFor, table), table);
      const q = {
        select: () => q, eq: () => q, gte: () => q, limit: () => q, is: () => q, lt: () => q, order: () => q, maybeSingle: () => q,
        then: (resolve) => Promise.resolve({ data: dataFor[table], error: null }).then(resolve),
      };
      return q;
    },
    auth: { admin: { getUserById: async () => {
      if (emailFails) throw new Error("test directory outage");
      return { data: { user: { email: "ops@notifications.example.com" } }, error: null };
    } } },
    async rpc(name, args) {
      switch (name) {
        case "refresh_customer_similarity_signals": return { data: 0, error: null };
        case "cleanup_stale_identity_captures": case "purge_expired_evolution_collection_links": return { data: {}, error: null };
        case "contract_identity_artifacts_for_cleanup": return { data: [], error: null };
        case "system_health": return { data: [{ check_key: "notifications_failed", item_count: 1 }], error: null };
        case "operator_alert_phones": return { data: "5500000011111,5500000011111,5500000022222", error: null };
        case "record_heartbeat": {
          if (args.p_job === "alerta") {
            waves.push(args);
            beats.push({ job: "alerta", last_error: args.p_error, details: args.p_details });
          }
          return { error: null };
        }
        default: throw new Error("Unexpected RPC " + name);
      }
    },
  };
  const { POST } = loadTs("src/app/api/cron/saude/route.ts", {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/health": health,
    "@/lib/security/secret": loadTs("src/lib/security/secret.ts"),
    "@/lib/http/bounded-body": loadTs("src/lib/http/bounded-body.ts"),
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/bank/asaas": { getBankConfig: () => null },
    "@/lib/ai/credit-review": { aiReviewConfigured: () => false },
    "@/lib/bureau/ecredpro": { bureauConfigured: () => false },
    "@/lib/logger": { logger: { warn() {}, error() {} } },
    "@/lib/store/signup-document-cleanup": { cleanupExpiredStoreSignupDocuments: async () => ({ removed: 0 }) },
    "@/lib/email/layout": { emailLayout: (content) => JSON.stringify(content) },
    "@/lib/whatsapp/evolution": {
      getEvolutionConfigs: async () => [{ instance: "synthetic" }],
      getConnectionState: async () => "open",
      toWhatsAppNumber: (value) => value,
      sendTextWithFallback: async (phone, text) => {
        whatsappPayloads.push({ phone, text });
        if (acceptOnePhone && phone.endsWith("22222")) throw new Error("test sender outage");
        return "accepted";
      },
    },
    fetch: async (url, options) => {
      assert.equal(url, "https://api.resend.com/emails");
      emailPayloads.push(JSON.parse(options.body));
      return new Response(null, { status: 200 });
    },
  }, { CRON_SECRET: secret, RESEND_API_KEY: "synthetic", RESEND_FROM_EMAIL: "sender@example.com", ADMIN_HOST: "qa.example.invalid" });
  return { POST, emailPayloads, whatsappPayloads, waves };
}

test("a health threshold notifies both configured channels and suppresses a repeated alert", async () => {
  const { POST, emailPayloads, whatsappPayloads, waves } = setup();
  const result = await POST(request());
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true, problems: 1, alerted: true });
  assert.equal(emailPayloads.length, 1);
  assert.deepEqual(emailPayloads[0].to, ["ops@notifications.example.com"]);
  assert.match(emailPayloads[0].html, /Lembretes com falha/);
  assert.deepEqual(whatsappPayloads.map(({ phone }) => phone), ["5500000011111", "5500000022222"]);
  assert.match(whatsappPayloads[0].text, /Lembretes com falha/);
  assert.equal(waves[0].p_details.email, "sent");
  assert.equal(waves[0].p_details.whatsapp, "sent");
  assert.equal((await (await POST(request())).json()).alerted, false);
  assert.equal(emailPayloads.length, 1);
  assert.equal(whatsappPayloads.length, 2);
});

test("a failed channel and a partial delivery are recorded independently", async () => {
  const { POST, emailPayloads, whatsappPayloads, waves } = setup({ emailFails: true, acceptOnePhone: true });
  assert.equal((await POST(request())).status, 200);
  assert.equal(emailPayloads.length, 0);
  assert.equal(whatsappPayloads.length, 2);
  assert.equal(waves[0].p_ok, true);
  assert.equal(waves[0].p_details.email, "failed");
  assert.equal(waves[0].p_details.whatsapp, "partial");
});
