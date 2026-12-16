"use client";

import { useActionState, type ReactNode } from "react";
import type { FinancialState } from "@/app/actions/financial-management";

export function FieldFinancialAction({ action, hidden, label, warning, confirmLabel, children }: {
  action: (previous: FinancialState, data: FormData) => Promise<FinancialState>;
  hidden: Record<string, string>;
  label: string;
  warning: string;
  confirmLabel: string;
  children?: ReactNode;
}) {
  const [state, submit, pending] = useActionState(action, {});
  return <details className="oft-disclosure"><summary>{label}</summary><form action={submit} className="oft-form">
    {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    <p>{warning}</p>{children}
    <label>Motivo<input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label>
    <label className="oft-confirm"><input type="checkbox" name="confirm" value="yes" required disabled={pending || Boolean(state.success)} />{confirmLabel}</label>
    {state.error && <p role="alert" className="oft-error">{state.error}</p>}
    {state.success && <p role="status" className="oft-success">{state.success}</p>}
    <button className="a2-button is-primary" type="submit" disabled={pending || Boolean(state.success)}>{pending ? "Salvando…" : label}</button>
  </form></details>;
}
