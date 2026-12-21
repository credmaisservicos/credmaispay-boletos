import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { decideSaleCancellation } from "@/app/actions/store-tools";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { cancelEffect, waitLane, waitText } from "@/lib/operator/sales-customers-view";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./operator-cancellations.css";
import "./operator-cancellations.css";

type Request = { id: string; store_id: string; sale_id: string; kind: string; reason: string; status: string; created_at: string; decided_at: string | null; decision_note: string | null };
const KIND: Record<string, string> = { cancelamento: "Cancelamento", devolucao: "Devolução" };
const STATUS: Record<string, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = { pending: { label: "Pendente", tone: "warning" }, approved: { label: "Aprovado", tone: "success" }, withdrawn: { label: "Retirado pela loja", tone: "neutral" }, rejected: { label: "Recusado", tone: "danger" } };
const CANCEL_BLOCKED: Record<string, string> = { delivered: "Produto entregue: a venda não pode mais ser cancelada.", advance_sent: "A antecipação já foi enviada à loja: a venda não pode mais ser cancelada." };
const LANES = [{ key: "recente", title: "Até 2 dias" }, { key: "semana", title: "Até 7 dias" }, { key: "antigo", title: "Mais antigos" }] as const;
const clock = () => Date.now();

export default async function OperatorCancellationRequestsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; decidido?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const filter = params.filtro === "todos" ? "todos" : "pendentes";
  let query = client.from("sale_cancellation_requests").select("id, store_id, sale_id, kind, reason, status, created_at, decided_at, decision_note").order("created_at", { ascending: false }).limit(200);
  if (filter === "pendentes") query = query.eq("status", "pending");
  const head = (status: string | null) => { let count = client.from("sale_cancellation_requests").select("id", { count: "exact", head: true }); if (status) count = count.eq("status", status); return count; };
  const [{ data, error }, pending, approved, rejected] = await Promise.all([query, head("pending"), head("approved"), head("rejected")]);
  const rows = (data ?? []) as Request[];
  const open = rows.filter((row) => row.status === "pending").sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const decided = rows.filter((row) => row.status !== "pending");
  const [{ data: stores }, { data: sales }, { data: installments }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.map((row) => row.store_id)),
    selectByIds<{ id: string; application_id: string; sale_amount_cents: number; status: string }>(client, "sales", "id, application_id, sale_amount_cents, status", rows.map((row) => row.sale_id)),
    selectByIds<{ sale_id: string; status: string; amount_cents: number }>(client, "installments", "sale_id, status, amount_cents", open.map((row) => row.sale_id), "sale_id"),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const saleById = new Map(sales.map((row) => [row.id, row]));
  const blockers = new Map(await Promise.all(open.map(async (row) => [row.id, await client.rpc("sale_cancel_blocker", { p_sale_id: row.sale_id })] as const)));
  const now = clock();
  const lanes = [...LANES].reverse().map((lane) => ({ ...lane, items: open.slice(1).filter((row) => waitLane(row.created_at, now) === lane.key) }));
  const pendingCount = pending.count ?? 0, approvedCount = approved.count ?? 0, rejectedCount = rejected.count ?? 0;

  const requestCard = (row: Request, highlighted = false) => {
    const sale = saleById.get(row.sale_id);
    const effect = cancelEffect(installments.filter((item) => item.sale_id === row.sale_id));
    const blocker = blockers.get(row.id);
    const reason = !blocker || blocker.error ? "Não foi possível conferir se o cancelamento está disponível. Atualize a página." : blocker.data ? CANCEL_BLOCKED[String(blocker.data)] ?? "Esta venda não pode mais ser cancelada." : null;
    return <article key={row.id} className={`card card-pad${highlighted ? " is-oldest" : ""}`}>
      <header><div><AdminBadge tone={STATUS[row.status]?.tone ?? "neutral"}>{KIND[row.kind] ?? row.kind}</AdminBadge><strong>{storeName.get(row.store_id) ?? "Loja"}</strong></div><time dateTime={row.created_at}>{waitText(row.created_at, now)}</time></header>
      <p className="a2-cancel-meta">{formatDateTime(row.created_at)}{sale && <> · venda de {formatCents(Number(sale.sale_amount_cents))} · <Link href={`/operador/solicitacoes/${sale.application_id}`}>Abrir venda</Link></>}</p>
      <blockquote>{row.reason}</blockquote>
      {row.status === "pending" && <>
        <AdminAlert tone={reason ? "warning" : "success"}>{reason ?? "Conferência automática: nenhum impedimento encontrado."}</AdminAlert>
        <dl className="a2-cancel-effect"><div><dt>Parcelas em aberto a cancelar</dt><dd>{formatCents(effect.openCents)} <small>{effect.openCount} parcela(s)</small></dd></div><div><dt>Parcelas já pagas</dt><dd>{formatCents(effect.paidCents)} <small>{effect.paidCount}; sem estorno automático</small></dd></div></dl>
        {canFinance ? <div className="a2-cancel-actions">
          {!reason && <AdminConfirmAction action={decideSaleCancellation} hidden={{ id: row.id, approve: "true" }} label="Aprovar e cancelar" warning="Cancela a venda e as parcelas em aberto. Esta ação não pode ser desfeita." confirmLabel="Confirmo o cancelamento desta venda"><label>Nota para a loja (opcional)<input name="note" maxLength={500} /></label></AdminConfirmAction>}
          <AdminConfirmAction action={decideSaleCancellation} hidden={{ id: row.id, approve: "false" }} label="Recusar pedido" warning="A venda continua ativa e a loja recebe a decisão." confirmLabel="Confirmo a recusa do pedido"><label>Motivo para a loja (opcional)<input name="note" maxLength={500} /></label></AdminConfirmAction>
        </div> : <p className="a2-cancel-meta">Somente o financeiro ou um administrador pode decidir este pedido.</p>}
      </>}
      {row.status !== "pending" && <p className="a2-cancel-meta">{row.decided_at ? formatDateTime(row.decided_at) : "Decisão registrada"}{row.decision_note ? ` · ${row.decision_note}` : ""}</p>}
    </article>;
  };

  const errorText = params.erro === "permissao" ? "Somente operadores do financeiro podem decidir cancelamentos." : params.erro === "nao-cancelavel" ? "A venda não pode mais ser cancelada porque foi entregue ou antecipada. Recuse o pedido." : params.erro === "cobranca" ? "A cobrança do Asaas não foi cancelada e confirmada. Confira o financeiro antes de tentar novamente." : "Não foi possível registrar a decisão.";
  return <AdminScreen>
    <div className="screen-head"><div className="titles"><h1>Cancelamentos</h1><p className="lede">Pedidos para cancelar uma venda já aprovada. Confira a regra e o efeito nas parcelas antes de decidir.</p></div><div className="head-actions"><Link className="btn" href="/operador/vendas">Ver vendas</Link></div></div>
    {params.decidido && <AdminAlert tone="success">Decisão registrada e loja avisada.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{errorText}</AdminAlert>}
    {error && <AdminAlert tone="danger">Não foi possível carregar os pedidos. Atualize para tentar novamente.</AdminAlert>}
    <div className="metrics"><div className="metric"><span className="m-label">Pendentes</span><strong className="m-value">{pendingCount}</strong></div><div className="metric"><span className="m-label">Aprovados</span><strong className="m-value">{approvedCount}</strong></div><div className="metric"><span className="m-label">Recusados</span><strong className="m-value">{rejectedCount}</strong></div></div>
    <AdminPanel title="Pedidos" description={filter === "pendentes" ? "Do mais antigo ao mais recente." : "Até 200 pedidos recentes, incluindo os já decididos."} className="card" actions={<nav className="tabs" aria-label="Filtrar pedidos"><Link className={`tab${filter === "pendentes" ? " active" : ""}`} href="/operador/cancelamentos" aria-current={filter === "pendentes" ? "page" : undefined}>Pendentes<span className="t-count">{pendingCount}</span></Link><Link className={`tab${filter === "todos" ? " active" : ""}`} href="/operador/cancelamentos?filtro=todos" aria-current={filter === "todos" ? "page" : undefined}>Todos</Link></nav>}>
      {!error && rows.length === 0 && <AdminEmpty title={filter === "pendentes" ? "Nenhum pedido aguardando decisão" : "Nenhum pedido de cancelamento ou devolução"} description="A loja solicita o cancelamento pela ficha da venda." />}
      {open[0] && requestCard(open[0], true)}
      {open.length > 1 && <div className="a2-cancel-lanes">{lanes.filter((lane) => lane.items.length).map((lane) => <section key={lane.key}><h3>{lane.title}<span>{lane.items.length}</span></h3>{lane.items.map((row) => requestCard(row))}</section>)}</div>}
      {decided.length > 0 && <details className="a2-cancel-history"><summary>Pedidos decididos · {decided.length}</summary>{decided.map((row) => <div key={row.id} className="a2-cancel-history-row"><div><strong>{KIND[row.kind] ?? row.kind} · {storeName.get(row.store_id) ?? "Loja"}</strong><small>{row.decided_at ? formatDateTime(row.decided_at) : formatDateTime(row.created_at)}{row.decision_note ? ` · ${row.decision_note}` : ""} {saleById.get(row.sale_id) && <>· <Link href={`/operador/solicitacoes/${saleById.get(row.sale_id)!.application_id}`}>Abrir venda</Link></>}</small></div><AdminBadge tone={STATUS[row.status]?.tone ?? "neutral"}>{STATUS[row.status]?.label ?? row.status}</AdminBadge></div>)}</details>}
      {rows.length === 200 && <p className="a2-cancel-meta">Exibindo os 200 pedidos mais recentes.</p>}
    </AdminPanel>
    <details className="a2-cancel-rules"><summary>Regras de cancelamento</summary><p>O pedido só pode ser aprovado antes da entrega e do envio da antecipação. Ao aprovar, a venda, as parcelas, os boletos e o Pix Automático são cancelados; a loja recebe um aviso.</p></details>
  </AdminScreen>;
}
