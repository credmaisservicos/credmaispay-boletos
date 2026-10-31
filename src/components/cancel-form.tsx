import { XCircle } from "lucide-react";

/**
 * Collapsed cancellation form with mandatory reason and explicit confirmation, so a cancel never
 * happens with a single click. The server action and the database re-check permissions.
 */
export function CancelForm({ action, hidden, summary, warning, button, confirm = true }: {
  action: (formData: FormData) => Promise<void>;
  hidden: Record<string, string>;
  summary: string;
  warning: string;
  button: string;
  confirm?: boolean;
}) {
  return <details className="cancel-details">
    <summary>{summary}</summary>
    <form action={action} className="boleto-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <p className="form-microcopy !m-0">{warning}</p>
      <label>Motivo (obrigatório)<input name="reason" required minLength={3} maxLength={300} /></label>
      {confirm && <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required /> Confirmo o cancelamento</label>}
      <button className="button-secondary button-danger !min-h-9" type="submit"><XCircle size={13} /> {button}</button>
    </form>
  </details>;
}
