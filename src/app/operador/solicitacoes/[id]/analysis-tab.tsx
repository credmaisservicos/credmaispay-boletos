import { ModalAction } from "@/components/modal-action";
import { maskCep, maskPhone } from "@/lib/ui/masks";
import Link from "next/link";
import { FileText, MessageSquare, ReceiptText } from "lucide-react";
import { cancelApplication } from "@/app/actions/cancellations";
import { CancelForm } from "@/components/cancel-form";
import { DecisionForm } from "@/components/decision-form";
import { CompanyCreditContext } from "@/components/operator/company-approval";
import { AssignmentCard, ChecklistCard, NotesCard, ReopenCard } from "@/components/operator/analysis-tools";
import { DocumentPreview } from "@/components/operator/document-preview";
import { documentSrc } from "@/lib/preview/document-src.mjs";
import { IdentityLinkForm } from "@/components/identity-link-form";
import { VerificationCard, type VerificationRow } from "@/components/verification-card";
import { flagDocument } from "@/app/actions/improvements";
import { formatInstallmentBreakdown, frequencyLabel, paymentComposition, storeMaxInstallments } from "@/lib/billing/payment-terms";
import { confirmCreditSecondReview } from "@/app/actions/improvements";
import { PendingSubmit } from "@/components/pending-submit";
import { AnalysisInsights, type Commitment, type Signal } from "@/components/operator/analysis-insights";
import { BureauCard } from "@/components/operator/bureau-card";
import { CapacityCard } from "@/components/operator/capacity-card";
import { AiReviewCard, type AiReview } from "@/components/operator/ai-review-card";
import { DocumentPrecheckNote } from "@/components/document-precheck-note";
import { FieldAgentNote } from "@/components/operator/field-agent-note";
import { APPLICATION_STATUS_LABELS, formatCents, formatCpf, formatDateTime, formatDay, formatStatementMonths } from "@/lib/ui/labels";
import { type DetailView, DECISION_LABELS, Data } from "./detail-view";

