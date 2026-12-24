import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./_source.mjs";
import { loadTs } from "./_ts-module.mjs";

const source = (path) => readSource(path);

test("cobrança preserves contractual and effective due dates in every operator collection view", () => {
  for (const path of [
    "src/app/operador/cobranca-hoje/page.tsx",
    "src/app/operador/cobrancas/page.tsx",
    "src/app/operador/vencidas/page.tsx",
  ]) {
    const page = source(path);
    assert.match(page, /contractual_due_on/);
    assert.match(page, /effectiveDueOn/);
  }
  const table = source("src/components/op/collection-proto.tsx");
  assert.match(table, /Vencimento contratado/);
  assert.match(table, /Vencimento efetivo/);
});

test("finance calendar creates exactly the requested inclusive number of dates", () => {
  const { forecastWindow, forecastSeries } = loadTs("src/lib/operator/finance-view.ts");
  for (const length of [7, 30]) {
    const period = forecastWindow("2026-12-24", length);
    const result = forecastSeries({ data: [], error: null }, period);
    assert.equal(result.daily.length, length);
    assert.equal(result.daily[0].key, period.from);
    assert.equal(result.daily.at(-1).key, period.to);
  }
});

test("finance composition sums loaded components without product examples", () => {
  const { financeComposition } = loadTs("src/lib/operator/finance-view.ts");
  const composition = financeComposition({ installmentsCents: 10_000, agreementsCents: 5_000, entriesCents: 2_000 });
  assert.deepEqual(
    composition.items.map((item) => item.cents),
    [10_000, 5_000, 2_000],
  );
  assert.equal(composition.total, 17_000);
  assert.equal(financeComposition({ installmentsCents: 10_000, agreementsCents: null, entriesCents: 2_000 }).total, null);
  assert.doesNotMatch(source("src/app/operador/financeiro/page.tsx"), /R\$ 100,00|R\$ 50,00|R\$ 20,00/);
});

test("reconciliation does not turn a failed provider read into a zero", () => {
  const { reconciliationComparison } = loadTs("src/lib/operator/reconciliation.ts");
  assert.equal(reconciliationComparison(null, 0), "pending");
  assert.equal(reconciliationComparison(100, 100), "matched");
  assert.equal(reconciliationComparison(100, 90), "divergent");
  assert.match(source("src/app/operador/conciliacao/page.tsx"), /Situação da comparação/);
});

test("batch and reminder pages expose eligibility preview before actions", () => {
  const batch = source("src/app/operador/cobrancas/lote/operator-batch-import.tsx");
  assert.match(batch, /Prévia:/);
  assert.match(batch, /elegível/);
  assert.match(batch, /excluída/);
  const reminders = source("src/app/operador/cobrancas/lembretes/page.tsx");
  assert.match(reminders, /Prévia do reagendamento/);
  assert.match(reminders, /delivery_result_unknown/);
});

test("payout statuses keep requested, authorized, processing, confirmed and failed distinct", () => {
  const page = source("src/app/operador/repasses/page.tsx");
  assert.match(page, /awaiting_approval/);
  assert.match(page, /pending/);
  assert.match(page, /processing/);
  assert.match(page, /label: "Confirmado"/);
  assert.match(page, /failed/);
});
