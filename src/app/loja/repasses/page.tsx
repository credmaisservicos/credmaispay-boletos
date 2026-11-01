import { CalendarClock, CheckCircle2, Clock3, Landmark } from "lucide-react";
import { ErrorNote, Metric } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { requireStore } from "@/lib/store/context";
import { PAYOUT_STATUS, formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";

type Payout = { id: string; sale_id: string; source: "installment" | "entry"; installment_id: string | null; amount_cents: number; gross_cents: number; commission_cents: number; status: string; created_at: string; completed_at: string | null };

export default async function StorePayoutsPage() {
  const { client, storeId } = await requireStore();
  const [{ data: store }, { data: summaryRows, error: summaryError }, { data, error }, { data: forecastRows }] = await Promise.all([
    client.from("stores").select("payout_method, payout_destination").eq("id", storeId).maybeSingle(),
    client.rpc("payout_summary", { p_store_id: storeId }),
    client.from("store_payouts").select("id, sale_id, source, installment_id, amount_cents, gross_cents, commission_cents, status, created_at, completed_at")
      .eq("store_id", storeId).order("created_at", { ascending: false }).limit(500),
    client.rpc("store_expected_payout", { p_store_id: storeId }),
  ]);
  const forecast = ((forecastRows ?? []) as { expected_cents: number; open_installments: number; next_due_on: string | null }[])[0];
  const payouts = (data ?? []) as Payout[];
  // Aggregated in the database: responses are capped at max_rows.
  const summary = (summaryRows ?? []) as { status: string; payout_count: number; amount_cents: number }[];
  const total = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const count = (statuses: string[]) => summary.filter((row) => statuses.includes(row.status)).reduce((sum, row) => sum + Number(row.payout_count), 0);
  const [sales, { data: installments }] = await Promise.all([
    loadSaleContexts(client, payouts.map((payout) => payout.sale_id)),
    selectByIds<{ id: string; installment_number: number }>(client, "installments", "id, installment_number", payouts.flatMap((payout) => payout.installment_id ? [payout.installment_id] : [])),
  ]);
  const installmentNumber = new Map(installments.map((item) => [item.id, item.installment_number]));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Repasses</h1><p>Valores que a CredMaisPay repassa à loja conforme os clientes pagam a entrada e as parcelas.</p></div></div>
    {!store?.payout_method && <div className="info-banner">A conta de recebimento da loja ainda não foi cadastrada pela CredMaisPay. Os repasses ficam aguardando até o cadastro.</div>}

    <section className="metric-grid" aria-label="Resumo dos repasses">
      <Metric label="A receber" value={formatCents(total(["pending", "processing", "failed"]))} note={`${count(["pending", "processing", "failed"])} repasse(s) em andamento`} icon={<Clock3 size={16} />} accent />
      <Metric label="Já repassado" value={formatCents(total(["completed"]))} note={`${count(["completed"])} repasse(s) concluído(s)`} icon={<CheckCircle2 size={16} />} />
      <Metric label="Previsto" value={formatCents(Number(forecast?.expected_cents ?? 0))} note={Number(forecast?.open_installments ?? 0) > 0 ? `${forecast!.open_installments} parcela(s) a pagar${forecast?.next_due_on ? ` · próxima em ${formatDay(forecast.next_due_on)}` : ""}` : "nenhuma parcela em aberto"} icon={<CalendarClock size={16} />} />
      <Metric label="Conta de recebimento" value={store?.payout_method === "pix" ? "Pix" : store?.payout_method === "transfer" ? "Conta CredMaisPay" : "Pendente"} note={store?.payout_destination ? maskDestination(store.payout_destination) : "cadastro feito pela CredMaisPay"} icon={<Landmark size={16} />} />
    </section>

    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de repasses</h2><p>Até 500 repasses mais recentes</p></div><span className="count-pill">{payouts.length}</span></div>
      {(error || summaryError) && <ErrorNote>Não foi possível carregar os repasses.</ErrorNote>}
      {!error && payouts.length === 0 && <p className="empty-state">Nenhum repasse ainda. Eles aparecem quando o cliente paga a entrada ou uma parcela.</p>}
      {payouts.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Cliente / protocolo</th><th>Origem</th><th>Valor bruto</th><th>Comissão CredMaisPay</th><th>Valor repassado</th><th>Situação</th><th>Gerado em</th><th>Concluído em</th></tr></thead>
        <tbody>{payouts.map((payout) => {
          const sale = sales.get(payout.sale_id);
          const status = PAYOUT_STATUS[payout.status] ?? { label: payout.status, tone: "status-review" };
          return <tr key={payout.id}>
            <td>{sale ? <a href={`/loja/solicitacoes/${sale.applicationId}`} className="row-title">{sale.customerName}</a> : <strong className="block">Cliente</strong>}<small>{sale?.protocol}</small></td>
            <td>{payout.source === "entry" ? "Entrada" : `Parcela ${installmentNumber.get(payout.installment_id ?? "") ?? ""}`}</td>
            <td>{formatCents(Number(payout.gross_cents))}</td>
            <td className="text-muted">− {formatCents(Number(payout.commission_cents))}</td>
            <td className="font-bold">{formatCents(payout.amount_cents)}</td>
            <td>{payout.status === "failed" ? <><span className="status-pill status-review">Em revisão</span><small>a CredMaisPay está verificando o envio</small></> : <span className={`status-pill ${status.tone}`}>{status.label}</span>}</td>
            <td className="text-muted">{formatDateTime(payout.created_at)}</td>
            <td className="text-muted">{payout.completed_at ? formatDateTime(payout.completed_at) : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    <p className="page-footnote">A CredMaisPay fica com o acréscimo das parcelas e com a comissão sobre o valor do produto, descontada proporcionalmente em cada repasse. A loja recebe a entrada e o valor da venda sem acréscimo, menos a comissão, conforme o cliente paga. “Previsto” é o que falta receber das parcelas e entradas ainda não pagas; só vira repasse quando o cliente paga.</p>
  </div>;
}

function maskDestination(value: string) {
  return value.length <= 6 ? value : `${value.slice(0, 3)}…${value.slice(-3)}`;
}
