import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const permissions = loadTs("src/lib/operator/permissions.ts");
const dates = loadTs("src/lib/ui/dates.ts");
const dashboardFilters = loadTs("src/app/operador/painel/dashboard-filters.ts", { "@/lib/ui/dates": dates });
const routes = {
  "vendas/exportar": "finance",
  "repasses/exportar": "finance",
  "relatorios/exportar": "finance",
  "painel/exportar": "finance",
  "conciliacao/exportar": "finance",
  "cobranca/carta": "finance",
  "auditoria/exportar": "admin",
  "exportar-lojas": "admin",
  "lgpd/exportar": "admin",
};

for (const [path, capability] of Object.entries(routes)) {
  test(`${path} requires the correct operator role before accessing report data`, async () => {
    const dataAccess = new Error("reached the data source");
    let reads = 0;
    const touched = () => { reads++; throw dataAccess; };
    const client = { from: touched, rpc: touched };
    let membership;
    const route = loadTs(`src/app/operador/${path}/route.ts`, {
      "@/lib/auth/access": { getAccessContext: async () => ({ membership, client }) },
      "@/lib/operator/permissions": permissions,
      "@/lib/queries/sales": { iterateSalesExport: touched },
      "@/lib/csv-batches": { async auditedCsvBatchResponse(_client, _request, _scope, _name, _header, batches) {
        for await (const _batch of batches) { }
        return new Response("export");
      } },
      "@/lib/queries/reports": { reportPeriod: () => ({}) },
      "@/lib/operator/portfolio-report": { readPortfolioFilter: () => ({ valid: true, store: null, segment: null }) },
      "@/lib/queries/batch": { selectAllPages: touched },
      "@/lib/operator/payouts": { readOperatorPayoutFilters: () => ({}), loadOperatorPayoutPage: touched },
      "@/lib/operator/reconciliation": { isReconciliationKind: () => false },
      "@/lib/ui/dates": { addDays: () => "2026-10-01", daysSince: () => 30 },
      "@/lib/ui/labels": { todayInBrazil: () => "2026-11-26" },
      "../dashboard-filters": dashboardFilters,
      "../financial-scope": { readAuditFinancialScope: () => null, readAuditReference: () => null },
    });
    const url = `https://test.invalid/operador/${path}?venda=11111111-1111-4111-8111-111111111111`;
    const run = () => route.GET ? route.GET(new Request(url))
      : route.POST(new Request(url, { method: "POST", body: new URLSearchParams({ cpf: "12345678909" }) }));

    for (const role of ["admin", "finance", "analyst", null]) {
      membership = { active: true, role: "operator", operator_role: role };
      const before = reads;
      if (!permissions.operatorCan(role, capability)) {
        assert.equal((await run()).status, 403);
        assert.equal(reads, before);
      } else if (["vendas/exportar", "auditoria/exportar", "exportar-lojas"].includes(path)) {
        assert.equal((await run()).status, 500);
        assert.equal(reads, before + 1);
      } else {
        await assert.rejects(run(), dataAccess);
      }
    }
    membership = { active: false, role: "operator", operator_role: "admin" };
    assert.equal((await run()).status, 403);
    membership = { active: true, role: "store_admin", operator_role: "admin" };
    assert.equal((await run()).status, 403);
  });
}

test("per-store CSV uses the inclusive dashboard dates and names the actual duration", async () => {
  let since;
  const route = loadTs("src/app/operador/painel/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "finance" },
      client: { rpc: async (_, args) => { since = args.p_since; return { data: [] }; } },
    }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/ui/dates": dates,
    "../dashboard-filters": dashboardFilters,
    "@/lib/ui/labels": { todayInBrazil: () => "2026-12-24" },
    "@/lib/csv": { auditedCsvResponse: (_client, _req, _scope, name) => name },
  });
  for (const [query, expected, length] of [
    ["periodo=30", "2026-11-25", 30], ["periodo=90", "2026-09-26", 90],
    ["periodo=90&desde=2026-12-22", "2026-09-26", 90], ["periodo=custom&desde=2026-12-22", "2026-12-22", 3],
    ["desde=2026-12-22", "2026-12-22", 3], ["desde=2026-11-31", "2026-11-25", 30],
  ]) {
    const filename = await route.GET(new Request("https://test.invalid/exportar?" + query));
    assert.equal(since, expected);
    assert.equal(filename, "painel-" + length + "-dias.csv");
  }
});

test("dashboard CSV audits all matching stores in the requested order and labels all payouts", async () => {
  const stores = Array.from({ length: 23 }, (_, i) => ({
    store_name: "São " + i, store_active: true, received_cents: String(100 + i),
    credmais_share_cents: "70", payout_pending_cents: "10", payout_completed_cents: "20",
  }));
  stores.push({ store_name: "Outra", received_cents: "1000" });
  let audit;
  const client = {
    async rpc(name, args) {
      if (name === "operator_dashboard") return { data: stores };
      assert.equal(name, "record_data_export");
      audit = args;
      return { data: true };
    },
  };
  const route = loadTs("src/app/operador/painel/exportar/route.ts", {
    "@/lib/auth/access": { getAccessContext: async () => ({
      membership: { active: true, role: "operator", operator_role: "finance" }, client,
    }) },
    "@/lib/operator/permissions": permissions,
    "@/lib/ui/dates": dates,
    "@/lib/ui/labels": { todayInBrazil: () => "2026-12-24" },
    "../dashboard-filters": dashboardFilters,
    "@/lib/csv": loadTs("src/lib/csv.ts", { "server-only": {} }),
  });
  for (const direction of ["asc", "desc"]) {
    const response = await route.GET(new Request(
      "https://test.invalid/exportar?periodo=90&q=+SAO+&ordem=recebido&pagina=2&direcao=" + direction,
    ));
    assert.equal(response.status, 200);
    assert.equal(audit.p_scope, "operador/painel");
    assert.equal(audit.p_row_count, 23);
    const [header, ...lines] = (await response.text()).split("\r\n");
    const names = Array.from({ length: 23 }, (_, i) => "São " + i);
    assert.deepEqual(lines.map(line => line.split(";")[0]), direction === "asc" ? names : names.reverse());
    const columns = header.split(";");
    const first = lines[0].split(";");
    assert.equal(first[columns.indexOf("Saldo após repasses (R$)")], "0,70");
    assert.equal(first[columns.indexOf("Repasses pendentes (R$)")], "0,10");
    assert.equal(first[columns.indexOf("Repasses concluídos no período (R$)")], "0,20");
  }
});
