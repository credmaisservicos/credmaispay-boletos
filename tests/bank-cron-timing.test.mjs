import assert from "node:assert/strict";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const health = loadTs("src/lib/health.ts", { "server-only": {} });
const empty = { data: null, error: null };
const unavailable = { data: null, error: { code: "XX000" } };

function setup(t, path, overrides, handleRpc = () => empty) {
  const beats = [];
  let now = 500;
  let failHeartbeat = false;
  t.mock.method(performance, "now", () => now);
  const admin = {
    rpc: async (name, args) => {
      if (name === "record_heartbeat") {
        beats.push(args);
        if (typeof failHeartbeat === "string") return { data: null, error: { code: failHeartbeat } };
        if (failHeartbeat) throw new Error("heartbeat persistence unavailable");
        return empty;
      }
      return handleRpc(name, args);
    },
    from() {
      const query = { select: () => query, eq: () => query, maybeSingle: async () => ({ data: { payout_daily_batch: false }, error: null }) };
      return query;
    },
  };
  const { POST } = loadTs(`src/app/api/cron/${path}/route.ts`, {
    "next/server": { NextResponse: { json: Response.json } },
    "@/lib/security/secret": { bearerMatches: (value) => value === "Bearer fixture" },
    "@/lib/ui/labels": { todayInBrazil: () => "2026-11-27" },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => admin },
    "@/lib/health": health,
    "@/lib/logger": { logger: { error() {} } },
    ...overrides((ms) => { now += ms; }),
  });
  return {
    beats,
    failHeartbeat(cause = true) { failHeartbeat = cause; },
    post: (authorized = true) => POST(new Request(`https://example.invalid/api/cron/${path}`, {
      method: "POST", headers: { authorization: authorized ? "Bearer fixture" : "Bearer invalid" },
    })),
  };
}

test("Boletos records elapsed work and the batch counts without changing its JSON response", async (t) => {
  const app = setup(t, "boletos", (advance) => ({
    "@/lib/bank/boleto-charge": { syncCarnetBoletos: async () => { advance(124.6); return { issued: 3, cancelled: 1, failed: 0 }; } },
    "@/lib/bank/pix-automatic": { cancelAuthorizationsOfCancelledSales: async () => ({ cancelled: 2, failed: 0 }) },
    "@/lib/bank/entry-charge": { retryPendingEntryCharges: async () => ({ failed: 1 }) },
    "@/lib/bank/asaas-charge-recovery": { recoverUncertainCharges: async () => ({ failed: 0 }) },
  }));
  assert.equal((await app.post(false)).status, 401);
  assert.deepEqual(app.beats, []);
  const response = await app.post();
  const body = { issued: 3, cancelled: 1, authorizations_cancelled: 2, entry_charges: { failed: 1 }, uncertain_charges: { failed: 0 }, failed: 1 };
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), body);
  assert.deepEqual(app.beats, [{ p_job: "boletos", p_ok: false, p_error: "falhas_na_emissao", p_details: { ...body, duration_ms: 124 } }]);
});

test("Pix Automático records measured elapsed work including a run with no new debits", async (t) => {
  const app = setup(t, "pix-automatico", (advance) => ({
    "@/lib/bank/pix-automatic": { issueAutomaticInstallments: async () => { advance(22); return { created: 0, failed: 0, eligible: 0 }; } },
  }));
  const response = await app.post();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { created: 0, failed: 0 });
  assert.deepEqual(app.beats, [{ p_job: "pix_automatico", p_ok: true, p_error: null, p_details: { created: 0, failed: 0, duration_ms: 22, issuance_eligible: 0 } }]);
});

