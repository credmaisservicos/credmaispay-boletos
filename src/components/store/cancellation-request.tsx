import { PendingSubmit } from "@/components/pending-submit";
import { ModalAction } from "@/components/modal-action";
import { Undo2 } from "lucide-react";
import { withdrawSaleCancellation } from "@/app/actions/store-edits";
import { requestSaleCancellation } from "@/app/actions/store-tools";
import { CANCEL_BLOCKED, SALE_CANCEL_REASONS, SaleCancellationEffect, type SaleCancellationPreview } from "@/components/cancel-form";
import { formatDateTime } from "@/lib/ui/labels";

export type CancellationRequest = { id: string; kind: string; reason: string; status: string; created_at: string; decided_at: string | null; decision_note: string | null };
const KIND = { cancelamento: "Cancelamento", devolucao: "Devolução" } as Record<string, string>;

/** Store asks CredCompras to cancel the sale before delivery; CredCompras decides. Delivered sales are not cancelled. */
export function CancellationRequestCard({ saleId, requests, back, saleActive, blocked = null, preview = null, canRequest = true }: { saleId: string; requests: CancellationRequest[]; back: string; saleActive: boolean; blocked?: string | null; canRequest?: boolean; preview?: SaleCancellationPreview | null }) {
  const pending = requests.find((request) => request.status === "pending");
  return <section className="detail-card">
    <div className="form-panel-heading"><span className="form-step"><Undo2 size={15} /></span><div><h2>Cancelamento</h2><p>Só antes da entrega do produto. Peça à CredCompras; se aprovado, a venda é cancelada e as parcelas deixam de ser cobradas.</p></div></div>
    {requests.map((request) => <div key={request.id} className="status-explainer">
      <strong>{KIND[request.kind] ?? request.kind}</strong> pedido em {formatDateTime(request.created_at)}: {request.reason}<br />
      {request.status === "pending" ? "Aguardando a CredCompras." : request.status === "approved" ? `Aprovado em ${formatDateTime(request.decided_at!)}.` : request.status === "withdrawn" ? `Retirado pela loja em ${formatDateTime(request.decided_at!)}.` : `Recusado em ${formatDateTime(request.decided_at!)}.`}{request.decision_note ? ` ${request.decision_note}` : ""}
      {request.status === "pending" && <ModalAction label="Desistir do pedido" title="Desistir do pedido de cancelamento">
        <form action={withdrawSaleCancellation} className="mt-1"><input type="hidden" name="id" value={request.id} /><input type="hidden" name="back" value={back} /><PendingSubmit className="button-secondary">Confirmar: retirar o pedido</PendingSubmit></form>
      </ModalAction>}
    </div>)}
    {saleActive && blocked && <p className="status-explainer">{CANCEL_BLOCKED[blocked] ?? "Esta venda não pode mais ser cancelada."}</p>}
    {saleActive && !blocked && !pending && !canRequest && <p className="status-explainer">Seu acesso não permite pedir o cancelamento. Fale com o responsável da loja.</p>}
    {saleActive && !blocked && !pending && canRequest && <ModalAction label="Pedir cancelamento" title="Pedir cancelamento da venda" tone="danger">
      <form action={requestSaleCancellation} className="decision-form mt-2">
        <input type="hidden" name="sale_id" value={saleId} />
        <input type="hidden" name="back" value={back} />
        <input type="hidden" name="kind" value="cancelamento" />
        <div className="form-field"><label htmlFor={`reason-${saleId}`}>Motivo</label><select id={`reason-${saleId}`} name="reason_choice" required defaultValue=""><option value="" disabled>Escolha o motivo</option>{SALE_CANCEL_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}</select></div>
        <div className="form-field"><label htmlFor={`note-${saleId}`}>Detalhes (opcional)</label><textarea id={`note-${saleId}`} name="reason_note" rows={2} maxLength={200} placeholder="Ex.: cliente desistiu antes de retirar o produto." /></div>
        <SaleCancellationEffect preview={preview} />
        <PendingSubmit className="button-primary">Enviar pedido</PendingSubmit>
      </form>
    </ModalAction>}
  </section>;
}