export function AnalysisTab({ view }: { view: DetailView }) {
  const {
    preview,
    client,
    user,
    application,
    query,
    customer,
    store,
    sale,
    commitment,
    signals,
    openedDocuments,
    assignment,
    checklist,
    notes,
    aiReview,
    verifications,
    canCredit,
    singleMode,
    tab,
    inReview,
    waitingStore,
    canDecide,
    today,
    creditExposure,
    storeExposure,
    settings,
    secondReview,
    secondReviewError,
    decision,
    queueReturn,
    company,
    companyRef,
    documentLabel,
    requestedLabel,
    flagByDocument,
    precheckOf,
    previousVersion,
    activeDocuments,
    precheckLines,
    aiRequest,
    replacedDocuments,
    statementCount,
    flaggedCount,
    identityCaptureAvailable,
    income,
    defaultRate,
    pendingRequest,
    requestedDocuments,
    requestDocuments,
    tabHref,
  } = view;
  return (
    <>
      {tab === "analise" && (
        <>
          {waitingStore && (
            <section className="detail-card sd-pending" id="pendencia" tabIndex={-1} aria-labelledby="sd-pending-title">
              <h2 id="sd-pending-title">Aguardando complemento da loja</h2>
              <p>
                {pendingRequest ? `Pedido enviado em ${formatDateTime(pendingRequest.created_at)}. ` : ""}A ficha volta à fila de análise
                quando a loja reenviar a solicitação.
              </p>
              {pendingRequest?.reason && <p className="sd-request-reason">{pendingRequest.reason}</p>}
              {requestedDocuments.length > 0 ? (
                <ul className="sd-requested-documents" aria-label="Documentos solicitados">
                  {requestedDocuments.map((type) => (
                    <li key={type}>{requestedLabel(type)}</li>
                  ))}
                </ul>
              ) : null}
              <Link className="a2-button is-secondary" href={`${tabHref("conversa")}#conversa`}>
                <MessageSquare size={14} aria-hidden="true" />
                Acompanhar conversa
              </Link>
            </section>
          )}
          <div className="sd-analysis-layout">
            <section className="sd-analysis-group" aria-labelledby="sd-analysis-summary-title">
              <h2 className="sd-analysis-section-title" id="sd-analysis-summary-title">
                Resumo da solicitação
              </h2>
              <div className="sd-analysis-overview">
                <section className="detail-card">
                  <h2>Proposta da loja</h2>
                  <p>
                    {application.origin === "online_form"
                      ? "Ficha online · termos estimados"
                      : application.sale_description || "Venda parcelada"}
                  </p>
                  <div className="detail-data-grid">
                    <Data
                      label={application.proposed_cash_price_cents != null ? "Preço no crediário antes dos juros" : "Valor da venda"}
                      value={
                        application.proposed_sale_amount_cents == null
                          ? "valor a definir com a loja"
                          : formatCents(application.proposed_sale_amount_cents)
                      }
                    />
                    <Data
                      label="Entrada"
                      value={Number(application.proposed_entry_cents) > 0 ? formatCents(application.proposed_entry_cents) : "Sem entrada"}
                    />
                    {application.proposed_sale_amount_cents != null &&
                      paymentComposition({
                        saleAmountCents: application.proposed_sale_amount_cents,
                        entryCents: application.proposed_entry_cents,
                        cashPriceCents: application.proposed_cash_price_cents,
                      }).map(({ label, cents }) => <Data key={label} label={label} value={formatCents(cents)} />)}
                    <Data
                      label="Parcelamento proposto"
                      value={
                        application.proposed_sale_amount_cents == null
                          ? "A definir com a loja"
                          : `${application.proposed_installment_count} × ${formatCents(application.proposed_installment_cents)} · ${frequencyLabel(application.proposed_payment_frequency)}`
                      }
                    />
                    {application.proposed_sale_amount_cents != null && (
                      <Data label="Primeiro vencimento" value={formatDay(application.proposed_first_due_on)} />
                    )}
                    {!company && <Data label="Renda mensal informada" value={income == null ? "—" : formatCents(income)} />}
                  </div>
                </section>
                <section className="detail-card">
                  <h2>{company ? "Ficha do representante" : "Ficha do cliente"}</h2>
                  <p>Dados enviados pela loja {store?.name ?? ""}. A decisão é sempre manual.</p>
                  <div className="detail-data-grid">
                    <Data label="CPF" value={formatCpf(customer.cpf)} />
                    <Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} />
                    <Data label="Telefone" value={customer.phone ? maskPhone(customer.phone) : customer.phone} />
                    <Data label="E-mail" value={customer.email} />
                    <Data
                      label="Endereço"
                      value={[customer.address_line, customer.address_number ?? "s/n", customer.address_complement]
                        .filter(Boolean)
                        .join(", ")}
                    />
                    <Data
                      label="Bairro / cidade"
                      value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")}
                    />
                    {!company && <Data label="Profissão" value={customer.occupation ?? "—"} />}
                    <Data label="CEP" value={customer.postal_code ? maskCep(customer.postal_code) : "—"} />
                  </div>
                </section>
              </div>
            </section>

            <div className="sd-analysis-documents">
              {company && <CompanyCreditContext company={company} representative={customer.full_name} queryRef={companyRef} />}
              <section className="detail-card sd-documents" id="documentos" tabIndex={-1} aria-labelledby="sd-documents-title">
                <h2 id="sd-documents-title">Documentos para conferência</h2>
                <p>
                  {activeDocuments.length} {activeDocuments.length === 1 ? "arquivo ativo" : "arquivos ativos"} · extratos de{" "}
                  {statementCount} de 3 meses{flaggedCount > 0 ? ` · ${flaggedCount} com problema` : ""}. Cada abertura é auditada.
                </p>
                {inReview && openedDocuments === 0 && activeDocuments.length > 0 && (
                  <p className="status-explainer">Nenhum documento desta solicitação foi aberto ainda.</p>
                )}
                {activeDocuments.length > 0 ? (
                  <ul className="documents-list-light sd-document-list" role="list">
                    {activeDocuments.map((document) => {
                      const flag = flagByDocument.get(document.id);
                      const before = previousVersion(document);
                      const label = `${documentLabel(document.document_type)}${document.document_type === "bank_statement" && document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`;
                      return (
                        <li key={document.id} className={`doc-item sd-doc-row ${flag ? "is-flagged" : ""}`}>
                          <div className="sd-doc-main">
                            <h3 className="document-link-main">
                              <FileText size={16} aria-hidden="true" />
                              <span>{label}</span>
                              {flag && <em className="sd-doc-flag">Com problema</em>}
                            </h3>
                            {flag && <small className="document-flag">Problema informado à loja: {flag.issue}</small>}
                            <DocumentPrecheckNote precheck={precheckOf.get(document.id)} compact />
                            {before && (
                              <small className="document-resent">
                                Reenviado em {formatDateTime(document.created_at)} ·{" "}
                                {before.storage_removed_at ? (
                                  <span>versão anterior removida pela política de retenção</span>
                                ) : (
                                  <a
                                    className="table-link action-control"
                                    href={documentSrc(before.id, document.mime_type, preview)}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={`Ver versão anterior de ${label} em nova aba (${formatDateTime(before.created_at)})`}
                                  >
                                    Ver versão anterior
                                  </a>
                                )}
                              </small>
                            )}
                          </div>
                          <div className="sd-doc-actions">
                            <DocumentPreview id={document.id} mime={document.mime_type} label={label} preview={preview} />
                            <a
                              className="a2-button is-secondary"
                              href={documentSrc(document.id, document.mime_type, preview)}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Abrir em nova aba: ${label}`}
                            >
                              Abrir em nova aba
                            </a>
                            {canCredit && (
                              <ModalAction
                                label={flag ? "Alterar problema" : "Marcar problema"}
                                title={flag ? "Alterar problema do documento" : "Marcar problema no documento"}
                                subtitle={label}
                                triggerClassName="a2-button is-quiet"
                              >
                                <form action={flagDocument} className="boleto-form">
                                  <input type="hidden" name="application_id" value={application.id} />
                                  <input type="hidden" name="document_id" value={document.id} />
                                  <label>
                                    Problema (a loja vê)
                                    <input
                                      name="issue"
                                      maxLength={300}
                                      defaultValue={flag?.issue ?? ""}
                                      placeholder="Ex.: arquivo ilegível, cortado ou de outra pessoa"
                                    />
                                  </label>
                                  <button className="a2-button" type="submit">
                                    {flag ? "Salvar (vazio remove)" : "Marcar problema"}
                                  </button>
                                </form>
                              </ModalAction>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="text-[13px] text-muted">Nenhum documento ativo.</p>
                )}
                {canCredit && (inReview || waitingStore) && (
                  <div className="mt-3">
                    <h3 className="insights-title">Conferência de identidade</h3>
                    <IdentityLinkForm applicationId={application.id} canCapture={identityCaptureAvailable} />
                  </div>
                )}
                {replacedDocuments.length > 0 && (
                  <details className="mt-3">
                    <summary className="disclosure-button">Histórico de arquivos ({replacedDocuments.length})</summary>
                    <ul className="documents-list-light sd-document-list" role="list">
                      {replacedDocuments.map((document) => {
                        const label = `${documentLabel(document.document_type)}${document.statement_month ? ` · ${formatStatementMonths(document)}` : ""}`;
                        return (
                          <li key={document.id} className="sd-old-document">
                            {document.storage_removed_at ? (
                              <>
                                <strong>
                                  {label} · {document.file_name}
                                </strong>
                                <small>Arquivo removido pela política de retenção em {formatDateTime(document.storage_removed_at)}.</small>
                              </>
                            ) : (
                              <a
                                className="table-link action-control"
                                href={documentSrc(document.id, document.mime_type ?? "application/pdf", preview)}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {label} · {formatDateTime(document.created_at)} (nova aba)
                              </a>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </details>
                )}
              </section>
              <ChecklistCard
                applicationId={application.id}
                checked={(checklist?.items as string[] | undefined) ?? []}
                updatedAt={checklist?.updated_at ?? null}
                canEdit={canCredit}
                company={Boolean(company)}
              />
            </div>

            <section className="sd-analysis-group" aria-labelledby="sd-analysis-context-title">
              <h2 className="sd-analysis-section-title" id="sd-analysis-context-title">
                Análise complementar
              </h2>
              <div className="sd-analysis-flow">
                <NotesCard
                  applicationId={application.id}
                  notes={(notes ?? []).map((note) => ({
                    id: note.id,
                    body: note.body,
                    created_at: note.created_at,
                    mine: note.author_id === user.id,
                  }))}
                />
                {decision && decision.id !== pendingRequest?.id && (
                  <section className="detail-card">
                    <h2>Última decisão</h2>
                    <p>
                      {DECISION_LABELS[decision.action] ?? decision.action} em {formatDateTime(decision.created_at)}.
                    </p>
                    {decision.action === "approved" && (
                      <div className="detail-data-grid mb-4">
                        <Data label="Valor aprovado" value={formatCents(decision.approved_sale_amount_cents)} />
                        <Data
                          label="Entrada aprovada"
                          value={Number(decision.approved_entry_cents) > 0 ? formatCents(decision.approved_entry_cents) : "Sem entrada"}
                        />
                        <Data
                          label="Frequência"
                          value={frequencyLabel(decision.approved_payment_frequency ?? application.proposed_payment_frequency)}
                        />
                        <Data
                          label="Acréscimo por parcela"
                          value={`${(decision.approved_addon_rate_bps / 100).toFixed(2).replace(".", ",")}%`}
                        />
                        <Data
                          label="Parcelamento"
                          value={formatInstallmentBreakdown(
                            decision.approved_installment_count,
                            decision.approved_total_installments_cents,
                            formatCents,
                          )}
                        />
                        <Data label="Total das parcelas" value={formatCents(decision.approved_total_installments_cents)} />
                        {paymentComposition({
                          saleAmountCents: decision.approved_sale_amount_cents,
                          entryCents: decision.approved_entry_cents,
                          cashPriceCents: application.proposed_cash_price_cents,
                          totalInstallmentsCents: decision.approved_total_installments_cents,
                        }).map(({ label, cents }) => (
                          <Data key={label} label={label} value={formatCents(cents)} />
                        ))}
                        <Data label="Validade" value={formatDay(decision.valid_until)} />
                      </div>
                    )}
                    {decision.action === "approved" && (
                      <p className="status-explainer !mt-0 mb-2">
                        Em relação à proposta: valor{" "}
                        {Number(decision.approved_sale_amount_cents) === Number(application.proposed_sale_amount_cents)
                          ? "igual"
                          : `${formatCents(Number(decision.approved_sale_amount_cents))} (proposta ${formatCents(Number(application.proposed_sale_amount_cents))})`}{" "}
                        · entrada{" "}
                        {Number(decision.approved_entry_cents) === Number(application.proposed_entry_cents)
                          ? "igual"
                          : `${formatCents(Number(decision.approved_entry_cents))} (proposta ${formatCents(Number(application.proposed_entry_cents))})`}{" "}
                        · parcelas{" "}
                        {decision.approved_installment_count === application.proposed_installment_count
                          ? "iguais"
                          : `${decision.approved_installment_count}x (proposta ${application.proposed_installment_count}x)`}
                        .
                      </p>
                    )}
                    <div className="decision-reason">
                      {decision.reason || (decision.action === "approved" ? "Proposta aprovada." : "Sem observação adicional.")}
                    </div>
                    {sale && (
                      <Link href={`/crediario/carnes/${sale.id}`} className="a2-button is-secondary mt-3">
                        <ReceiptText size={14} /> Abrir carnê da venda
                      </Link>
                    )}
                  </section>
                )}
                {canCredit && (secondReview || (!preview && secondReviewError) || query.erro === "revisao2") && (
                  <section className="detail-card" id="revisao2">
                    <h2>Segunda revisão de crédito</h2>
                    {query.revisao2 && secondReview?.confirmed_at && <p role="status">Segunda revisão registrada.</p>}
                    {query.erro === "revisao2" && (
                      <p className="form-error" role="alert">
                        Não foi possível registrar a revisão. Confira a decisão atual e tente novamente.
                      </p>
                    )}
                    {!preview && secondReviewError && (
                      <p className="form-error" role="alert">
                        Não foi possível consultar a segunda revisão. Atualize a página.
                      </p>
                    )}
                    {secondReview?.confirmed_at ? (
                      <p>Conferência registrada em {formatDateTime(secondReview.confirmed_at)}.</p>
                    ) : (
                      secondReview && (
                        <p>Conferência pendente de outro analista. Limite aplicável: {formatCents(secondReview.threshold_cents)}.</p>
                      )
                    )}
                    {secondReview?.can_confirm && !preview && (
                      <form action={confirmCreditSecondReview} className="sd-form">
                        <input type="hidden" name="application_id" value={application.id} />
                        <input type="hidden" name="decision_id" value={secondReview.decision_id} />
                        {query.queue_return && <input type="hidden" name="queue_return" value={queueReturn} />}
                        <div className="form-field">
                          <label htmlFor="second-review-note">Observação (opcional)</label>
                          <textarea id="second-review-note" name="note" maxLength={500} rows={2} />
                        </div>
                        <PendingSubmit className="a2-button is-primary" pendingLabel="Registrando…">
                          Confirmar segunda revisão
                        </PendingSubmit>
                      </form>
                    )}
                  </section>
                )}
                {!company && ["submitted", "in_review", "needs_information"].includes(application.status) && (
                  <AnalysisInsights commitment={commitment as Commitment | null} signals={(signals ?? []) as Signal[]} />
                )}
                {!company && <AiReviewCard review={aiReview as AiReview | null} prechecks={precheckLines} />}
                {!company && (
                  <CapacityCard
                    client={client}
                    applicationId={application.id}
                    canCredit={canCredit}
                    back="detalhe"
                    notice={query.capacidade}
                  />
                )}
                {!company && (
                  <BureauCard client={client} applicationId={application.id} canCredit={canCredit} back="detalhe" notice={query.bureau} />
                )}
                <FieldAgentNote client={client} applicationId={application.id} />
                {["approved", "sale_completed"].includes(application.status) && (
                  <VerificationCard
                    applicationId={application.id}
                    rows={(verifications ?? []) as VerificationRow[]}
                    canSend={false}
                    query={{}}
                  />
                )}
                {!singleMode && ["submitted", "in_review"].includes(application.status) && (
                  <AssignmentCard
                    applicationId={application.id}
                    assignedToMe={assignment?.user_id === user.id}
                    assignedToOther={Boolean(assignment && assignment.user_id !== user.id)}
                    assignedAt={assignment?.assigned_at ?? null}
                    canEdit={canCredit}
                    userId={user.id}
                  />
                )}
                {application.status === "rejected" && canCredit && <ReopenCard applicationId={application.id} />}
                {["draft", "submitted", "in_review", "needs_information", "approved"].includes(application.status) && (
                  <section className="detail-card">
                    <CancelForm
                      action={cancelApplication}
                      hidden={{ application_id: application.id }}
                      summary="Cancelar solicitação"
                      warning="Encerra a solicitação sem decisão de crédito (ex.: cliente desistiu). Fica registrado com o motivo."
                      button="Cancelar solicitação"
                      reasons={[
                        "Cliente desistiu da compra",
                        "Loja pediu o cancelamento",
                        "Solicitação duplicada",
                        "Dados enviados com erro",
                        "Outro motivo",
                      ]}
                    />
                  </section>
                )}
              </div>
            </section>

            <section className="sd-analysis-group sd-analysis-decision" aria-label="Decisão da solicitação">
              {canDecide && application.proposed_sale_amount_cents != null && (
                <DecisionForm
                  key={`${application.id}:${requestDocuments}`}
                  requestDocuments={requestDocuments}
                  queueReturn={query.queue_return ? queueReturn : undefined}
                  company={company}
                  exposure={creditExposure?.[0]}
                  storeExposure={storeExposure?.[0]}
                  applicationId={application.id}
                  proposedAmount={application.proposed_sale_amount_cents}
                  cashPrice={application.proposed_cash_price_cents}
                  proposedEntry={application.proposed_entry_cents}
                  proposedInstallmentCount={application.proposed_installment_count}
                  paymentFrequency={application.proposed_payment_frequency}
                  defaultAddonRateBps={defaultRate}
                  maxInstallments={storeMaxInstallments(settings, store?.segment)}
                  today={today}
                  validDays={Number(settings?.approval_valid_days ?? 7)}
                  aiRequest={company ? null : aiRequest}
                />
              )}
              {canDecide && application.proposed_sale_amount_cents == null && (
                <section className="detail-card">
                  <h2>Decisão de crédito</h2>
                  <p>O valor da venda ainda precisa ser definido com a loja antes da decisão.</p>
                </section>
              )}
              {inReview && !canDecide && (
                <section className="detail-card" id="analise" tabIndex={-1}>
                  <h2>Decisão de crédito</h2>
                  <p>
                    {canCredit
                      ? "A solicitação está com outro analista. Somente ele ou um administrador pode registrar a decisão."
                      : "A análise de crédito é feita por analistas e administradores."}
                  </p>
                </section>
              )}
              {!inReview && (
                <section className="detail-card" id="analise" tabIndex={-1}>
                  <h2>{waitingStore ? "Decisão em espera" : "Análise encerrada"}</h2>
                  <p>
                    {waitingStore
                      ? "A decisão fica disponível quando a loja reenviar a solicitação."
                      : `Situação atual: ${APPLICATION_STATUS_LABELS[application.status] ?? application.status}.`}
                  </p>
                </section>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
