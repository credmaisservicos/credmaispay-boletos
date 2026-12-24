import { ModalAction } from "@/components/modal-action";
import { AsaasBoletoForm } from "@/components/billing/asaas-boleto-form";
import { SignatureCard } from "@/components/store/signature-card";
import { registerInstallmentBoleto } from "@/app/actions/applications";
import { cancelInstallment, cancelSale } from "@/app/actions/cancellations";
import { writeOffInstallment } from "@/app/actions/compliance";
import { reverseWriteOff } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { CancelForm } from "@/components/cancel-form";
import { EntryChargeCard, type EntrySale } from "@/components/billing/entry-charge-card";
import { AgreementCard } from "@/components/billing/agreement-card";
import { AgreementForm } from "@/components/billing/agreement-form";
import { addDays } from "@/lib/ui/dates";
import { PortalLinkCard } from "@/components/billing/portal-link-card";
import { ContractCard, type SaleContract } from "@/components/billing/contract-card";
import { ManualPaymentForm } from "@/components/billing/manual-payment-form";
import { ReversePaymentForm } from "@/components/billing/reverse-payment-form";
import { CANCEL_BLOCKED, SALE_CANCEL_REASONS, SaleCancellationEffect, type SaleCancellationPreview } from "@/components/cancel-form";
import { formatCents, formatDateTime, formatDay, installmentDisplay } from "@/lib/ui/labels";
import { type DetailView } from "./detail-view";

