"use client";

import { useActionState } from "react";
import { saveProvisionPolicy } from "@/app/actions/provision";

export function ProvisionForm({ version, rates, labels, filters }: { version: number; rates: number[]; labels: readonly string[]; filters: Record<string, string> }) {
  const [state, submit, pending] = useActionState(saveProvisionPolicy, {});
  return <form action={submit} className="store-filter-grid" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="version" value={version} />
    {Object.entries(filters).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    {labels.map((label, index) => <label key={label} className="store-filter-field">{label} (%)
      <input name={`rate_${index + 1}`} inputMode="decimal" maxLength={7} defaultValue={state.values?.[index] ?? (rates[index] / 100).toFixed(2).replace(".", ",")} required />
    </label>)}
    <div className="inline-actions"><button className="button-primary" type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar percentuais"}</button></div>
    {state.error && <p role="alert" className="form-error">{state.error}</p>}
  </form>;
}
