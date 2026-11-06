import type { ReactNode } from "react";
import { PendingSubmit } from "@/components/pending-submit";

/**
 * Destructive action behind an explicit confirmation (collapsed form + required checkbox), so a
 * suspension or deactivation never happens with a single click. The action re-checks permissions.
 */
export function ConfirmAction({ action, hidden, label, warning, confirmLabel, children }: {
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  label: string;
  warning: string;
  confirmLabel: string;
  children?: ReactNode;
}) {
  return <details className="cancel-details confirm-action">
    <summary className="disclosure-button">{label}</summary>
    <form action={action} className="boleto-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p className="form-microcopy !m-0">{warning}</p>
      {children}
      <label className="cancel-confirm"><input type="checkbox" required /> {confirmLabel}</label>
      <PendingSubmit className="button-secondary button-danger !min-h-9" pendingLabel="Confirmando…">{label}</PendingSubmit>
    </form>
  </details>;
}
