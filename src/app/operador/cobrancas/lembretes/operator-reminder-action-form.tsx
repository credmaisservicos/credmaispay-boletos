"use client";

import { useActionState, useId, type ReactNode } from "react";
import { manageScheduledNotification } from "@/app/actions/financial-management";
import type { FinancialState } from "@/lib/actions/action-state";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

export function OperatorReminderActionForm({ hidden, label, warning, confirmLabel, children }: {
  hidden: Record<string, string>;
  label: string;
  warning: string;
  confirmLabel: string;
  children?: ReactNode;
}) {
  const id = useId();
  const [state, action] = useActionState<FinancialState, FormData>(manageScheduledNotification, {});
  return <details className="a2-reminder-action">
    <summary className="a2-button">{label}</summary>
    <form action={action}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p>{warning}</p>
      {children}
      <label className="a2-reminder-confirm" htmlFor={id}><input id={id} type="checkbox" name="confirm" value="yes" required />{confirmLabel}</label>
      {(state.error || state.success) && <p className={state.error ? "a2-alert is-danger" : "a2-alert is-success"} role={state.error ? "alert" : "status"}>{state.error ?? state.success}</p>}
      <AdminSubmit>{label}</AdminSubmit>
    </form>
  </details>;
}
