import Link from "next/link";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { decideSaleCancellation } from "@/app/actions/store-tools";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";

type Request = {
  id: string;
  store_id: string;
  sale_id: string;
  kind: string;
  reason: string;
  status: string;
  created_at: string;
  decided_at: string | null;
  decision_note: string | null;
};
const KIND: Record<string, string> = { cancelamento: "Cancelamento", devolucao: "Devolução" };

export default async function OperatorCancellationRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; decidido?: string; erro?: string; abrir?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const filter = params.filtro === "todos" ? "todos" : "pendentes";
  let query = client
    .from("sale_cancellation_requests")
    .select("id, store_id, sale_id, kind, reason, status, created_at, decided_at, decision_note")
    .order("created_at", { ascending: false })
    .limit(200);
  if (filter === "pendentes") query = query.eq("status", "pending");
  const [{ data, error }, pending, approved, rejected] = await Promise.all([
    query,
    client.from("sale_cancellation_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    client.from("sale_cancellation_requests").select("id", { count: "exact", head: true }).eq("status", "approved"),
    client.from("sale_cancellation_requests").select("id", { count: "exact", head: true }).eq("status", "rejected"),
  ]);
  const rows = (data ?? []) as Request[];
  const [{ data: stores }, { data: sales }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(
      client,
      "stores",
      "id, name",
      rows.map((row) => row.store_id),
    ),
    selectByIds<{ id: string; application_id: string; sale_amount_cents: number }>(
      client,
      "sales",
      "id, application_id, sale_amount_cents",
      rows.map((row) => row.sale_id),
    ),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const saleById = new Map(sales.map((row) => [row.id, row]));
  const { data: applications } = await selectByIds<{ id: string; customer_id: string }>(
    client,
    "applications",
    "id, customer_id",
    sales.map((row) => row.application_id),
  );
  const customerIds = applications.map((row) => row.customer_id);
  const { data: customerRows } = customerIds.length
    ? await client.from("customers").select("id, full_name").in("id", customerIds)
    : { data: [] as { id: string; full_name: string }[] };
  const customerByApplication = new Map(
    applications.map((row) => [row.id, (customerRows ?? []).find((customer) => customer.id === row.customer_id)?.full_name ?? "Cliente"]),
  );
  for (const row of rows) {
    const sale = saleById.get(row.sale_id);
    const customer = customerByApplication.get(sale?.application_id ?? "");
    if (customer) storeName.set(row.store_id, `${storeName.get(row.store_id) ?? "Loja"} · ${customer}`);
  }
  const href = (extra: Record<string, string> = {}) => {
    const search = new URLSearchParams();
    if (filter === "todos") search.set("filtro", "todos");
    Object.entries(extra).forEach(([key, value]) => (value ? search.set(key, value) : search.delete(key)));
    return `/operador/cancelamentos${search.toString() ? `?${search}` : ""}`;
  };
  const selected = params.abrir ? rows.find((row) => row.id === params.abrir) : undefined;
  const closeHref = href();
  const errorText =
    params.erro === "nao-cancelavel"
      ? "Esta venda não pode mais ser cancelada porque já foi entregue ou está em outra etapa financeira."
      : params.erro === "cobranca"
        ? "Não foi possível cancelar a cobrança no banco. Confira a conciliação antes de tentar novamente."
        : params.erro === "permissao"
          ? "Seu perfil não tem permissão financeira para decidir este cancelamento."
          : params.erro
            ? "Não foi possível registrar a decisão. Confira o pedido e tente novamente."
            : "";
  return (
    <>
      <div className="screen-head">
        <div className="titles">
          <h1>Cancelamentos</h1>
          <div className="lede">Pedidos para cancelar uma venda já aprovada. Confira a regra e o efeito nas parcelas antes de decidir.</div>
        </div>
        <div className="head-actions">
          <Link className="btn" href="/operador/vendas">
            Ver vendas
          </Link>
        </div>
      </div>
      {params.decidido && <div className="notice success">Decisão registrada e loja avisada.</div>}
      {errorText && <div className="notice danger">{errorText}</div>}
      <div className="metrics">
        <div className="metric">
          <div className="m-label">Pendentes</div>
          <div className="m-value">{pending.count ?? "—"}</div>
        </div>
        <div className="metric">
          <div className="m-label">Aprovados</div>
          <div className="m-value">{approved.count ?? "—"}</div>
        </div>
        <div className="metric">
          <div className="m-label">Recusados</div>
          <div className="m-value">{rejected.count ?? "—"}</div>
        </div>
      </div>
      <div className="card">
        <div className="toolbar">
          <nav className="tabs" aria-label="Filtrar pedidos">
            <Link className={`tab${filter === "pendentes" ? " active" : ""}`} href={href()}>
              Pendentes<span className="t-count">{pending.count ?? 0}</span>
            </Link>
            <Link className={`tab${filter === "todos" ? " active" : ""}`} href={href({ filtro: "todos" })}>
              Todos
            </Link>
          </nav>
        </div>
        {error ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="xCircle" size={26} />
            </div>
            <h3>Não foi possível carregar os pedidos</h3>
            <p>Atualize para tentar novamente.</p>
          </div>
        ) : !rows.length ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="xCircle" size={26} />
            </div>
            <h3>Nenhum cancelamento pedido</h3>
            <p>Pedidos de cancelamento das lojas aparecem aqui.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Pedidos de cancelamento</caption>
              <thead>
                <tr>
                  <th>
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Loja</th>
                  <th className="r">Valor</th>
                  <th>Motivo</th>
                  <th>Pedido</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const sale = saleById.get(row.sale_id);
                  const store = storeName.get(row.store_id) ?? "Loja";
                  return (
                    <tr key={row.id}>
                      <td>
                        <input type="checkbox" name="ids" value={row.id} aria-label={`Selecionar ${KIND[row.kind] ?? row.kind}`} />
                      </td>
                      <td>
                        <Link className="cell-main" href={href({ abrir: row.id })}>
                          {store}
                        </Link>
                        <div className="cell-sub">
                          {KIND[row.kind] ?? row.kind} · {formatDateTime(row.created_at)}
                        </div>
                      </td>
                      <td className="r strong">{sale ? formatCents(Number(sale.sale_amount_cents)) : "—"}</td>
                      <td>{row.reason}</td>
                      <td>{row.decided_at ? formatDateTime(row.decided_at) : "Aguardando decisão"}</td>
                      <td className="r">
                        <div className="row-actions">
                          {row.status === "pending" && canFinance && (
                            <AdminConfirmAction
                              action={decideSaleCancellation}
                              hidden={{ id: row.id, approve: "true" }}
                              label="Aprovar e cancelar"
                              warning="Cancela a venda e as parcelas em aberto."
                              confirmLabel="Confirmo o cancelamento desta venda"
                            />
                          )}
                          <Link className="btn btn-sm btn-primary" href={href({ abrir: row.id })}>
                            Abrir
                          </Link>
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <Icon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              {row.status === "pending" && canFinance && (
                                <AdminConfirmAction
                                  action={decideSaleCancellation}
                                  hidden={{ id: row.id, approve: "false" }}
                                  label="Recusar pedido"
                                  warning="A venda continua ativa."
                                  confirmLabel="Confirmo a recusa do pedido"
                                />
                              )}
                              <Link href={`/operador/solicitacoes/${sale?.application_id ?? row.sale_id}`}>Abrir venda</Link>
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {selected && (
        <>
          <Link className="overlay open" href={closeHref} aria-label="Fechar pedido" />
          <aside className="drawer open" role="dialog" aria-modal="true" aria-label="Pedido de cancelamento">
            <div className="drawer-head">
              <div>
                <h2>{storeName.get(selected.store_id) ?? "Loja"}</h2>
                <p>
                  {KIND[selected.kind] ?? selected.kind} · {formatDateTime(selected.created_at)}
                </p>
                <span className="badge b-orange">Pedido em análise</span>
              </div>
              <Link className="btn btn-ghost" href={closeHref} aria-label="Fechar">
                ×
              </Link>
            </div>
            <div className="drawer-body">
              <div className="d-section">
                <h3>Pedido de cancelamento</h3>
                <dl className="kv">
                  <div>
                    <dt>Valor da venda</dt>
                    <dd>{saleById.get(selected.sale_id) ? formatCents(Number(saleById.get(selected.sale_id)!.sale_amount_cents)) : "—"}</dd>
                  </div>
                  <div>
                    <dt>Motivo</dt>
                    <dd>{selected.reason}</dd>
                  </div>
                  <div>
                    <dt>Loja</dt>
                    <dd>{storeName.get(selected.store_id) ?? "Loja"}</dd>
                  </div>
                </dl>
              </div>
              <div className="d-section">
                <p className="small muted">Aprovar estorna parcelas e avisa a loja. Recusar mantém a venda e avisa o motivo.</p>
              </div>
            </div>
            <div className="drawer-foot">
              {canFinance && selected.status === "pending" && (
                <>
                  <AdminConfirmAction
                    action={decideSaleCancellation}
                    hidden={{ id: selected.id, approve: "true" }}
                    label="Aprovar e cancelar"
                    warning="Esta ação não pode ser desfeita."
                    confirmLabel="Confirmo o cancelamento"
                  />
                  <AdminConfirmAction
                    action={decideSaleCancellation}
                    hidden={{ id: selected.id, approve: "false" }}
                    label="Recusar pedido"
                    warning="A venda continua ativa."
                    confirmLabel="Confirmo a recusa"
                  />
                </>
              )}
            </div>
          </aside>
        </>
      )}
    </>
  );
}
