"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import type { FinancialState } from "@/app/actions/financial-management";

/** Keeps typed values on a rejected correction and prevents repeated submits while pending. */
export function FinancialForm({ action, hidden, label, warning, confirmLabel, children }: {
  action: (previous: FinancialState, data: FormData) => Promise<FinancialState>;
  hidden: Record<string, string>; label: string; warning: string; confirmLabel: string; children?: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  const [state, submit, pending] = useActionState(async (previous: FinancialState, data: FormData) => {
    submitted.current = data;
    return action(previous, data);
  }, {});
  // React resets uncontrolled form fields after a resolved action, including rejected corrections.
  useEffect(() => {
    if (pending || !state.error || !submitted.current || !form.current) return;
    for (const [name, value] of submitted.current.entries()) {
      const input = form.current.elements.namedItem(name);
      if (input instanceof HTMLInputElement && input.type !== "hidden" && typeof value === "string") {
        if (input.type === "checkbox") input.checked = true;
        else input.value = value;
      } else if ((input instanceof HTMLSelectElement || input instanceof HTMLTextAreaElement) && typeof value === "string") input.value = value;
    }
  }, [pending, state]);
  return <details className="cancel-details"><summary className="disclosure-button">{label}</summary>
    <form ref={form} action={submit} className="boleto-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p className="form-microcopy !m-0">{warning}</p>
      {children}
      <label>Motivo<input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label>
      <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={pending} />{confirmLabel}</label>
      {state.error && <p role="alert" className="form-error">{state.error}</p>}
      {state.success && <p role="status" className="info-banner">{state.success}</p>}
      <button className="button-secondary !min-h-9" type="submit" disabled={pending || Boolean(state.success)}>{pending ? "Salvando…" : label}</button>
    </form>
  </details>;
}
