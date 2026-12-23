import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { setCreditLimit } from "@/app/actions/improvements";
import { addCpfRestrictionDetailed } from "@/app/actions/credit-lists";
import { RESTRICTION_CATEGORIES } from "@/lib/operator/restriction-csv.mjs";
import { grantPreapproval } from "@/app/actions/preapprovals";
import { APPLICATION_STATUS_LABELS, AUDIT_EVENT_LABELS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { type AnalysisView } from "./analysis-view";

export function AnalysisTools({ view }: { view: AnalysisView }) {
  const { user, canCredit, company, customer, events, operatorName, restriction, creditLimit, earlier, earlierStoreName, back, today } =
    view;
  return (
    <>
      <details className="credit-analysis-tools">
        <summary>
          Histórico e ações do CPF · {earlier.length} compras · {(events ?? []).length} eventos
        </summary>
        <div className="credit-analysis-tools-grid">
          <section>
            <h3>Compras anteriores · {earlier.length}</h3>
            {earlier.length ? (
              <ul className="credit-analysis-history">
                {earlier.map((row) => (
                  <li key={row.id}>
                    <Link href={"/operador/solicitacoes/" + row.id}>
                      <strong>
                        {formatCents(row.proposed_sale_amount_cents)} · {APPLICATION_STATUS_LABELS[row.status] ?? row.status}
                      </strong>
                      <small>
                        {earlierStoreName.get(row.store_id) ?? "Loja"} · {row.protocol} · {formatDay(row.created_at.slice(0, 10))}
                      </small>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nenhuma ficha anterior deste CPF.</p>
            )}
            {canCredit && customer && (
              <Link className="credit-analysis-more" href={cpfHref(customer.cpf)}>
                Ver histórico completo do CPF
              </Link>
            )}
          </section>
          <section>
            <h3>Eventos registrados · {(events ?? []).length}</h3>
            {(events ?? []).length ? (
              <ol className="credit-analysis-events">
                {(events ?? []).map((event) => (
                  <li key={event.id}>
                    <time>{formatDateTime(event.created_at)}</time>
                    <span>
                      {AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}
                      {event.actor_id === user.id
                        ? " · você"
                        : event.actor_id && operatorName.has(event.actor_id)
                          ? " · " + operatorName.get(event.actor_id)
                          : ""}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p>Nenhum evento registrado.</p>
            )}
          </section>
          {canCredit && customer && !company && (
            <section>
              <h3>Ações do CPF</h3>
              <p>
                {creditLimit
                  ? "Limite manual: " +
                    formatCents(Number(creditLimit.limit_cents)) +
                    (creditLimit.reason ? " · " + creditLimit.reason : "")
                  : "Sem limite manual"}
                {restriction ? " · Restrição: " + restriction.reason : ""}
              </p>
              <div className="credit-analysis-cpf-tools">
                <details>
                  <summary>Incluir na lista de restrição</summary>
                  <form action={addCpfRestrictionDetailed}>
                    <input type="hidden" name="cpf" value={customer.cpf} />
                    <input type="hidden" name="back" value={back} />
                    <label className="a2-field">
                      Categoria
                      <select name="category" defaultValue="outro">
                        {Object.entries(RESTRICTION_CATEGORIES).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="a2-field">
                      Motivo
                      <textarea name="reason" rows={2} minLength={5} maxLength={500} required />
                    </label>
                    <label className="a2-field">
                      Validade
                      <input name="expires_on" type="date" min={todayInBrazil(1)} />
                    </label>
                    <AdminSubmit className="is-primary">Incluir aviso</AdminSubmit>
                  </form>
                </details>
                <details>
                  <summary>Definir limite do CPF</summary>
                  <form action={setCreditLimit}>
                    <input type="hidden" name="cpf" value={customer.cpf} />
                    <input type="hidden" name="return_to" value={back} />
                    <label className="a2-field">
                      Limite (R$)
                      <input
                        name="limit"
                        inputMode="decimal"
                        defaultValue={creditLimit ? (Number(creditLimit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""}
                      />
                    </label>
                    <label className="a2-field">
                      Motivo
                      <input name="reason" maxLength={300} defaultValue={creditLimit?.reason ?? ""} />
                    </label>
                    <AdminSubmit className="is-primary">Salvar limite</AdminSubmit>
                  </form>
                  {creditLimit && (
                    <details>
                      <summary>Remover limite manual</summary>
                      <form action={setCreditLimit}>
                        <input type="hidden" name="cpf" value={customer.cpf} />
                        <input type="hidden" name="return_to" value={back} />
                        <input type="hidden" name="remove" value="1" />
                        <label>
                          <input type="checkbox" required /> Confirmo remover o limite manual deste CPF.
                        </label>
                        <AdminSubmit className="is-secondary">Remover limite</AdminSubmit>
                      </form>
                    </details>
                  )}
                </details>
                <details>
                  <summary>Conceder pré-aprovado</summary>
                  <form action={grantPreapproval}>
                    <input type="hidden" name="cpf" value={customer.cpf} />
                    <input type="hidden" name="return_to" value={back} />
                    <label className="a2-field">
                      Valor (R$)
                      <input name="amount" inputMode="decimal" required />
                    </label>
                    <label className="a2-field">
                      Máximo de parcelas
                      <input name="max_installments" type="number" min={1} max={24} />
                    </label>
                    <label className="a2-field">
                      Válido até
                      <input name="valid_until" type="date" required min={today} max={todayInBrazil(366)} />
                    </label>
                    <label className="a2-field">
                      Observação interna
                      <input name="note" maxLength={300} />
                    </label>
                    <p>Cada compra do cliente ainda passa pela análise.</p>
                    <AdminSubmit className="is-primary">Conceder pré-aprovação</AdminSubmit>
                  </form>
                </details>
              </div>
            </section>
          )}
        </div>
      </details>
    </>
  );
}
