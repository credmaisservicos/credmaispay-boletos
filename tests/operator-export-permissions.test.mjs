import assert from "node:assert/strict";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const permissions = loadTs("src/lib/operator/permissions.ts");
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
    const touched = () => { throw dataAccess; };
    const client = { from: touched, rpc: touched };
    let membership;
    const route = loadTs(`src/app/operador/${path}/route.ts`, {
      "@/lib/auth/access": { getAccessContext: async () => ({ membership, client }) },
      "@/lib/operator/permissions": permissions,
      "@/lib/queries/sales": { loadSalesExport: touched },
      "@/lib/queries/reports": { reportPeriod: () => ({}) },
      "@/lib/queries/batch": { selectAllPages: touched },
      "@/lib/operator/payouts": { readOperatorPayoutFilters: () => ({}), loadOperatorPayoutPage: touched },
      "@/lib/operator/reconciliation": { isReconciliationKind: () => false },
      "@/lib/ui/dates": { addDays: () => "2026-10-01", daysSince: () => 30 },
      "@/lib/ui/labels": { todayInBrazil: () => "2026-11-26" },
      "../financial-scope": { readAuditFinancialScope: () => null, readAuditReference: () => null },
    });
    const url = `https://test.invalid/operador/${path}?venda=11111111-1111-4111-8111-111111111111`;
    const run = () => route.GET ? route.GET(new Request(url))
      : route.POST(new Request(url, { method: "POST", body: new URLSearchParams({ cpf: "12345678909" }) }));

    for (const role of ["admin", "finance", "analyst", null]) {
      membership = { active: true, role: "operator", operator_role: role };
      if (permissions.operatorCan(role, capability)) await assert.rejects(run(), dataAccess);
      else assert.equal((await run()).status, 403);
    }
    membership = { active: false, role: "operator", operator_role: "admin" };
    assert.equal((await run()).status, 403);
    membership = { active: true, role: "store_admin", operator_role: "admin" };
    assert.equal((await run()).status, 403);
  });
}
