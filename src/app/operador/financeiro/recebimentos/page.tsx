import Link from "next/link";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminMetric, AdminMetrics, AdminPagination, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { RECEIVABLE_VIEWS as VIEWS, receivableView } from "@/lib/operator/receivables";
import { loadSaleContexts } from "@/lib/queries/billing";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

type Installment = { id: string; store_id: string; sale_id: string; installment_number: number; due_on: string; amount_cents: number; status: string };


export default async function OperatorReceivablesPage({ searchParams }: { searchParams: Promise<{ ver?: string; loja?: string; pagina?: string }> }) {
  const { client, membership } = await requireOperator();
  const canExport = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const today = todayInBrazil();
  const view = receivableView(params.ver);
  const store = parseUnitId(params.loja) ?? "";
  const requestedPage = Math.max(1, Math.floor(Number(params.pagina)) || 1);
  const [{ data: summaryRows, error: summaryError }, { data: page, error: listError }, { data: stores }] = await Promise.all([
    client.rpc("billing_summary", { p_store_id: store || null }),
    client.rpc("operator_billing_installment_page", { p_today: today, p_store_id: store || null, p_day: null, p_filter: view.filter, p_query: "", p_page: requestedPage }),
    loadOperatorStoreOptions(client),
  ]);
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[])
    .map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const total = (bucket: string) => summary.get(bucket) ?? { count: 0, cents: 0 };
  const open = total("open"), overdue = total("overdue"), paid = total("paid");
  const upcoming = { count: Math.max(0, open.count - overdue.count), cents: Math.max(0, open.cents - overdue.cents) };
  const rows = (page?.rows ?? []) as Installment[];
  const count = Number(page?.total ?? 0);
  const current = Number(page?.page ?? requestedPage);
  const sales = await loadSaleContexts(client, rows.map((row) => row.sale_id));
  const storeName = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const href = (next: { ver?: string; pagina?: number }) => {
    const search = new URLSearchParams();
    const key = next.ver ?? view.key;
    if (key !== VIEWS[0].key) search.set("ver", key);
    if (store) search.set("loja", store);
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    const query = search.toString();
    return query ? `/operador/financeiro/recebimentos?${query}` : "/operador/financeiro/recebimentos";
  };
  const totals = { proximos: upcoming, atrasados: overdue, pagos: paid };
  // Network view: the same three totals for every store, so the stores can be compared side by side.
  type Totals = { upcoming: number; overdue: number; paid: number; count: number };
  const byStore: { id: string; name: string; totals: Totals }[] = store ? [] : (await Promise.all((stores ?? []).map(async (row) => {
    const { data } = await client.rpc("billing_summary", { p_store_id: row.id });
    const buckets = new Map(((data ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).map((item) => [item.bucket, item]));
    const cents = (bucket: string) => Number(buckets.get(bucket)?.amount_cents ?? 0);
    return { id: row.id, name: row.name as string, totals: { upcoming: Math.max(0, cents("open") - cents("overdue")), overdue: cents("overdue"), paid: cents("paid"), count: Number(buckets.get("all")?.installment_count ?? 0) } };
  }))).filter((row) => row.totals.count > 0 || row.totals.upcoming + row.totals.overdue + row.totals.paid > 0)
    .sort((a, b) => b.totals.overdue - a.totals.overdue || b.totals.upcoming - a.totals.upcoming || a.name.localeCompare(b.name, "pt-BR"));
  const exportHref = `/operador/financeiro/recebimentos/exportar?${new URLSearchParams({ ver: view.key, ...(store ? { loja: store } : {}) })}`;

  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro" title="Recebimentos" description="Parcelas dos clientes de toda a rede: o que vence, o que está em atraso e o que já foi pago." actions={canExport ? <a className="a2-button" href={exportHref}>Exportar {view.label.toLowerCase()} (CSV)</a> : undefined} />
    <AdminMetrics>
      {VIEWS.map((item) => <AdminMetric key={item.key} label={item.label} value={<Link href={href({ ver: item.key })}>{formatCents(totals[item.key].cents)}</Link>} hint={`${totals[item.key].count} parcela(s)`} />)}
    </AdminMetrics>
    <AdminPanel title={view.label} description={store ? `Loja ${storeName.get(store) ?? ""}` : "Todas as lojas"}>
      <form action="/operador/financeiro/recebimentos" method="get" className="a2-filter-box a2-receivables-filters">
        {view.key !== VIEWS[0].key && <input type="hidden" name="ver" value={view.key} />}
        <label className="a2-field">Loja<select name="loja" defaultValue={store}><option value="">Todas as lojas</option>{(stores ?? []).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <button type="submit" className="a2-button is-primary">Filtrar</button>
      </form>
      <nav className="a2-receivables-tabs" aria-label="Situação das parcelas">{VIEWS.map((item) => <Link key={item.key} href={href({ ver: item.key })} aria-current={item.key === view.key ? "page" : undefined}>{item.label} <span>{totals[item.key].count}</span></Link>)}</nav>
      {(summaryError || listError) && <AdminAlert tone="danger">Não foi possível carregar as parcelas. Atualize para tentar novamente.</AdminAlert>}
      {!listError && rows.length === 0 && <AdminEmpty title={view.empty} description={store ? "Mude a loja para ver as demais." : undefined} />}
      {rows.length > 0 && <AdminTable label={view.label}><thead><tr><th scope="col">Cliente</th><th scope="col">Loja</th><th scope="col">Parcela</th><th scope="col">Vencimento</th><th scope="col">Valor</th><th scope="col">Situação</th></tr></thead><tbody>
        {rows.map((row) => {
          const sale = sales.get(row.sale_id);
          const late = row.status !== "paid" && row.due_on < today;
          return <tr key={row.id}>
            <td>{sale ? <Link href={`/operador/solicitacoes/${sale.applicationId}`}>{sale.customerName}</Link> : <strong>Cliente</strong>}<small>{sale?.protocol ?? ""}</small></td>
            <td>{storeName.get(row.store_id) ?? "Loja"}</td>
            <td>{row.installment_number} / {sale?.installmentCount ?? "—"}</td>
            <td>{formatDay(row.due_on)}</td>
            <td>{formatCents(row.amount_cents)}</td>
            <td>{row.status === "paid" ? <AdminBadge tone="success">Paga</AdminBadge> : late ? <AdminBadge tone="danger">Em atraso</AdminBadge> : <AdminBadge tone="info">A vencer</AdminBadge>}</td>
          </tr>;
        })}
      </tbody></AdminTable>}
      <AdminPagination page={current} count={count} pageSize={50} href={(next) => href({ pagina: next })} label="Páginas de recebimentos" />
      {view.key === "atrasados" && rows.length > 0 && <p className="a2-helptext">Para cobrar, abra a <Link href="/operador/cobranca-hoje">Cobrança de hoje</Link> ou <Link href="/operador/vencidas">Em atraso e acordos</Link>.</p>}
    </AdminPanel>
    {byStore.length > 0 && <AdminPanel title="Por loja" description="Ordenado pelo valor em atraso. Escolha uma loja para ver as parcelas dela.">
      <AdminTable label="Recebimentos por loja"><thead><tr><th scope="col">Loja</th><th scope="col">Próximos pagamentos</th><th scope="col">Atrasados</th><th scope="col">Pagos</th></tr></thead><tbody>
        {byStore.map((row) => <tr key={row.id}><td><Link href={`/operador/financeiro/recebimentos?${new URLSearchParams({ ...(view.key !== VIEWS[0].key ? { ver: view.key } : {}), loja: row.id })}`}>{row.name}</Link></td><td>{formatCents(row.totals.upcoming)}</td><td>{row.totals.overdue > 0 ? <AdminBadge tone="danger">{formatCents(row.totals.overdue)}</AdminBadge> : formatCents(0)}</td><td>{formatCents(row.totals.paid)}</td></tr>)}
      </tbody></AdminTable>
    </AdminPanel>}
  </AdminScreen>;
}
