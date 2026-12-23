import Link from "next/link";
import type { Signal } from "@/lib/operator/analysis-insights";
import { OperatorCapacityPanel } from "./operator-capacity-panel";
import { OperatorAiSummary } from "./operator-ai-summary";
import { OperatorFieldAgentNote } from "./operator-field-agent-note";
import { AdminBadge, AdminPanel } from "@/components/operator/admin-ui";
import { maskCpfLastTwo } from "@/lib/ui/masks";
import { formatCents, formatCpf } from "@/lib/ui/labels";
import { type AnalysisView } from "./analysis-view";

export function AnalysisSummary({ view }: { view: AnalysisView }) {
  const {
    client,
    params,
    canCredit,
    application,
    company,
    companyRef,
    customer,
    store,
    signals,
    lastDecision,
    personalRef,
    linkedLate,
    restriction,
    precheckLines,
    review,
    age,
    commit,
    ratio,
  } = view;
  return (
    <>
      <AdminPanel
        title="Resumo"
        description="Fatos principais da ficha."
        actions={
          !company && customer && personalRef ? (
            <Link className="a2-button is-secondary" href={"/operador/consultas?ref=" + personalRef}>
              Consultar CPF
            </Link>
          ) : undefined
        }
        className="analysis-summary-card"
      >
        {!company && <OperatorAiSummary review={review} prechecks={precheckLines} embedded />}
        <div className="analysis-summary-person">
          <strong>{customer?.full_name ?? company?.legal_name ?? "Cliente"}</strong>
          <span>
            {age !== null ? `${age} anos · ` : ""}
            {customer?.city ? `${customer.city}/${customer.state ?? ""}` : "Cidade não informada"}
          </span>
          {customer && <span>CPF {canCredit ? formatCpf(customer.cpf) : maskCpfLastTwo(customer.cpf)}</span>}
        </div>
        <dl className="credit-analysis-data analysis-summary-data">
          <div>
            <dt>Renda mensal declarada</dt>
            <dd>{customer?.monthly_income_cents ? formatCents(customer.monthly_income_cents) : "Não informada"}</dd>
          </div>
          <div>
            <dt>Proposta</dt>
            <dd>
              {application.proposed_sale_amount_cents == null
                ? "Valor a definir"
                : `${formatCents(application.proposed_sale_amount_cents)} · ${application.proposed_installment_count}× ${formatCents(application.proposed_installment_cents)} · ${Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "sem entrada"}`}
            </dd>
          </div>
          {application.sale_description && (
            <div>
              <dt>Produto</dt>
              <dd>{application.sale_description}</dd>
            </div>
          )}
          <div>
            <dt>Loja</dt>
            <dd>{store?.name ?? "Loja não informada"}</dd>
          </div>
          {application.store_notes && (
            <div>
              <dt>Nota da loja</dt>
              <dd>{application.store_notes}</dd>
            </div>
          )}
        </dl>
        {application.origin === "online_form" && <span className="analysis-origin-tag">Ficha online · termos estimados</span>}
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
        {!company && (
          <details className="analysis-folded-section">
            <summary>
              Sinais
              {((signals as Signal[] | null) ?? []).length + (restriction ? 1 : 0) + linkedLate.length
                ? ` (${((signals as Signal[] | null) ?? []).length + (restriction ? 1 : 0) + linkedLate.length})`
                : ": nenhum"}
            </summary>
            <ul>
              {restriction && (
                <li>
                  <AdminBadge tone="warning">Lista interna</AdminBadge> {restriction.reason}
                </li>
              )}
              {linkedLate.map((link) => (
                <li key={link.other}>
                  <AdminBadge tone="warning">Vínculo em atraso</AdminBadge> {formatCpf(link.other)} · {formatCents(link.overdue)}
                </li>
              ))}
              {((signals ?? []) as Signal[]).map((signal) => (
                <li key={signal.kind}>{signal.text}</li>
              ))}
            </ul>
          </details>
        )}
      </AdminPanel>
      {!company && (
        <details className="analysis-capacity-fold" open={Boolean(params.capacidade && params.capacidade !== "ok")}>
          <summary>Capacidade de pagamento</summary>
          <OperatorCapacityPanel
            client={client}
            applicationId={application.id}
            canCredit={canCredit}
            back="analise"
            notice={params.capacidade}
          />
        </details>
      )}

      {company && (
        <AdminPanel title="Crédito da empresa" description="Confira a titularidade dos extratos e os poderes de representação.">
          <strong>{company.legal_name}</strong>
          <p>
            CNPJ {company.cnpj} · Representante: {customer?.full_name ?? "Não identificado"}
          </p>
          {canCredit && companyRef && (
            <Link className="a2-button is-secondary" href={"/operador/consultas?ref=" + companyRef}>
              Consultar CNPJ
            </Link>
          )}
        </AdminPanel>
      )}
      <OperatorFieldAgentNote client={client} applicationId={application.id} />
    </>
  );
}
