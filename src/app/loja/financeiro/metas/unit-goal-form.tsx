"use client";

import { useActionState } from "react";
import { saveUnitGoals } from "@/app/actions/unit-goals";

const asDecimal = (minor: number | null) => minor === null ? "" : (minor / 100).toFixed(2).replace(".", ",");

export function UnitGoalForm({ storeId, month, sales, approval }: { storeId: string; month: string; sales: number | null; approval: number | null }) {
  const [state, submit, pending] = useActionState(saveUnitGoals, {});
  return <form action={submit} className="grid gap-3" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="store_id" value={storeId} />
    <input type="hidden" name="month" value={month} />
    <input type="hidden" name="expected_sales" value={sales ?? ""} />
    <input type="hidden" name="expected_approval" value={approval ?? ""} />
    <div className="finance-goal-fields">
    <label className="store-filter-field">Meta de vendas no crediário (R$)
      <input name="sales" inputMode="decimal" maxLength={20} defaultValue={state.values?.sales ?? asDecimal(sales)} />
    </label>
    <label className="store-filter-field">Meta de aprovação (%)
      <input name="approval" inputMode="decimal" maxLength={7} defaultValue={state.values?.approval ?? asDecimal(approval)} />
    </label>
    </div>
    <div className="inline-actions"><button className="button-primary" type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar metas"}</button></div>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
  </form>;
}
