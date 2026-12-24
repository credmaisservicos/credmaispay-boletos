import Link from "next/link";
import { AdminConfirmAction } from "@/components/operator/admin-confirm-action";
import { decideSaleCancellation } from "@/app/actions/store-tools";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { CONTRACT_STATUS_LABELS, ENTRY_STATUS_LABELS, formatCents, formatDateTime, installmentDisplay, INSTALLMENT_LABELS, todayInBrazil } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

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
type SaleContext = {
  id: string;
  application_id: string;
  sale_amount_cents: number;
  entry_cents: number;
  entry_status: string;
  entry_paid_at: string | null;
  installment_count: number;
  total_installments_cents: number;
  status: string;
};
type InstallmentContext = {
  sale_id: string;
  installment_number: number;
  amount_cents: number;
  paid_amount_cents: number | null;
  paid_at: string | null;
  due_on: string;
  status: string;
};
type ContractContext = { sale_id: string; status: string; template_version: number; accepted_at: string | null };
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
    selectByIds<SaleContext>(
      client,
      "sales",
      "id, application_id, sale_amount_cents, entry_cents, entry_status, entry_paid_at, installment_count, total_installments_cents, status",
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
  const selectedSale = selected ? saleById.get(selected.sale_id) : undefined;
  const [{ data: selectedInstallments }, { data: selectedContracts }] = selected
    ? await Promise.all([
        client.from("installments").select("sale_id, installment_number, amount_cents, paid_amount_cents, paid_at, due_on, status").eq("sale_id", selected.sale_id).order("installment_number"),
        client.from("sale_contracts").select("sale_id, status, template_version, accepted_at").eq("sale_id", selected.sale_id).order("created_at", { ascending: false }).limit(1),
      ])
    : [{ data: [] as InstallmentContext[] }, { data: [] as ContractContext[] }];
  const selectedContract = (selectedContracts ?? [])[0] as ContractContext | undefined;
  const selectedInstallmentRows = (selectedInstallments ?? []) as InstallmentContext[];
  const today = todayInBrazil();
  const statusLabel = (map: Record<string, string>, status: string) => map[status] ?? "Situação não reconhecida";
  const unknownStatus = (map: Record<string, string>, status: string) => map[status] ? statusLabel(map, status) : <span title={status}>Situação não reconhecida</span>;
  const paidInstallments = selectedInstallmentRows.reduce((sum, item) => sum + (item.status === "paid" ? Number(item.paid_amount_cents ?? item.amount_cents) : 0), 0);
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
      <AdminHeading
        title="Cancelamentos"
        description="Pedidos para cancelar uma venda já aprovada. Confira a regra e o efeito nas parcelas antes de decidir."
        actions={
          <>
            <Link className="btn" href="/operador/vendas">
              Ver vendas
            </Link>
          </>
        }
      />
      {params.decidido && <div className="notice success">Decisão registrada e loja avisada.</div>}
      {errorText && <div className="notice danger">{errorText}</div>}
      <AdminMetrics>
        <AdminMetric label="Pendentes" value={pending.count ?? "—"} />
        <AdminMetric label="Aprovados" value={approved.count ?? "—"} />
        <AdminMetric label="Recusados" value={rejected.count ?? "—"} />
      </AdminMetrics>
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs" aria-label="Filtrar pedidos">
            <Link className={`tab${filter === "pendentes" ? " active" : ""}`} href={href()}>
              Pendentes<span className="t-count">{pending.count ?? 0}</span>
            </Link>
            <Link className={`tab${filter === "todos" ? " active" : ""}`} href={href({ filtro: "todos" })}>
              Todos
            </Link>
          </nav>
        </AdminBar>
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
          <AdminTable label="Pedidos de cancelamento" scroll>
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
          </AdminTable>
        )}
      </AdminPanel>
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
                  <div>
                    <dt>Contrato</dt>
                    <dd>{selectedContract ? <>{unknownStatus(CONTRACT_STATUS_LABELS, selectedContract.status)} · versão {selectedContract.template_version}{selectedContract.accepted_at ? ` · aceito em ${formatDateTime(selectedContract.accepted_at)}` : ""}</> : "Não encontrado"}</dd>
                  </div>
                  <div>
                    <dt>Entrada</dt>
                    <dd>{selectedSale ? <>{formatCents(Number(selectedSale.entry_cents))} · {unknownStatus(ENTRY_STATUS_LABELS, selectedSale.entry_status)}{selectedSale.entry_paid_at ? ` em ${formatDateTime(selectedSale.entry_paid_at)}` : ""}</> : "—"}</dd>
                  </div>
                  <div>
                    <dt>Parcelas</dt>
                    <dd>{selectedSale ? `${selectedSale.installment_count} · total contratado ${formatCents(Number(selectedSale.total_installments_cents))}` : "—"}</dd>
                  </div>
                </dl>
              </div>
              <div className="d-section">
                <h3>Pagamentos e impacto financeiro</h3>
                {selectedInstallmentRows.length ? (
                  <ul className="plain-list">
                    {selectedInstallmentRows.map((item) => <li key={`${selected.sale_id}:${item.installment_number}`}><b>Parcela {item.installment_number}</b> · {formatCents(Number(item.amount_cents))} · {INSTALLMENT_LABELS[item.status] ? installmentDisplay(item.status, item.due_on, today).label : <span title={item.status}>Situação não reconhecida</span>}{item.status === "paid" ? ` · recebido ${formatCents(Number(item.paid_amount_cents ?? item.amount_cents))}` : ""}</li>)}
                  </ul>
                ) : <p className="small muted">Parcelas não disponíveis nesta consulta.</p>}
                <p className="small muted">Recebido em parcelas: {formatCents(paidInstallments)}. Aprovar solicita o cancelamento da venda e o estorno das cobranças; o estorno permanece pendente até a confirmação do provedor e não é exibido como concluído. Recusar mantém a venda e avisa o motivo.</p>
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
