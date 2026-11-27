import Link from "next/link";
import { z } from "zod";
import { writeOffInstallment } from "@/app/actions/compliance";
import { markStoreFeePaid } from "@/app/actions/fees";
import { approveManualPayment } from "@/app/actions/payments";
import { FinanceHeading } from "@/components/finance-workspace";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

const request = z.object({
  id: z.uuid(), object_id: z.uuid(), store_id: z.uuid(), store_name: z.string(), amount_cents: z.number().int(),
  requested_at: z.string(), requested_by_me: z.boolean(),
});
const requests = z.array(z.discriminatedUnion("action", [
  request.extend({ action: z.literal("installment_loss"), review_details: z.object({
    reason: z.string(), due_on: z.iso.date(), application_id: z.uuid(), installment_number: z.number().int(),
  }) }),
  request.extend({ action: z.literal("store_fee_manual"), review_details: z.object({
    paid_on: z.iso.date(), note: z.string().nullable(), reference_month: z.iso.date().nullable(), kind: z.enum(["monthly", "setup"]),
  }) }),
  request.extend({ action: z.literal("manual_payment"), review_details: z.object({
    kind: z.enum(["installment", "entry", "agreement_installment"]), application_id: z.uuid(),
    paid_on: z.iso.date(), note: z.string().nullable(), approved: z.boolean(), installment_number: z.number().int().nullable(),
  }) }),
]));
const manualPaymentLabels = { installment: "Baixa manual de parcela", entry: "Baixa manual de entrada", agreement_installment: "Baixa manual de parcela do acordo" } as const;

export default async function LedgerApprovals({ searchParams }: { searchParams: Promise<{ pagina?: string; resultado?: string; erro?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const params = await searchParams;
  const page = Math.min(100000, Math.max(0, Math.floor(Number(params.pagina) || 1) - 1));
  const { data, error } = await client.rpc("pending_ledger_approvals", { p_page: page });
  const parsed = requests.safeParse(data);
  const rows = parsed.success ? parsed.data : [];
  const href = (index: number) => `/operador/financeiro/aprovacoes?pagina=${index + 1}`;
  return <div className="page-content ob-page">
    <FinanceHeading title="Aprovações financeiras" description="Confira os dados registrados antes de dar o segundo aval." backHref="/operador/financeiro" />
    {params.resultado === "solicitada" && <p className="info-banner" role="status">Primeira aprovação registrada. Outro operador financeiro ou administrador precisa confirmar.</p>}
    {params.resultado === "aplicada" && <p className="info-banner" role="status">Segunda aprovação registrada. A operação foi aplicada.</p>}
    {params.erro && <p className="form-error" role="alert">{params.erro === "own_request" ? "Outro operador precisa confirmar esta solicitação."
      : params.erro === "changed" ? "Os dados da operação mudaram. Confira o registro original para solicitar novo aval."
      : "Não foi possível confirmar a operação. Confira se ela ainda está disponível."}</p>}
    {error || !parsed.success ? <ErrorNote retry>Não foi possível consultar as aprovações.</ErrorNote> : <section className="detail-card">
      <h2>Lançamentos para confirmar</h2>
      {rows.length === 0 ? <p>Nenhuma solicitação nesta página.</p> : <ul className="is-list">
        {rows.slice(0, 40).map(row => <li key={row.id} className="py-4">
          <h3>{row.action === "installment_loss" ? "Baixa por perda"
            : row.action === "manual_payment" ? manualPaymentLabels[row.review_details.kind]
            : row.review_details.kind === "setup" ? "Adesão paga manualmente" : "Mensalidade paga manualmente"} · {formatCents(row.amount_cents)}</h3>
          <p><Link href={`/operador/lojas/${row.store_id}`} className="table-link">{row.store_name}</Link> · Solicitada em {formatDateTime(row.requested_at)}</p>
          {row.action === "installment_loss"
            ? <p>Parcela {row.review_details.installment_number} com vencimento em {formatDay(row.review_details.due_on)}. Motivo informado: {row.review_details.reason}. <Link href={`/operador/solicitacoes/${row.review_details.application_id}#venda`} className="table-link">Ver solicitação</Link></p>
            : row.action === "manual_payment"
              ? <p>{row.review_details.installment_number !== null && `Parcela ${row.review_details.installment_number}. `}Recebimento em {formatDay(row.review_details.paid_on)}. {row.review_details.note && `Observação: ${row.review_details.note}. `}<Link href={`/operador/solicitacoes/${row.review_details.application_id}#venda`} className="table-link">Ver solicitação</Link></p>
              : <p>Recebida em {formatDay(row.review_details.paid_on)}. {row.review_details.reference_month && `Referência ${formatDay(row.review_details.reference_month)}. `}{row.review_details.note && `Observação: ${row.review_details.note}`}</p>}
          {row.requested_by_me ? <small>Você deu o primeiro aval. Aguarda outro operador.</small> : <form
            action={row.action === "manual_payment" ? approveManualPayment : row.action === "installment_loss" ? writeOffInstallment : markStoreFeePaid} className="decision-form">
            <input type="hidden" name="approval_id" value={row.id} />
            {row.action === "installment_loss" ? <>
              <input type="hidden" name="installment_id" value={row.object_id} />
              <input type="hidden" name="reason" value={row.review_details.reason} />
            </> : row.action === "store_fee_manual" && <>
              <input type="hidden" name="fee_id" value={row.object_id} />
              <input type="hidden" name="paid_on" value={row.review_details.paid_on} />
              <input type="hidden" name="note" value={row.review_details.note ?? ""} />
            </>}
            <div><PendingSubmit className="button-primary" pendingLabel="Confirmando…">{row.action === "manual_payment" && row.review_details.approved ? "Retomar baixa" : "Confirmar lançamento"}</PendingSubmit></div>
          </form>}
        </li>)}
      </ul>}
      {(page > 0 || rows.length > 40) && <nav aria-label="Páginas de aprovações" className="inline-actions">
        {page > 0 && <Link href={href(page - 1)} className="button-secondary">Página anterior</Link>}
        {rows.length > 40 && <Link href={href(page + 1)} className="button-secondary">Próxima página</Link>}
      </nav>}
    </section>}
  </div>;
}
