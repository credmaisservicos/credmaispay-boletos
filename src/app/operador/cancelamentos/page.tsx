import Link from "next/link";
import { CheckCircle2, Undo2 } from "lucide-react";
import { decideSaleCancellation } from "@/app/actions/store-tools";
import { ConfirmAction } from "@/components/confirm-action";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote, FilterChips } from "@/components/ui";
import { CANCEL_BLOCKED } from "@/components/cancel-form";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { cancelEffect, waitLane, waitText } from "@/lib/operator/sales-customers-view";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import "./cancelamentos.css";

type Request = { id: string; store_id: string; sale_id: string; kind: string; reason: string; status: string; created_at: string; decided_at: string | null; decision_note: string | null };
const KIND: Record<string, string> = { cancelamento: "Cancelamento", devolucao: "Devolução" };
const STATUS: Record<string, { label: string; tone: string }> = { pending: { label: "Pendente", tone: "status-pending" }, approved: { label: "Aprovado", tone: "status-approved" }, withdrawn: { label: "Retirado pela loja", tone: "status-review" }, rejected: { label: "Recusado", tone: "status-rejected" } };
const clock = () => Date.now();
const LANES = [{ key: "recente", title: "Até 2 dias", hint: "Chegaram agora" }, { key: "semana", title: "Até 7 dias", hint: "Já esperam alguns dias" }, { key: "antigo", title: "Mais antigos", hint: "Passou de uma semana" }] as const;

