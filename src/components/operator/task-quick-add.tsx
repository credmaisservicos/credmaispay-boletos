import { AlarmClock } from "lucide-react";
import { createTask } from "@/app/actions/operator-tools";

/** Quick personal reminder linked to an application or sale ("call the customer on day X"). */
export function TaskQuickAdd({ applicationId, saleId, back }: { applicationId?: string; saleId?: string; back: string }) {
  return <details className="detail-card task-quick">
    <summary><AlarmClock size={14} className="mr-1 inline" /> Criar lembrete</summary>
    <form action={createTask} className="decision-form mt-2">
      {applicationId && <input type="hidden" name="application_id" value={applicationId} />}
      {saleId && <input type="hidden" name="sale_id" value={saleId} />}
      <input type="hidden" name="back" value={back} />
      <div className="form-field"><label htmlFor="task-title">O que fazer</label><input id="task-title" name="title" required minLength={2} maxLength={200} placeholder="Ex.: ligar para o cliente sobre a parcela" /></div>
      <div className="form-field"><label htmlFor="task-due">Quando</label><input id="task-due" name="due_at" type="datetime-local" required /></div>
      <button className="button-primary" type="submit">Salvar lembrete</button>
    </form>
  </details>;
}
