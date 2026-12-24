import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { readFileSync } from "node:fs";
import { operatorMonthRange } from "../src/lib/operator-modules.ts";
import { readSource } from "./_source.mjs";

function loadPortfolio() {
  const source = readFileSync(new URL("../src/app/operador/vencidas/portfolio.ts", import.meta.url), "utf8"); // raw: compiled
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", js)(name => {
    if (name === "server-only") return {};
    if (name === "@/lib/operator-modules") return { operatorMonthRange };
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);
  return module.exports;
}

function clientWithLogs(summaryResult = { data: [{ written_off_cents: 3500, written_off_count: 2, open_cents: 2200, recovered_cents: 640, recovered_count: 1 }], error: null }) {
  const calls = [];
  const query = new Proxy({}, {
    get: (_, key) => key === "then"
      ? resolve => resolve({ data: [], count: 76, error: null })
      : (...args) => { calls.push([key, ...args]); return query; },
  });
  return {
    calls,
    client: {
      rpc: async (name, args) => { calls.push(["rpc", name, args]); return summaryResult; },
      from: table => { calls.push(["from", table]); return query; },
    },
  };
}

test("recovery by payment month uses the same month for totals, rows and page links", async () => {
  const { readRecoveryPeriod, loadRecovery, recoveryHref } = loadPortfolio();
  const period = readRecoveryPeriod("2024-02", "2026-11-25");
  assert.deepEqual(period, { month: "2024-02", from: "2024-02-01", to: "2024-02-29" });
  const { calls, client } = clientWithLogs();
  const result = await loadRecovery(client, period, "recuperadas", 2);
  assert.equal(result.summary.recovered_cents, 640);
  assert.equal(result.count, 76);
  assert.deepEqual(calls.find(([method]) => method === "rpc"), ["rpc", "write_off_summary", { p_from: "2024-02-01", p_to: "2024-02-29" }]);
  assert.ok(calls.some(call => call.join("|") === "eq|status|paid"));
  assert.ok(calls.some(call => call[0] === "gte" && call[1] === "paid_at" && call[2].startsWith("2024-02-01")));
  assert.ok(calls.some(call => call[0] === "lte" && call[1] === "paid_at" && call[2].startsWith("2024-02-29")));
  assert.ok(calls.some(call => call.join("|") === "range|50|99"));
  const href = new URL(recoveryHref(period.month, "recuperadas", 2), "https://test");
  assert.equal(href.pathname, "/operador/vencidas");
  assert.equal(href.searchParams.get("mes"), "2024-02");
  assert.equal(href.searchParams.get("visao"), "recuperadas");
  assert.equal(href.searchParams.get("pagina_recuperacao"), "2");

  const lossQuery = clientWithLogs();
  await loadRecovery(lossQuery.client, period, "perdas", 1);
  assert.ok(lossQuery.calls.some(call => call[0] === "gte" && call[1] === "written_off_at" && call[2].startsWith("2024-02-01")));
  assert.ok(!lossQuery.calls.some(call => call[0] === "eq" && call[1] === "status"));
});

test("pending write-offs use the current open balance while the selected month stays in the URL", async () => {
  const { readRecoveryPeriod, loadRecovery } = loadPortfolio();
  const period = readRecoveryPeriod("2026-13", "2026-11-25");
  assert.equal(period.month, "2026-11");
  const { calls, client } = clientWithLogs({ data: null, error: { message: "unavailable" } });
  const result = await loadRecovery(client, period, "saldo-perdas", 1);
  assert.equal(result.summary, null);
  assert.ok(calls.some(call => call.join("|") === "not|status|in|(paid,cancelled)"));
  assert.ok(calls.some(call => call.join("|") === "not|written_off_at|is|"));
  assert.ok(!calls.some(([method]) => method === "gte" || method === "lte"));
});