test("Automatic Pix preserves the debit outcome when the heartbeat cannot be saved", async (t) => {
  let runs = 0;
  const app = setup(t, "pix-automatico", (advance) => ({
    "@/lib/bank/pix-automatic": { issueAutomaticInstallments: async () => {
      runs++; advance(21); return { created: 1, failed: 0, eligible: 1 };
    } },
  }));
  const heartbeat = { p_job: "pix_automatico", p_ok: true, p_error: null, p_details: { created: 1, failed: 0, duration_ms: 21, issuance_eligible: 1 } };
  for (const cause of [true, "08006"]) {
    app.failHeartbeat(cause);
    const response = await app.post();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { created: 1, failed: 0, error: "heartbeat_persistence_failed" });
  }
  assert.equal(runs, 2);
  assert.deepEqual(app.beats, [heartbeat, heartbeat]);
});

test("Repasses keeps grouped transfer attempts separate from individual claims and preserves its response", async (t) => {
  const group = { batch_id: "batch1", store_id: "fixture", amount_cents: 100, payout_method: "pix", payout_count: 2 };
  const individual = { payout_id: "payout1", store_id: "fixture", amount_cents: 200, payout_method: "pix" };
  let claimError = false;
  let sent = 0;
  const app = setup(t, "repasses", (advance) => ({
    "@/lib/bank/asaas": {
      getBankConfig: () => ({}),
      createPixPayout: async () => {
        advance(1.5);
        return { status: sent++ % 2 === 0 ? "processing" : "completed" };
      },
    },
    "@/lib/push/send": { pushPayoutNotices: async () => { advance(1200); return 4; } },
  }), (name) => {
    if (name === "claim_store_payout_batches") return { data: [group], error: null };
    if (name === "claim_store_payouts") return claimError ? unavailable : { data: [individual], error: null };
    return empty;
  });
  const response = await app.post();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, claimed: 1, grouped: false, completed: 1, processing: 1, failed: 0 });
  assert.deepEqual(app.beats[0].p_details, {
    claimed: 1, grouped: false, automatically_claimed: 0, sent: 2, pushed: 4, batch_attempts: 1, completed: 1, processing: 1, failed: 0, duration_ms: 1203,
  });

  claimError = true;
  const failed = await app.post();
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { error: "claim_failed" });
  assert.deepEqual(app.beats[1], {
    p_job: "repasses", p_ok: false, p_error: "claim_failed",
    p_details: { claimed: null, grouped: false, batch_attempts: 1, duration_ms: 1 },
  });
});

test("Asaas separates completed claims from an unavailable claim and keeps the same HTTP contract", async (t) => {
  const event = { event_id: "event1", lease_id: "lease1" };
  let claimError = false;
  const app = setup(t, "asaas-webhooks", (advance) => ({
    "@/lib/bank/asaas": { getBankConfig: () => ({ environment: "sandbox" }) },
    "@/lib/bank/asaas-webhook": { processAsaasWebhook: async ({ finish }) => { advance(4); await finish("settled"); } },
  }), name => name === "claim_asaas_webhooks" ? (claimError ? unavailable : { data: [event], error: null }) : { data: true, error: null });
  const response = await app.post();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { claimed: 1, completed: 1, failed: 0 });
  assert.deepEqual(app.beats[0].p_details, { claimed: 1, completed: 1, failed: 0, duration_ms: 4 });

  claimError = true;
  app.failHeartbeat();
  const failed = await app.post();
  assert.equal(failed.status, 503);
  assert.deepEqual(await failed.json(), { error: "claim_unavailable" });
  assert.deepEqual(app.beats[1], {
    p_job: "asaas_webhook_worker", p_ok: false, p_error: "claim_unavailable",
    p_details: { claimed: null, completed: 0, failed: 0, duration_ms: 0 },
  });
});

test("Health displays milliseconds and localized seconds and hides absent or invalid values", () => {
  assert.equal(health.heartbeatDuration({ duration_ms: 0 }), "0 ms");
  assert.equal(health.heartbeatDuration({ duration_ms: 999 }), "999 ms");
  assert.equal(health.heartbeatDuration({ duration_ms: 1385 }), "1,39 s");
  assert.equal(health.heartbeatDuration({ duration_ms: null }), null);
  assert.equal(health.heartbeatDuration({ duration_ms: Infinity }), null);
  assert.equal(health.heartbeatDuration({ duration_ms: -10 }), null);
  assert.equal(health.heartbeatDuration({ duration_ms: "1200" }), null);
  assert.equal(health.heartbeatDuration(), null);
});

