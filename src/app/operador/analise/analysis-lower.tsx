import Link from "next/link";
import { AdminPanel } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { addApplicationInternalNote } from "@/app/actions/credit-queue";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";
import { type AnalysisView } from "./analysis-view";

export function AnalysisLower({ view }: { view: AnalysisView }) {
  const { user, canCredit, application, company, customer, lastDecision, noteRows, operatorName, personalRef, age, commit, ratio } = view;
  return (
    <>
      <div className="credit-analysis-lower-grid">
        <AdminPanel
          className="credit-analysis-customer"
          title={company ? "Representante" : "Dados do cliente"}
          actions={
            !company && customer && personalRef ? (
              <Link className="a2-button is-secondary" href={"/operador/consultas?ref=" + personalRef}>
                Consultar CPF
              </Link>
            ) : undefined
          }
          description={
            (age !== null ? age + " anos · " : "") +
            (!company ? (customer?.occupation ?? "Profissão não informada") + " · " : "") +
            (customer?.city ? customer.city + "/" + (customer.state ?? "") : "Cidade não informada")
          }
        >
          <dl className="credit-analysis-data">
            <div>
              <dt>CPF</dt>
              <dd>{customer ? (canCredit ? formatCpf(customer.cpf) : maskCpfLastTwo(customer.cpf)) : "—"}</dd>
            </div>
            <div>
              <dt>Renda mensal informada</dt>
              <dd>{customer?.monthly_income_cents ? formatCents(customer.monthly_income_cents) : "Não informada"}</dd>
            </div>
            <div>
              <dt>Proposta</dt>
              <dd>
                {application.proposed_sale_amount_cents == null
                  ? "valor a definir com a loja"
                  : `${formatCents(application.proposed_sale_amount_cents)} · ${application.proposed_installment_count}× ${formatCents(application.proposed_installment_cents)}`}
              </dd>
            </div>
            <div>
              <dt>Entrada</dt>
              <dd>{Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "Sem entrada"}</dd>
            </div>
            {application.sale_description && (
              <div>
                <dt>Produto</dt>
                <dd>{application.sale_description}</dd>
              </div>
            )}
            {application.store_notes && (
              <div>
                <dt>Nota da loja</dt>
                <dd>{application.store_notes}</dd>
              </div>
            )}
          </dl>
          {!company && ratio !== null && (
            <div className="credit-analysis-commitment">
              <p>
                <span>Comprometimento estimado da renda</span>
                <strong>{Math.round(ratio * 100)}%</strong>
              </p>
              <span className="credit-analysis-meter" aria-hidden="true">
                <i style={{ width: Math.min(100, Math.round(ratio * 100)) + "%" }} />
              </span>
              <small>
                {commit?.income_cents
                  ? "Parcela de " +
                    formatCents(Number(commit.proposed_monthly_cents)) +
                    " sobre renda de " +
                    formatCents(Number(commit.income_cents))
                  : "Renda ainda não confirmada"}
              </small>
            </div>
          )}
          {lastDecision && (
            <p className="credit-analysis-last-decision">
              Última decisão:{" "}
              {({ approved: "aprovada", rejected: "recusada", needs_information: "pedido de informações" } as Record<string, string>)[
                lastDecision.action
              ] ?? lastDecision.action}
              {lastDecision.reason ? " · " + lastDecision.reason : ""}
            </p>
          )}
        </AdminPanel>

        <details className="analysis-note-fold">
          <summary>Nota interna · {(noteRows ?? []).length}</summary>
          <AdminPanel title="Nota interna" description="Só a equipe CredCompras vê estas notas." className="credit-analysis-note">
            {(noteRows ?? []).length > 0 && (
              <ol className="credit-analysis-notes">
                {((noteRows ?? []) as { id: string; body: string; created_at: string; author_id: string }[]).slice(0, 3).map((note) => (
                  <li key={note.id}>
                    <strong>
                      {note.author_id === user.id ? "Você" : (operatorName.get(note.author_id) ?? "Operador")} ·{" "}
                      {formatDateTime(note.created_at)}
                    </strong>
                    <p>{note.body}</p>
                  </li>
                ))}
              </ol>
            )}
            <form action={addApplicationInternalNote} id="analysis-note">
              <input type="hidden" name="application_id" value={application.id} />
              <label className="a2-field">
                <span className="screen-reader-only">Nova nota</span>
                <textarea name="body" rows={2} maxLength={2000} required placeholder="Contato ou informação útil para a equipe." />
              </label>
              <AdminSubmit className="is-secondary">Adicionar nota</AdminSubmit>
            </form>
          </AdminPanel>
        </details>
      </div>
    </>
  );
}