export function SaleTab({ view }: { view: DetailView }) {
  const {
    client,
    application,
    customer,
    sale,
    canFinance,
    tab,
    today,
    installments,
    automatic,
    contractRow,
    contractError,
    payoffs,
    portalLink,
    cancellationPreview,
    cancelBlocker,
    agreement,
    policy,
    erro,
    openInstallments,
    writeOffCutoff,
    ledger,
  } = view;
  return (
    <>
      {tab === "venda" && sale && (
        <>
          {ledger}
          <div className="sd-grid">
            <div className="sd-col">
              {sale && (
                <section className="detail-card" id="venda">
                  <h2>Parcelas e boletos</h2>
                  <p>
                    Os boletos são emitidos em nome da CredCompras e o carnê sai automaticamente depois do aceite do contrato. Registre aqui
                    o link e a linha digitável só se a emissão estiver pendente ou tiver falhado.
                  </p>
                  <div className="overflow-x-auto">
                    <table className="installment-table min-w-[760px]">
                      <thead>
                        <tr>
                          <th>Parcela</th>
                          <th>Vencimento</th>
                          <th>Valor</th>
                          <th>Situação</th>
                          <th>Boleto</th>
                          <th>Pagamento</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(installments ?? []).map((item) => {
                          const display = installmentDisplay(item.status, item.due_on, today);
                          const href =
                            typeof item.boleto_url === "string" && item.boleto_url.startsWith("https://") ? item.boleto_url : null;
                          return (
                            <tr key={item.id}>
                              <td>
                                {item.installment_number}/{sale.installment_count}
                              </td>
                              <td>{formatDay(item.due_on)}</td>
                              <td className="font-bold">{formatCents(item.amount_cents)}</td>
                              <td>
                                {item.agreement_id ? (
                                  <span className="sd-status is-review">Renegociada</span>
                                ) : (
                                  <span className={`sd-status ${display.tone.replace("status-", "is-")}`}>{display.label}</span>
                                )}
                                {item.written_off_at && (
                                  <span className="sd-status is-danger ml-1" title={`Em ${formatDateTime(item.written_off_at)}`}>
                                    baixada como perda
                                  </span>
                                )}
                              </td>
                              <td>
                                {href ? (
                                  <>
                                    <a className="table-link action-control" href={href} target="_blank" rel="noreferrer">
                                      Abrir boleto
                                    </a>
                                    {canFinance && !["paid", "cancelled"].includes(item.status) && (
                                      <AsaasBoletoForm kind="installment" id={item.id} reissue />
                                    )}
                                  </>
                                ) : item.status === "scheduled" ? (
                                  <>
                                    {canFinance && <AsaasBoletoForm kind="installment" id={item.id} />}
                                    {canFinance && (
                                      <ModalAction label="Registrar boleto" title="Registrar boleto">
                                        <form action={registerInstallmentBoleto} className="boleto-form">
                                          <input type="hidden" name="installment_id" value={item.id} />
                                          <input type="hidden" name="return_to" value={`/operador/solicitacoes/${application.id}`} />
                                          <label>
                                            Link HTTPS do boleto
                                            <input name="boleto_url" type="url" pattern="https://.*" placeholder="https://..." required />
                                          </label>
                                          <label>
                                            Linha digitável (opcional)
                                            <input name="digitable_line" maxLength={120} inputMode="numeric" />
                                          </label>
                                          <button className="a2-button is-primary !min-h-9" type="submit">
                                            Salvar boleto
                                          </button>
                                        </form>
                                      </ModalAction>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-muted">—</span>
                                )}
                              </td>
                              <td>
                                {item.status === "paid" ? (
                                  <div className="grid gap-1">
                                    <span className="text-muted">Pago{item.paid_method === "manual" ? " (baixa manual)" : ""}</span>
                                    {canFinance && item.paid_method === "manual" && sale.status !== "cancelled" && (
                                      <ReversePaymentForm
                                        kind="installment"
                                        id={item.id}
                                        returnTo={`/operador/solicitacoes/${application.id}`}
                                      />
                                    )}
                                  </div>
                                ) : item.status === "cancelled" ? (
                                  <span className="text-muted">Cancelada</span>
                                ) : (
                                  <div className="grid gap-1">
                                    <ManualPaymentForm
                                      kind="installment"
                                      id={item.id}
                                      returnTo={`/operador/solicitacoes/${application.id}`}
                                      today={today}
                                      title={`Parcela ${item.installment_number}/${sale.installment_count} · ${formatCents(Number(item.amount_cents))}`}
                                    />
                                    <CancelForm
                                      action={cancelInstallment}
                                      hidden={{ installment_id: item.id, application_id: application.id }}
                                      summary="Cancelar parcela"
                                      warning="A parcela deixa de ser cobrada e seus lembretes são cancelados e o boleto aberto no Asaas é cancelado automaticamente."
                                      button="Cancelar parcela"
                                    />
                                    {canFinance && !item.written_off_at && item.due_on <= writeOffCutoff && (
                                      <CancelForm
                                        action={writeOffInstallment}
                                        hidden={{ installment_id: item.id, return_to: `/operador/solicitacoes/${application.id}` }}
                                        summary="Baixar como perda"
                                        warning="Marca contábil para parcela vencida há 90 dias ou mais. A dívida não é perdoada: continua em aberto e pode ser cobrada."
                                        button="Baixar como perda"
                                      />
                                    )}
                                    {canFinance && item.written_off_at && (
                                      <ConfirmAction
                                        action={reverseWriteOff}
                                        hidden={{ installment_id: item.id, return_to: `/operador/solicitacoes/${application.id}` }}
                                        label="Desfazer perda"
                                        warning="Tira a marca contábil de perda (ex.: baixa feita por engano). A parcela continua em aberto na cobrança."
                                        confirmLabel="Confirmo desfazer a perda"
                                      >
                                        <label>
                                          Motivo (obrigatório)
                                          <input name="reason" required minLength={3} maxLength={300} />
                                        </label>
                                      </ConfirmAction>
                                    )}
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {sale.status === "active" && canFinance && !agreement && openInstallments.length > 0 && (
                    <div className="mt-4 border-t border-line pt-3" id="acordo">
                      <AgreementForm
                        saleId={sale.id}
                        applicationId={application.id}
                        installments={openInstallments}
                        policy={policy}
                        today={today}
                        maxFirstDue={addDays(today, 90)}
                      />
                    </div>
                  )}
                  {sale.status === "active" && cancelBlocker && (
                    <p className="status-explainer mt-4">
                      {CANCEL_BLOCKED[String(cancelBlocker)] ?? "Esta venda não pode mais ser cancelada."}
                    </p>
                  )}
                  {sale.status === "active" && !cancelBlocker && (
                    <div className="mt-4 border-t border-line pt-3">
                      <CancelForm
                        action={cancelSale}
                        hidden={{ sale_id: sale.id, application_id: application.id }}
                        summary="Cancelar venda"
                        warning="Cancela as parcelas em aberto, os lembretes e a entrada pendente. Parcelas já pagas são mantidas. Boletos e cobranças abertas no Asaas são cancelados automaticamente."
                        button="Cancelar venda"
                        reasons={SALE_CANCEL_REASONS}
                        preview={<SaleCancellationEffect preview={cancellationPreview as SaleCancellationPreview | null} />}
                      />
                    </div>
                  )}
                  {sale.status === "cancelled" && <p className="decision-reason mt-3">Venda cancelada.</p>}
                </section>
              )}
              {sale && agreement && (
                <div id="acordo" className="scroll-mt-24">
                  <AgreementCard
                    agreement={agreement}
                    area="operator"
                    applicationId={application.id}
                    today={today}
                    policy={policy}
                    canManage={canFinance}
                    payoutModel={sale.payout_model}
                  />
                </div>
              )}
              {sale && (payoffs ?? []).length > 0 && (
                <section className="detail-card">
                  <h2>Quitação antecipada (Pix do cliente)</h2>
                  <p className="status-explainer">
                    O cliente gera no app. As parcelas futuras saem sem o acréscimo; a antecipação da loja não muda.
                  </p>
                  <ul className="mt-2 space-y-1 text-sm">
                    {(payoffs ?? []).map((payoff) => (
                      <li key={payoff.id}>
                        {formatDateTime(payoff.created_at)} · {formatCents(Number(payoff.amount_cents))} (desconto{" "}
                        {formatCents(Number(payoff.discount_cents))} sobre {formatCents(Number(payoff.original_cents))}) ·{" "}
                        {payoff.installment_ids.length} parcela(s) ·{" "}
                        {payoff.status === "paid"
                          ? `paga em ${formatDateTime(payoff.paid_at!)} (${formatCents(Number(payoff.paid_amount_cents))})`
                          : payoff.status === "replaced"
                            ? "substituída"
                            : `aberta, vale até ${formatDateTime(payoff.charge_expires_at)}`}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
            <aside className="sd-col">
              {sale && (
                <div id="entrada">
                  <EntryChargeCard
                    sale={sale as EntrySale}
                    applicationId={application.id}
                    error={erro}
                    manual={{
                      returnTo: `/operador/solicitacoes/${application.id}`,
                      today,
                      canReverse: canFinance && sale.status !== "cancelled",
                    }}
                    automatic={automatic}
                  />
                </div>
              )}
              {sale && sale.status !== "cancelled" && (
                <PortalLinkCard
                  saleId={sale.id}
                  customerPhone={customer.phone}
                  active={
                    portalLink
                      ? { createdAt: portalLink.created_at, lastViewedAt: portalLink.last_viewed_at, views: portalLink.view_count }
                      : null
                  }
                />
              )}
              {sale &&
                (contractError && contractError.code !== "P0002" ? (
                  <p className="panel-error" role="alert">
                    Não foi possível consultar o contrato.
                  </p>
                ) : (
                  <ContractCard
                    contract={contractRow as SaleContract | null}
                    area="operator"
                    saleId={sale.id}
                    applicationId={application.id}
                    canManage={canFinance}
                  />
                ))}
              {sale && (
                <SignatureCard
                  client={client}
                  saleId={sale.id}
                  storeId={application.store_id}
                  customerName={customer.full_name}
                  canSign={false}
                />
              )}
            </aside>
          </div>
        </>
      )}
    </>
  );
}
