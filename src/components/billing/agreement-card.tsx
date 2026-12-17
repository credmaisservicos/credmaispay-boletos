import { MANUAL_PAYMENT_METHODS } from "@/lib/billing/manual-payment-methods";
import { PendingSubmit } from "@/components/pending-submit";
import { ModalAction } from "@/components/modal-action";
import { AsaasBoletoForm } from "@/components/billing/asaas-boleto-form";
import { CheckCircle2, Handshake } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { BoletoCorrection } from "@/components/billing/boleto-correction";
import { FinancialForm } from "@/components/billing/financial-form";
import { reverseAgreementPayment } from "@/app/actions/financial-management";
import { cancelAgreement, markAgreementInstallmentPaid, registerAgreementBoleto } from "@/app/actions/agreements";
import { CancelForm } from "@/components/cancel-form";
import { lateChargesCents, type CollectionPolicy } from "@/lib/billing/late-charges";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

export type AgreementView = {
  id: string; status: string; original_cents: number; late_charges_cents: number; discount_cents: number; total_cents: number;
  entry_cents: number; store_share_cents: number; note: string | null; created_at: string;
  installments: { id: string; number: number; is_entry: boolean; due_on: string; amount_cents: number; status: string; paid_at: string | null; paid_method?: string | null; payment_version?: number; paid_amount_cents: number | null; boleto_url: string | null; digitable_line: string | null }[];
};

const STATUS: Record<string, string> = { active: "Ativo", completed: "Quitado", cancelled: "Cancelado" };

