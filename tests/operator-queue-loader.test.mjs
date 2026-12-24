import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("the queue loader scopes detail reads to the visible page and gates sensitive extras by role", async () => {
  for (const role of ["analyst", "finance"]) {
    const calls = [];
    const client = {
      from(table) {
        assert.notEqual(table, "application_decisions", "opening a page must not fetch every decision today");
        const query = new Proxy({}, { get: (_, key) => key === "then" ? resolve => resolve({ data: [] }) : () => query });
        return query;
      },
      async rpc(name, args) {
        calls.push([name, args]);
        if (name === "operator_customer_similarity_badges") return { data: null, error: { code: "unavailable" } };
        return { data: name === "operator_analysis_queue" ? { page: 2, items: [{ id: "app-qa", customer_id: "buyer-qa", store_id: "unit-qa" }] } : [] };
      },
    };
    const { loadOperatorQueue } = loadTs("src/lib/operator/load-queue.ts", {
      "@/lib/ui/labels": { todayInBrazil: () => "2026-11-27" },
      "@/lib/operator/permissions": { operatorCan: currentRole => currentRole === "analyst" },
      "@/lib/queries/operator-stores": { loadOperatorStoreOptions: () => assert.fail("read only stores on this page") },
      "@/lib/queries/batch": { selectAllPages: () => assert.fail("no unlimited read"),
        selectByIds: async (_client, table, _columns, ids) => { calls.push([table, ids]); return { data: [] }; } },
    });
    const result = await loadOperatorQueue({ client, user: { id: "operator-qa" }, membership: { operator_role: role } },
      { requestedPage: 2, filter: "na-loja", rawQuery: "QA", storeFilter: "unit-qa", minCents: 100, maxCents: 900, mine: true, order: "maior" });
    assert.equal(result.result.page, 2);
    const queueCall = calls.find(([name]) => name === "operator_analysis_queue");
    assert.deepEqual(queueCall, ["operator_analysis_queue", { p_page: 2, p_filter: "na-loja", p_query: "QA", p_store: "unit-qa",
      p_min: 100, p_max: 900, p_mine: true, p_order: "maior" }]);
    assert.ok(calls.some(([name, ids]) => name === "customers" && ids.join() === "buyer-qa"));
    assert.equal(calls.some(([name, args]) => name === "operator_customer_similarity_badges" && args.p_application_ids.join() === "app-qa"), role === "analyst");
    assert.equal(result.similarityError?.code, role === "analyst" ? "unavailable" : undefined);
    assert.equal(calls.some(([name, args]) => name === "store_credit_portfolios" && args.p_store_ids.join() === "unit-qa"), role === "analyst");
  }
});
