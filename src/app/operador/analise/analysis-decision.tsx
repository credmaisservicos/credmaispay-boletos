import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { OperatorCreditDecision } from "./operator-credit-decision";
import { AdminAlert, AdminPanel } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { saveChecklistInSequence } from "@/app/actions/credit-queue";
import { storeMaxInstallments } from "@/lib/billing/payment-terms";
import { formatCents } from "@/lib/ui/labels";
import { type AnalysisView } from "./analysis-view";

export function AnalysisDecision({ view }: { view: AnalysisView }) {
  const {
    queueReturn,
    nextHref,
    application,
    company,
    customer,
    store,
    settings,
    creditExposure,
    takenByOther,
    assignee,
    canDecide,
    storeExposure,
    aiRequest,
    rate,
    today,
  } = view;
  return (
    <>
      <AdminPanel title="Decisão" description="Você decide; a IA apenas sugere." className="credit-analysis-decision-panel">
        {canDecide ? (
          <>
            {application.proposed_sale_amount_cents != null ? (
              <OperatorCreditDecision
                key={application.id}
                company={company}
                exposure={creditExposure?.[0]}
                storeExposure={storeExposure?.[0]}
                applicationId={application.id}
                customerName={customer?.full_name ?? "Cliente"}
                proposedAmount={application.proposed_sale_amount_cents}
                cashPrice={application.proposed_cash_price_cents}
                proposedEntry={application.proposed_entry_cents}
                proposedInstallmentCount={application.proposed_installment_count}
                paymentFrequency={application.proposed_payment_frequency}
                defaultAddonRateBps={rate}
                maxInstallments={storeMaxInstallments(settings, store?.segment)}
                today={today}
                validDays={Number(settings?.approval_valid_days ?? 7)}
                incomeCents={application.buyer_company ? null : (customer?.monthly_income_cents ?? null)}
                queueReturn={queueReturn}
                nextHref={nextHref}
                aiRequest={company ? null : aiRequest}
              />
            ) : (
              <AdminAlert tone="warning">O valor da venda ainda precisa ser definido com a loja antes da decisão.</AdminAlert>
            )}
          </>
        ) : (
          <AdminAlert tone={takenByOther ? "warning" : "info"}>
            {takenByOther
              ? "Outra pessoa assumiu esta ficha."
              : application.status === "submitted"
                ? "A decisão está disponível apenas para analistas e administradores."
                : "Esta solicitação não está na fila de análise."}
          </AdminAlert>
        )}
        {canDecide && application.status === "submitted" && !assignee.has(application.id) && (
          <p className="credit-analysis-hint">Ao decidir, esta ficha ficará atribuída a você.</p>
        )}
      </AdminPanel>
    </>
  );
}

/** Checklist and CPF shortcuts: they live in the facts column, next to what they check (decision is the bottom bar). */
export function AnalysisDecisionExtras({ view }: { view: AnalysisView }) {
  const { canCredit, application, company, customer, creditLimit, canDecide, checked, checklistItems, checkedCount } = view;
  if (!canDecide && !(canCredit && customer && !company)) return null;
  return (
    <AdminPanel className="is-pad credit-analysis-extras">
        {canDecide && (
          <details className="credit-analysis-checklist-fold">
            <summary>
              Checklist da análise: {checkedCount} de {checklistItems.length}
            </summary>
            <form action={saveChecklistInSequence}>
              <input type="hidden" name="application_id" value={application.id} />
              <fieldset>
                <legend>Itens conferidos</legend>
                {checklistItems.map((item) => (
                  <label key={item.key}>
                    <input type="checkbox" name="items" value={item.key} defaultChecked={checked.has(item.key)} />
                    {item.label}
                  </label>
                ))}
              </fieldset>
              <AdminSubmit className="is-secondary">Salvar checklist</AdminSubmit>
            </form>
          </details>
        )}
        {canCredit && customer && !company && (
          <div className="credit-analysis-actions-secondary">
            <Link className="a2-button is-secondary" href={cpfHref(customer.cpf)}>
              Histórico do CPF
            </Link>
            {creditLimit && <span>Limite manual · {formatCents(Number(creditLimit.limit_cents))}</span>}
          </div>
        )}
    </AdminPanel>
  );
}
