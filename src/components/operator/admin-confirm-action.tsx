import type { ReactNode } from "react";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

/** Confirmation gate for high impact operator actions, built for the new operator UI. */
export function AdminConfirmAction({ action, hidden, label, warning, confirmLabel, confirmationName = "confirmed", confirmationValue = "on", children }: {
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  label: string;
  warning: string;
  confirmLabel: string;
  confirmationName?: string;
  confirmationValue?: string;
  children?: ReactNode;
}) {
  return <details className="a2-confirm-action a2-sim-confirm">
    <summary>{label}</summary>
    <form action={action}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p>{warning}</p>{children}
      <label><input type="checkbox" name={confirmationName} value={confirmationValue} required />{confirmLabel}</label>
      <AdminSubmit>{label}</AdminSubmit>
    </form>
  </details>;
}
