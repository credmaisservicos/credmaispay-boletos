import Link from "next/link";
import { Undo2 } from "lucide-react";
import { decideSaleCancellation } from "@/app/actions/store-tools";
import { ConfirmAction } from "@/components/confirm-action";
import { DonutChart } from "@/components/charts";
import { ErrorNote, FilterChips } from "@/components/ui";
import { CANCEL_BLOCKED } from "@/components/cancel-form";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

type Request = { id: string; store_id: string; sale_id: string; kind: string; reason: string; status: string; created_at: string; decided_at: string | null; decision_note: string | null };
const KIND: Record<string, string> = { cancelamento: "Cancelamento", devolucao: "Devolução" };

/** Cancellation and return requests sent by stores. Approving cancels the sale (finance permission). */
export default async function OperatorCancellationRequestsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; decidido?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const filter = params.filtro === "todos" ? "todos" : "pendentes";
  let query = client.from("sale_cancellation_requests").select("id, store_id, sale_id, kind, reason, status, created_at, decided_at, decision_note").order("created_at", { ascending: false }).limit(200);
  if (filter === "pendentes") query = query.eq("status", "pending");
  // Counts in the database (head requests), not from the 200 rows listed.
  const head = (status: string | null, kind?: string) => { let count = client.from("sale_cancellation_requests").select("id", { count: "exact", head: true }); if (status) count = count.eq("status", status); if (kind) count = count.eq("kind", kind); return count; };
  const [{ data, error }, pending, approved, rejected] = await Promise.all([query, head("pending"), head("approved"), head("rejected")]);
  const rows = (data ?? []) as Request[];
  const [{ data: stores }, { data: sales }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.map((row) => row.store_id)),
    selectByIds<{ id: string; application_id: string; sale_amount_cents: number; status: string }>(client, "sales", "id, application_id, sale_amount_cents, status", rows.map((row) => row.sale_id)),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const saleById = new Map(sales.map((row) => [row.id, row]));
  // Database rule: no cancellation after delivery or after the advance was sent.
  const blockers = new Map(await Promise.all(rows.filter((row) => row.status === "pending").map(async (row) => [row.id, (await client.rpc("sale_cancel_blocker", { p_sale_id: row.sale_id })).data as string | null] as const)));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Lojas</p><h1>Cancelamentos e devoluções</h1><p>Pedidos das lojas. Ao aprovar, a venda é cancelada, as parcelas deixam de ser cobradas e a loja é avisada.</p></div></div>
    {params.decidido && <div className="info-banner" role="status">Decisão registrada e loja avisada.</div>}
    {params.erro && <ErrorNote>{params.erro === "permissao" ? "Só operadores do financeiro podem decidir cancelamentos." : params.erro === "nao-cancelavel" ? "A venda não pode mais ser cancelada (produto entregue ou antecipação já enviada). Recuse o pedido." : "Não foi possível registrar a decisão."}</ErrorNote>}
    <div className="work-layout"><div className="collect-col">
    <FilterChips active={filter} items={[{ key: "pendentes", label: "Pendentes", href: "/operador/cancelamentos" }, { key: "todos", label: "Todos", href: "/operador/cancelamentos?filtro=todos" }]} />
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">{filter === "pendentes" ? "Nenhum pedido esperando decisão. Quando uma loja pedir cancelamento ou devolução, ele aparece aqui e na Caixa de entrada." : "Nenhum pedido de cancelamento ou devolução."}</p>}
    {rows.length === 200 && <p className="form-microcopy">Mostrando os 200 pedidos mais recentes.</p>}
    {!canFinance && rows.some((row) => row.status === "pending") && <p className="status-explainer">Só o financeiro ou um administrador aprova ou recusa estes pedidos.</p>}
    <div className="grid gap-3">{rows.map((row) => {
      const sale = saleById.get(row.sale_id);
      return <section key={row.id} className="detail-card">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div><h2><Undo2 size={15} className="mr-1 inline" />{KIND[row.kind] ?? row.kind} · {storeName.get(row.store_id) ?? "Loja"}</h2>
            <p className="mt-1 text-[11px] text-muted">{formatDateTime(row.created_at)}{sale ? ` · venda de ${formatCents(Number(sale.sale_amount_cents))}` : ""}{sale ? <> · <Link className="table-link action-control" href={`/operador/solicitacoes/${sale.application_id}`}>abrir venda</Link></> : null}</p></div>
          <span className={`status-pill ${row.status === "pending" ? "status-pending" : row.status === "approved" ? "status-approved" : row.status === "withdrawn" ? "status-review" : "status-rejected"}`}>{row.status === "pending" ? "Pendente" : row.status === "approved" ? "Aprovado" : row.status === "withdrawn" ? "Retirado pela loja" : "Recusado"}</span>
        </div>
        <blockquote className="cancel-reason">{row.reason}</blockquote>
        {row.status === "pending" && <ul className="cancel-checks" aria-label="Conferência da regra de cancelamento">
          <li className={blockers.get(row.id) === "delivered" ? "is-no" : "is-yes"}>{blockers.get(row.id) === "delivered" ? "Produto já entregue" : "Produto não entregue"}</li>
          <li className={blockers.get(row.id) === "advance_sent" ? "is-no" : "is-yes"}>{blockers.get(row.id) === "advance_sent" ? "Antecipação já enviada" : "Antecipação não enviada"}</li>
        </ul>}
        {row.decision_note && <p className="status-explainer">Nota: {row.decision_note}</p>}
        {row.status === "pending" && canFinance && <div className="mt-2 grid gap-2">
          {blockers.get(row.id) ? <p className="status-explainer">{CANCEL_BLOCKED[String(blockers.get(row.id))] ?? "Esta venda não pode mais ser cancelada."} Só é possível recusar o pedido.</p> : <ConfirmAction action={decideSaleCancellation} hidden={{ id: row.id, approve: "true" }} label="Aprovar e cancelar a venda" warning="Cancela a venda e as parcelas em aberto. Não dá para desfazer." confirmLabel="Confirmo o cancelamento desta venda">
            <div className="form-field"><label htmlFor={`note-${row.id}`}>Nota para a loja (opcional)</label><input id={`note-${row.id}`} name="note" maxLength={500} /></div>
          </ConfirmAction>}
          <ConfirmAction action={decideSaleCancellation} hidden={{ id: row.id, approve: "false" }} label="Recusar" warning="A venda continua ativa e a loja é avisada da recusa." confirmLabel="Confirmo a recusa do pedido">
            <div className="form-field"><label htmlFor={`deny-${row.id}`}>Motivo da recusa para a loja (opcional)</label><input id={`deny-${row.id}`} name="note" maxLength={500} /></div>
          </ConfirmAction>
        </div>}
      </section>;
    })}</div>
    </div>
    <aside className="work-rail" aria-label="Resumo e regra">
      <section className="panel"><DonutChart title="Pedidos" center={String((pending.count ?? 0) + (approved.count ?? 0) + (rejected.count ?? 0))} centerLabel="no total" slices={[
        { label: "Pendentes", value: pending.count ?? 0, display: String(pending.count ?? 0), color: "var(--chart-3)" },
        { label: "Aprovados", value: approved.count ?? 0, display: String(approved.count ?? 0), color: "var(--chart-4)" },
        { label: "Recusados", value: rejected.count ?? 0, display: String(rejected.count ?? 0), color: "var(--chart-2)" },
      ]} /></section>
      <section className="panel"><h2>Regra de cancelamento</h2><ul className="rail-rules"><li>Só antes da entrega do produto.</li><li>Só antes de a antecipação ser enviada à loja.</li><li>Ao aprovar: parcelas, boletos e Pix Automático são cancelados e a loja é avisada.</li></ul></section>
    </aside>
    </div>
  </div>;
}
