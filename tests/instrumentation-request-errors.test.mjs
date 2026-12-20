import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("malformed navigation headers are not recorded as app failures; real errors are", async () => {
  const calls = [];
  const { onRequestError } = loadTs("src/instrumentation.ts", {
    "@/lib/supabase/admin": { createSupabaseAdminClient: () => ({ rpc: async (name, args) => { calls.push([name, args]); return {}; } }) },
  }, { NEXT_RUNTIME: "nodejs" });
  const context = { routeType: "render", routePath: "/_not-found/page" };
  await onRequestError(new Error("The router state header was sent but could not be parsed."), {}, context);
  assert.equal(calls.length, 0);
  await onRequestError(Object.assign(new Error("boom"), { digest: "123" }), {}, context);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].p_error, "render /_not-found/page 123");
});
