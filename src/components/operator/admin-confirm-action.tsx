import type { ReactNode } from "react";
import { ModalAction } from "@/components/modal-action";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

/** Confirmation gate for high impact operator actions: an ERP danger modal with a required confirmation. */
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
  return <ModalAction label={label} title={label} tone="danger" triggerClassName="a2-button is-danger">
    <form action={action} className="a2-confirm-action-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p className="erp-modal-warning">{warning}</p>{children}
      <label className="cancel-confirm"><input type="checkbox" name={confirmationName} value={confirmationValue} required />{confirmLabel}</label>
      <AdminSubmit className="is-danger" pendingLabel="Confirmando…">{label}</AdminSubmit>
    </form>
  </ModalAction>;
}