test("Operator Health renders job duration and distinguishes queue depth from alerts", async () => {
  const last = "2026-11-27T13:10:00.000Z";
  let providerMetrics = { data: [
    { provider: "asaas", hour_start: last, request_count: 3, failure_count: 1, total_ms: 210, max_ms: 190 },
    { provider: "asaas", hour_start: "2026-11-27T12:00:00Z", request_count: 1, failure_count: 1, total_ms: 310, max_ms: 310 },
  ], error: null };
  let paused = false;
  let bureauEnabled = false;
  let checks = { data: [
    { check_key: "imports_pending", item_count: 3 },
    { check_key: "store_webhooks_pending", item_count: 0 },
    { check_key: "notifications_pending", item_count: 4 },
    { check_key: "payouts_pending", item_count: 2 },
    { check_key: "asaas_webhooks_pending", item_count: 1 },
    { check_key: "boleto_issuance_pending", item_count: 6 },
    { check_key: "bureau_pending", item_count: 2 },
    { check_key: "ai_reviews_pending", item_count: 203 },
    { check_key: "statement_extractions_pending", item_count: 0 },
  ], error: null };
  const { default: Page } = loadTs("src/app/operador/saude/page.tsx", {
    "react/jsx-runtime": jsx,
    "next/link": { default: function Link({ href, children }) { return jsx.jsx("a", { href, children }); } },
    "lucide-react": { RefreshCw: () => null },
    "@/components/auto-refresh": { AutoRefresh: () => null },
    "@/components/ui": { ErrorNote: () => null },
    "@/components/ui/page-header": loadTs("src/components/ui/page-header.tsx", { "react/jsx-runtime": jsx }),
    "@/lib/health": health,
    "@/lib/provider-observability": { PROVIDERS: { asaas: "Asaas", openai: "OpenAI" } },
    "@/lib/bank/asaas": { getBankConfig: () => null },
    "@/lib/ai/credit-review": { aiReviewConfigured: () => false },
    "@/lib/bureau/ecredpro": { bureauConfigured: () => bureauEnabled },
    "@/lib/ui/labels": { formatDateTime: () => "27/11/2026" },
    "@/lib/operator/context": { requireOperator: async () => ({
      client: {
        rpc: async () => checks,
        from(table) {
          const data = table === "system_heartbeats" ? [
            { job: "boletos", last_run_at: last, last_ok_at: last, last_error: null, details: { issued: 2, duration_ms: 1240 } },
            { job: "pix_automatico", last_run_at: last, last_ok_at: last, last_error: null, details: { issuance_eligible: 4 } },
            { job: "alerta", last_run_at: last, last_ok_at: last, last_error: null, details: { email: "sent", whatsapp: "partial", sent_at: last } },
            ...paused ? [{ job: "cron_pause", details: { paused } }] : [],
          ] : null;
          const query = {
            select: () => query, order: () => query, limit: () => query, eq: () => query, is: () => query, gte: () => query,
            then: (resolve) => resolve(table === "provider_request_metrics" ? providerMetrics : { data, error: null }),
          };
          return query;
        },
      },
    }) },
  }, { ASAAS_ENABLED: "true" });
  const html = renderToStaticMarkup(await Page());
  const tile = html.match(/<strong>Boletos do carnê<\/strong>.*?<\/li>/)?.[0] ?? "";
  assert.match(tile, /<dt>Duração da última execução<\/dt><dd>1,24 s<\/dd>/);
  assert.match(tile, /<dt>Aguardando emissão<\/dt><dd>6<\/dd>/);
  assert.match(html, /Consultas de crédito \(bureau\)<\/strong>.*?<dt>Itens na fila<\/dt><dd>2<\/dd>/);
  assert.match(html, /<strong>Débitos do Pix Automático<\/strong>.*?<dt>Elegíveis na última execução<\/dt><dd>4<\/dd>/);
  assert.equal(html.match(/Duração da última execução/g)?.length, 1);
  assert.match(html, /Importações em segundo plano<\/strong>.*?<dt>Itens na fila<\/dt><dd>3<\/dd>.*?<\/li>/);
  assert.match(html, /Entrega de webhooks das lojas<\/strong>.*?<dt>Itens na fila<\/dt><dd>0<\/dd>.*?<\/li>/);
  assert.match(html, /Cron de lembretes e mensalidades<\/strong>.*?<dt>Itens na fila<\/dt><dd>4<\/dd>.*?<\/li>/);
  assert.match(html, /Envio das antecipações<\/strong>.*?<dt>Itens na fila<\/dt><dd>2<\/dd>.*?<\/li>/);
  assert.match(html, /Processamento do webhook Asaas<\/strong>.*?<dt>Itens na fila<\/dt><dd>1<\/dd>.*?<\/li>/);
  const analysis = html.match(/<strong>Parecer da IA nas fichas<\/strong>.*?<\/li>/)?.[0] ?? "";
  assert.match(analysis, /<dt>Pareceres dispon\u00edveis<\/dt><dd>203<\/dd>/);
  assert.match(analysis, /<dt>Extratos dispon\u00edveis<\/dt><dd>0<\/dd>/);
  assert.doesNotMatch(html, /imports_pending|store_webhooks_pending|asaas_webhooks_pending|ai_reviews_pending|statement_extractions_pending/);
  assert.match(html, /<dt>Falhas<\/dt><dd>2<\/dd>/);
  assert.match(html, /<dt>Latência média<\/dt><dd>130 ms<\/dd>/);
  assert.match(html, /Histórico por hora/);
  assert.match(html, /Configuração do Asaas<\/strong><\/div><span class="sd-state">configuração inválida/);
  assert.match(html, /<strong>E-mail<\/strong><small>Enviado<\/small>/);
  assert.match(html, /<strong>WhatsApp<\/strong><small>Envio parcial<\/small>/);
  assert.match(html, /<strong>OpenAI<\/strong><small>Sem chamadas registradas/);
  assert.match(html, /Consultas de crédito \(bureau\)<\/strong><\/div><span class="sd-state">Aguardando configuração/);
  bureauEnabled = true;
  const configuredPage = renderToStaticMarkup(await Page());
  assert.match(configuredPage, /Consultas de crédito \(bureau\)<\/strong><\/div><span class="sd-state">nunca executou/);
  providerMetrics = { data: null, error: { code: "unavailable" } };
  checks = { data: [{ check_key: "imports_pending", item_count: null }], error: null };
  const oldDatabase = renderToStaticMarkup(await Page());
  assert.equal(oldDatabase.match(/<dt>Itens na fila<\/dt><dd>Indispon\u00edvel<\/dd>/g)?.length, 6);
  assert.match(oldDatabase, /<dt>Pareceres dispon\u00edveis<\/dt><dd>Indispon\u00edvel<\/dd>/);
  assert.match(oldDatabase, /<dt>Extratos dispon\u00edveis<\/dt><dd>Indispon\u00edvel<\/dd>/);
  assert.match(oldDatabase, /Não foi possível consultar as métricas das integrações/);
  paused = true;
  const pausedPage = renderToStaticMarkup(await Page());
  assert.match(pausedPage, /Rotinas do aplicativo pausadas para manutenção/);
  assert.match(pausedPage, /Boletos do carnê<\/strong><\/div><span class="sd-state">Pausada/);
  assert.match(pausedPage, /Configuração do Asaas<\/strong><\/div><span class="sd-state">Pausada/);
  assert.doesNotMatch(pausedPage, /configuração inválida/);
});