/** Cancellation and return requests sent by stores, as an inbox: the oldest pending one in highlight, the rest by waiting time. Approving cancels the sale (finance permission). */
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
  const open = rows.filter((row) => row.status === "pending").sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  const decided = rows.filter((row) => row.status !== "pending");
  const [{ data: stores }, { data: sales }, { data: installments }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.map((row) => row.store_id)),
    selectByIds<{ id: string; application_id: string; sale_amount_cents: number; status: string }>(client, "sales", "id, application_id, sale_amount_cents, status", rows.map((row) => row.sale_id)),
    selectByIds<{ sale_id: string; status: string; amount_cents: number }>(client, "installments", "sale_id, status, amount_cents", open.map((row) => row.sale_id), "sale_id"),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const saleById = new Map(sales.map((row) => [row.id, row]));
  // Database rule: no cancellation after delivery or after the advance was sent.
  const blockers = new Map(await Promise.all(open.map(async (row) => [row.id, (await client.rpc("sale_cancel_blocker", { p_sale_id: row.sale_id })).data as string | null] as const)));
  const now = clock();
  const urgent = open[0];
  const lanes = LANES.map((lane) => ({ ...lane, items: open.slice(1).filter((row) => waitLane(row.created_at, now) === lane.key) }));
  const pendingCount = pending.count ?? 0, approvedCount = approved.count ?? 0, rejectedCount = rejected.count ?? 0;
  const barMax = Math.max(1, pendingCount, approvedCount, rejectedCount);

  // One pending request: what, from whom, the rule check, the financial effect and the two decisions.
  const card = (row: Request) => {
    const sale = saleById.get(row.sale_id);
    const effect = cancelEffect(installments.filter((item) => item.sale_id === row.sale_id));
    const blocker = blockers.get(row.id);
    return <>
      <div className="cn-top"><strong><Undo2 size={14} className="mr-1 inline" aria-hidden="true" />{KIND[row.kind] ?? row.kind} · {storeName.get(row.store_id) ?? "Loja"}</strong><time dateTime={row.created_at}>{waitText(row.created_at, now)}</time></div>
      <small>{formatDateTime(row.created_at)}{sale ? ` · venda de ${formatCents(Number(sale.sale_amount_cents))}` : ""}{sale ? <> · <Link className="table-link action-control" href={`/operador/solicitacoes/${sale.application_id}`}>abrir venda</Link></> : null}</small>
      <blockquote className="cancel-reason">{row.reason}</blockquote>
      <ul className="cancel-checks" aria-label="Conferência da regra de cancelamento">
        <li className={blocker === "delivered" ? "is-no" : "is-yes"}>{blocker === "delivered" ? "Produto já entregue" : "Produto não entregue"}</li>
        <li className={blocker === "advance_sent" ? "is-no" : "is-yes"}>{blocker === "advance_sent" ? "Antecipação já enviada" : "Antecipação não enviada"}</li>
      </ul>
      <dl className="cn-effect" aria-label="Efeito financeiro se aprovar">
        <div><dt>Será cancelado</dt><dd>{formatCents(effect.openCents)}<small>{effect.openCount} parcela(s) em aberto</small></dd></div>
        <div><dt>Já pago</dt><dd>{formatCents(effect.paidCents)}<small>{effect.paidCount} parcela(s); o sistema não estorna</small></dd></div>
      </dl>
      {canFinance ? <div className="cn-acts">
        {blocker ? <p className="status-explainer">{CANCEL_BLOCKED[String(blocker)] ?? "Esta venda não pode mais ser cancelada."} Só é possível recusar o pedido.</p> : <ConfirmAction action={decideSaleCancellation} hidden={{ id: row.id, approve: "true" }} label="Aprovar e cancelar a venda" warning="Cancela a venda e as parcelas em aberto. Não dá para desfazer." confirmLabel="Confirmo o cancelamento desta venda">
          <div className="form-field"><label htmlFor={`note-${row.id}`}>Nota para a loja (opcional)</label><input id={`note-${row.id}`} name="note" maxLength={500} /></div>
        </ConfirmAction>}
        <ConfirmAction action={decideSaleCancellation} hidden={{ id: row.id, approve: "false" }} label="Recusar" warning="A venda continua ativa e a loja é avisada da recusa." confirmLabel="Confirmo a recusa do pedido">
          <div className="form-field"><label htmlFor={`deny-${row.id}`}>Motivo da recusa para a loja (opcional)</label><input id={`deny-${row.id}`} name="note" maxLength={500} /></div>
        </ConfirmAction>
      </div> : <p className="status-explainer">Só o financeiro ou um administrador aprova ou recusa este pedido.</p>}
    </>;
  };

  return <div className="page-content ob-page cn-page">
    <header className="ob-hello">
      <div><p>Pedidos das lojas. Ao aprovar, a venda é cancelada, as parcelas deixam de ser cobradas e a loja é avisada.</p><h1>Cancelamentos e devoluções</h1></div>
    </header>
    {params.decidido && <div className="info-banner" role="status">Decisão registrada e loja avisada.</div>}
    {params.erro && <ErrorNote>{params.erro === "permissao" ? "Só operadores do financeiro podem decidir cancelamentos." : params.erro === "nao-cancelavel" ? "A venda não pode mais ser cancelada (produto entregue ou antecipação já enviada). Recuse o pedido." : params.erro === "cobranca" ? "A venda continua ativa. Uma cobrança do Asaas não foi cancelada e confirmada; confira o financeiro antes de tentar novamente." : "Não foi possível registrar a decisão."}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}

    <div className="cn-top-grid">
      <section className="ob-card ob-dark" aria-label="Pedidos esperando decisão">
        <div className="ob-head"><div><h2>{pendingCount ? "Esperando decisão" : "Nenhum pedido esperando"}</h2><p>{pendingCount ? "Comece pelo mais antigo." : "Quando uma loja pedir cancelamento ou devolução, ele aparece aqui e na Caixa de entrada."}</p></div></div>
        <strong className="ob-big"><CountUp value={pendingCount} /></strong>
        <small className="ob-label">{pendingCount === 1 ? "pedido pendente" : "pedidos pendentes"}</small>
      </section>
      <section className="ob-card" aria-label="Pedidos por situação">
        <div className="ob-head"><div><h2>Por situação</h2><p>{pendingCount + approvedCount + rejectedCount} pedido(s) no total</p></div></div>
        <ul className="ob-bars">{[["Pendentes", pendingCount], ["Aprovados", approvedCount], ["Recusados", rejectedCount]].map(([label, value]) => <li key={label}><div><span>{label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${Number(value) / barMax * 100}%` }} /></span><b>{value}</b></div></li>)}</ul>
        <ul className="rail-rules"><li>Só antes da entrega do produto.</li><li>Só antes de a antecipação ser enviada à loja.</li><li>Ao aprovar: parcelas, boletos e Pix Automático são cancelados.</li></ul>
      </section>
    </div>

    <section className="ob-card" aria-labelledby="cn-inbox">
      <div className="ob-head"><div><h2 id="cn-inbox">Caixa de entrada</h2><p>{filter === "pendentes" ? "Pedidos pendentes, do mais antigo ao mais novo." : "Pendentes e já decididos, até 200 pedidos."}</p></div></div>
      <FilterChips active={filter} items={[{ key: "pendentes", label: "Pendentes", href: "/operador/cancelamentos", count: pendingCount }, { key: "todos", label: "Todos", href: "/operador/cancelamentos?filtro=todos", count: pendingCount + approvedCount + rejectedCount }]} />
      {!error && rows.length === 0 && <div className="cn-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>{filter === "pendentes" ? "Nenhum pedido esperando decisão." : "Nenhum pedido de cancelamento ou devolução."}</strong><span>A loja pede pela ficha da venda. Você decide aqui, com a regra conferida e o efeito nas parcelas à vista.</span><Link className="ob-btn is-dark" href="/operador/vendas">Ver vendas</Link></div>}
      {urgent && <article className="cn-urgent" aria-label="Pedido mais antigo"><span className="ob-chip is-on">Mais antigo</span>{card(urgent)}</article>}
      {open.length > 1 && <div className="ob-cols cn-lanes">{lanes.map((lane) => <section key={lane.key} className="ob-col" aria-label={lane.title}>
        <header><span>{lane.title}</span><span>{lane.items.length}</span></header>
        {lane.items.length === 0 ? <p className="ob-ghost">{lane.hint}: nada aqui</p> : <ul className="cn-items">{lane.items.map((row) => <li key={row.id} className="cn-item">{card(row)}</li>)}</ul>}
      </section>)}</div>}
      {decided.length > 0 && <div className="cn-history"><h3>Já decididos</h3><ul className="ob-list">{decided.map((row) => {
        const sale = saleById.get(row.sale_id);
        return <li key={row.id}><div><span className="ob-txt"><strong>{KIND[row.kind] ?? row.kind} · {storeName.get(row.store_id) ?? "Loja"}</strong><small>{row.decided_at ? formatDateTime(row.decided_at) : formatDateTime(row.created_at)}{sale ? ` · ${formatCents(Number(sale.sale_amount_cents))}` : ""}{row.decision_note ? ` · Nota: ${row.decision_note}` : ""}</small></span>{sale && <Link className="table-link action-control" href={`/operador/solicitacoes/${sale.application_id}`}>Abrir</Link>}<span className={`status-pill ${STATUS[row.status]?.tone ?? "status-review"}`}>{STATUS[row.status]?.label ?? row.status}</span></div></li>;
      })}</ul></div>}
      {rows.length === 200 && <p className="ob-quiet">Mostrando os 200 pedidos mais recentes.</p>}
    </section>
  </div>;
}
