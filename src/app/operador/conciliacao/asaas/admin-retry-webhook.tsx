"use client";

import { useActionState, useEffect, useRef } from "react";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import type { FinancialState } from "@/app/actions/financial-management";

export function AdminRetryWebhook({ id, action }: { id: string; action: (previous: FinancialState, data: FormData) => Promise<FinancialState> }) {
  const form = useRef<HTMLFormElement>(null);
  const submitted = useRef<FormData | null>(null);
  const [state, submit, pending] = useActionState(async (previous: FinancialState, data: FormData) => {
    submitted.current = data;
    return action(previous, data);
  }, {});

  useEffect(() => {
    if (pending || !state.error || !submitted.current || !form.current) return;
    for (const [name, value] of submitted.current.entries()) {
      const field = form.current.elements.namedItem(name);
      if (field instanceof HTMLInputElement && field.type !== "hidden" && typeof value === "string") {
        if (field.type === "checkbox") field.checked = true;
        else field.value = value;
      }
    }
  }, [pending, state]);

  return <details className="a2-asaas-retry"><summary className="a2-button is-secondary">Reprocessar</summary><form ref={form} action={submit}>
    <input type="hidden" name="id" value={id} />
    <p>O Asaas será consultado novamente. Se os dados coincidirem, o sistema registra o resultado.</p>
    <label className="a2-field">Motivo da nova tentativa<input name="reason" required minLength={3} maxLength={300} disabled={pending} /></label>
    <label><input type="checkbox" name="confirm" value="yes" required disabled={pending} /> Confirmo a consulta deste aviso.</label>
    {state.error && <p role="alert" className="is-error">{state.error}</p>}
    {state.success && <p role="status" className="is-success">{state.success}</p>}
    <AdminSubmit className="is-primary" pendingLabel="Consultando…" disabled={Boolean(state.success)}>Confirmar e consultar</AdminSubmit>
  </form></details>;
}
