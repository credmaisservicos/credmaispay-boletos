import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

function setup(fetch, { persistenceError = false, schedulingError = false } = {}) {
  const scheduled = [], recorded = [], warnings = [];
  const { fetchProvider } = loadTs("src/lib/provider-observability.ts", {
    fetch,
    "next/server": { after: (callback) => {
      if (schedulingError) throw new Error("outside request");
      scheduled.push(callback);
    } },
    "@/lib/logger": { logger: { warn: (meta) => warnings.push(meta) } },
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: (name, args) => ({
      abortSignal: async (signal) => {
        assert.ok(signal instanceof AbortSignal);
        recorded.push([name, args]);
        return { error: persistenceError ? { code: "connection_lost" } : null };
      },
    }) }) },
  });
  return { fetchProvider, scheduled, recorded, warnings };
}

test("provider metrics count outcomes after the response and retain no request data", async () => {
  const accepted = new Response("provider result");
  const rejected = new Response("private detail", { status: 502 });
  const lost = new Error("private destination");
  const input = "https://example.invalid/private";
  const init = { headers: { Authorization: "private credential" } };
  const outcomes = [accepted, rejected, lost];
  const { fetchProvider, scheduled, recorded } = setup(async (url, options) => {
    assert.equal(url, input);
    assert.equal(options, init);
    const result = outcomes.shift();
    if (result instanceof Error) throw result;
    return result;
  });

  assert.equal(await fetchProvider("asaas", input, init), accepted);
  assert.equal(await fetchProvider("resend", input, init), rejected);
  await assert.rejects(fetchProvider("openai", input, init), (error) => error === lost);
  assert.deepEqual(recorded, []);
  assert.equal(scheduled.length, 3);
  await Promise.all(scheduled.map((callback) => callback()));
  assert.deepEqual(recorded.map(([name, args]) => [name, args.p_provider, args.p_ok]), [
    ["record_provider_request", "asaas", true],
    ["record_provider_request", "resend", false],
    ["record_provider_request", "openai", false],
  ]);
  for (const [, args] of recorded) {
    assert.deepEqual(Object.keys(args).sort(), ["p_elapsed_ms", "p_finished_at", "p_ok", "p_provider"]);
    assert.ok(Number.isInteger(args.p_elapsed_ms) && args.p_elapsed_ms >= 0);
    assert.ok(Number.isFinite(Date.parse(args.p_finished_at)));
  }
  assert.equal(await accepted.text(), "provider result");
});

test("unavailable metric storage or request scheduling never replaces the provider result", async () => {
  const response = new Response("accepted");
  const observed = setup(async () => response, { persistenceError: true });
  assert.equal(await observed.fetchProvider("anthropic", "https://example.invalid"), response);
  await observed.scheduled[0]();
  assert.deepEqual(observed.warnings, [{ provider: "anthropic" }]);
  const standalone = setup(async () => response, { schedulingError: true });
  assert.equal(await standalone.fetchProvider("evolution", "https://example.invalid"), response);
  assert.deepEqual(standalone.recorded, []);
});