/** Agreement summary and installments. Operator gets write-off, boleto and cancel actions; the store only reads. */
export function AgreementCard({ agreement, area, applicationId, today, policy, canManage = false, payoutModel }: {
  agreement: AgreementView; area: "operator" | "store"; applicationId: string; today: string; policy: CollectionPolicy; canManage?: boolean; payoutModel?: string;
}) {
  const paid = agreement.installments.filter((item) => item.status === "paid").length;
  const anyPaid = paid > 0;
  return <section className="detail-card">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2><Handshake size={15} className="mr-1 inline" />Acordo de renegociação</h2>
        <p className="mt-1.5 text-[11px] text-muted">Criado em {formatDateTime(agreement.created_at)} · {paid}/{agreement.installments.length} pagas{agreement.note ? ` · ${agreement.note}` : ""}</p></div>
      <span className={`status-pill ${agreement.status === "active" ? "status-pending" : agreement.status === "completed" ? "status-approved" : "status-review"}`}>{STATUS[agreement.status] ?? agreement.status}</span>
    </div>
    <div className="detail-data-grid mt-3">
      <div className="data-item"><small>Parcelas originais</small><strong>{formatCents(agreement.original_cents)}</strong></div>
      <div className="data-item"><small>Multa e juros</small><strong>{formatCents(agreement.late_charges_cents)}{agreement.discount_cents ? ` (− ${formatCents(agreement.discount_cents)})` : ""}</strong></div>
      <div className="data-item"><small>Total do acordo</small><strong>{formatCents(agreement.total_cents)}</strong></div>
      {payoutModel !== "advance" && <div className="data-item"><small>Repasse previsto à loja</small><strong>{formatCents(agreement.store_share_cents)}</strong></div>}
    </div>
    <div className="mt-3 overflow-x-auto"><table className="installment-table min-w-[640px]"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th>{area === "operator" && <th>Ações</th>}</tr></thead><tbody>
      {agreement.installments.map((item) => {
        const late = item.status === "open" && item.due_on < today;
        const updated = late ? item.amount_cents + lateChargesCents(item.amount_cents, item.due_on, today, policy) : null;
        const href = item.boleto_url?.startsWith("https://") ? item.boleto_url : null;
        return <tr key={item.id}>
          <td>{item.is_entry ? "Entrada" : `${item.number}/${agreement.installments.length}`}</td>
          <td>{formatDay(item.due_on)}</td>
          <td className="font-bold">{formatCents(item.amount_cents)}{updated ? <small>atualizado {formatCents(updated)}</small> : null}</td>
          <td>{item.status === "paid" ? <span className="status-pill status-approved"><CheckCircle2 size={11} className="mr-1 inline" />Paga{item.paid_at ? ` ${formatDay(item.paid_at.slice(0, 10))}` : ""}</span> : item.status === "cancelled" ? <span className="status-pill status-review">Cancelada</span> : <span className={`status-pill ${late ? "status-declined" : "status-pending"}`}>{late ? "Vencida" : "Em aberto"}</span>}{href && <small><a className="table-link" href={href} target="_blank" rel="noreferrer">boleto</a></small>}</td>
          {area === "operator" && <td>{canManage && item.status === "open" && agreement.status === "active" && <div className="grid gap-1">
            <ModalAction label="Dar baixa" title="Dar baixa na parcela do acordo"><form action={markAgreementInstallmentPaid} className="boleto-form">
              <input type="hidden" name="agreement_installment_id" value={item.id} /><input type="hidden" name="application_id" value={applicationId} />
              <label>Data do pagamento<input name="paid_on" type="date" max={today} defaultValue={today} required /></label>
              <label>Valor recebido (R$, opcional)<input name="received" inputMode="decimal" pattern="\d{1,9}([.,]\d{1,2})?" placeholder={((updated ?? item.amount_cents) / 100).toFixed(2).replace(".", ",")} /></label>
              <label>Forma de pagamento<select name="method" required defaultValue=""><option value="" disabled>Selecione</option>{MANUAL_PAYMENT_METHODS.map((method) => <option key={method.key} value={method.key}>{method.label}</option>)}</select></label>
              <label>Motivo da baixa manual<input name="reason" minLength={3} maxLength={110} required /></label>
              <label>Referência do comprovante<input name="evidence" minLength={3} maxLength={130} required /></label>
              <PendingSubmit className="button-primary !min-h-9">Confirmar pagamento</PendingSubmit>
            </form></ModalAction>
            {href && <AsaasBoletoForm kind="agreement_installment" id={item.id} reissue />}
            {!href && <><AsaasBoletoForm kind="agreement_installment" id={item.id} /><ModalAction label="Registrar boleto" title="Registrar boleto do acordo"><form action={registerAgreementBoleto} className="boleto-form">
              <input type="hidden" name="agreement_installment_id" value={item.id} /><input type="hidden" name="application_id" value={applicationId} />
              <label>Link HTTPS do boleto<input name="boleto_url" type="url" pattern="https://.*" required /></label>
              <label>Linha digitável (opcional)<input name="digitable_line" maxLength={120} inputMode="numeric" /></label>
              <PendingSubmit className="button-primary !min-h-9">Salvar boleto</PendingSubmit>
            </form></ModalAction></>}
          </div>}{canManage && (item.status === "open" && agreement.status === "active" && href || item.status === "paid" && item.paid_method === "manual" && item.paid_at) && <ActionMenu>
            {item.status === "open" && href && <BoletoCorrection kind="agreement" id={item.id} url={href} line={item.digitable_line} />}
            {item.status === "paid" && item.paid_method === "manual" && item.paid_at && <FinancialForm action={reverseAgreementPayment} hidden={{ id: item.id, paid_at: item.paid_at, payment_version: String(item.payment_version ?? 0) }} label="Estornar baixa manual" warning="A parcela e o acordo voltam a ficar em aberto; repasse e aviso de pagamento ainda pendentes são cancelados. Pix emitido, evidência bancária, repasse já tentado ou aviso com envio em andamento/incerto exigem conciliação e impedem este estorno. Não reativa lembretes cancelados." confirmLabel="Confirmo que a baixa foi registrada por engano e não houve pagamento" />}
          </ActionMenu>}</td>}
        </tr>;
      })}
    </tbody></table></div>
    {area === "operator" && canManage && agreement.status === "active" && !anyPaid && <div className="mt-3"><CancelForm action={cancelAgreement} hidden={{ agreement_id: agreement.id, application_id: applicationId }} summary="Cancelar acordo" warning="Sem parcelas pagas, as parcelas originais voltam a valer como estavam." button="Cancelar acordo" /></div>}
    {area === "store" && <p className="status-explainer">Acordo feito pela CredCompras com o cliente. A loja recebe a mesma parte das parcelas renegociadas, conforme o acordo for pago.</p>}
  </section>;
}
