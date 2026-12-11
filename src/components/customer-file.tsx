import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AlertTriangle, CalendarClock, CheckCircle2, ReceiptText, ShoppingBag, Wallet } from "lucide-react";
import { ApplicationStatus, Metric } from "@/components/ui";
import { TableScroll } from "@/components/ui/data-table";
import { selectByIds } from "@/lib/queries/batch";
import { AUDIT_EVENT_LABELS, formatCents, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

type App = { id: string; store_id: string; protocol: string; status: string; proposed_sale_amount_cents: number; sale_description: string | null; created_at: string };
type Sale = { id: string; application_id: string; store_id: string; status: string; sale_amount_cents: number; entry_cents: number; entry_status: string; entry_paid_at: string | null; installment_count: number; total_installments_cents: number; created_at: string };
type Installment = { sale_id: string; installment_number: number; due_on: string; amount_cents: number; paid_amount_cents: number | null; status: string; paid_at: string | null; agreement_id: string | null };

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

/**
 * Customer financial file and history: purchases, installments, punctuality, open and overdue
 * balances, and a merged timeline. Reads with the caller's session (a store sees only its own
 * customer; an operator passes every customer record of the same CPF). Collection contacts are
 * read only for operators (RLS hides them from stores anyway).
 */
export async function CustomerFile({ client, customerIds, area, storeNames, section }: { client: SupabaseClient; customerIds: string[]; area: "store" | "operator"; storeNames?: Map<string, string>; /** Store file tabs: only that part, in one column. Omitted renders the whole file (operator). */ section?: "resumo" | "compras" | "historico" }) {
  const today = todayInBrazil();
  const prefix = area === "operator" ? "/operador" : "/loja";
  const { data: apps } = await selectByIds<App>(client, "applications", "id, store_id, protocol, status, proposed_sale_amount_cents, sale_description, created_at", customerIds, "customer_id");
  const { data: sales } = await selectByIds<Sale>(client, "sales", "id, application_id, store_id, status, sale_amount_cents, entry_cents, entry_status, entry_paid_at, installment_count, total_installments_cents, created_at", apps.map((row) => row.id), "application_id");
  const [{ data: installments }, { data: events }, { data: contacts }, { data: decisions }] = await Promise.all([
    selectByIds<Installment>(client, "installments", "sale_id, installment_number, due_on, amount_cents, paid_amount_cents, status, paid_at, agreement_id", sales.map((row) => row.id), "sale_id"),
    selectByIds<{ application_id: string; event_type: string; created_at: string }>(client, "audit_events", "application_id, event_type, created_at", apps.map((row) => row.id), "application_id"),
    area === "operator" ? selectByIds<{ sale_id: string; channel: string; outcome: string; promised_on: string | null; note: string | null; created_at: string }>(client, "collection_contacts", "sale_id, channel, outcome, promised_on, note, created_at", sales.map((row) => row.id), "sale_id") : Promise.resolve({ data: [] }),
    selectByIds<{ application_id: string; action: string; reason: string | null; created_at: string }>(client, "application_decisions", "application_id, action, reason, created_at", apps.map((row) => row.id), "application_id"),
  ]);
  const appById = new Map(apps.map((row) => [row.id, row]));
  const saleByApp = new Map(sales.map((row) => [row.application_id, row]));
  const active = installments.filter((row) => row.status !== "cancelled" && !row.agreement_id);
  const paid = active.filter((row) => row.status === "paid");
  const open = active.filter((row) => row.status !== "paid");
  const overdue = open.filter((row) => row.due_on < today);
  const paidCents = paid.reduce((sum, row) => sum + Number(row.paid_amount_cents ?? row.amount_cents), 0)
    + sales.filter((sale) => sale.entry_status === "paid").reduce((sum, sale) => sum + Number(sale.entry_cents), 0);
  const openCents = open.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const overdueCents = overdue.reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const onTime = paid.filter((row) => row.paid_at && localDay(row.paid_at) <= row.due_on).length;
  const punctuality = paid.length ? Math.round(onTime / paid.length * 100) : null;
  const avgDelay = paid.length ? Math.round(paid.reduce((sum, row) => sum + Math.max(0, row.paid_at ? daysBetween(row.due_on, localDay(row.paid_at)) : 0), 0) / paid.length) : null;
  const worstLate = overdue.reduce((max, row) => Math.max(max, daysBetween(row.due_on, today)), 0);
  const next = [...open].filter((row) => row.due_on >= today).sort((a, b) => a.due_on.localeCompare(b.due_on))[0];
  const activeSales = sales.filter((sale) => sale.status !== "cancelled");
  const decided = decisions.filter((row) => row.action !== "needs_information");
  const situation = overdue.length ? (worstLate > 30 ? { label: "Inadimplente (mais de 30 dias)", tone: "status-declined" } : { label: "Em atraso", tone: "status-pending" })
    : activeSales.length ? { label: "Em dia", tone: "status-approved" } : { label: "Sem compras ativas", tone: "status-review" };

  // Timeline: request events, decisions, payments and (operator) collection contacts.
  const saleApp = new Map(sales.map((sale) => [sale.id, appById.get(sale.application_id)]));
  const timeline = [
    ...events.filter((event) => !["document.accessed", "boleto.registered"].includes(event.event_type)).map((event) => ({ at: event.created_at, title: AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type, detail: appById.get(event.application_id)?.protocol ?? "", href: `${prefix}/solicitacoes/${event.application_id}` })),
    ...paid.filter((row) => row.paid_at).map((row) => ({ at: row.paid_at!, title: `Parcela ${row.installment_number} paga · ${formatCents(Number(row.paid_amount_cents ?? row.amount_cents))}`, detail: `${saleApp.get(row.sale_id)?.protocol ?? ""}${row.paid_at && localDay(row.paid_at) > row.due_on ? ` · ${daysBetween(row.due_on, localDay(row.paid_at))} dia(s) de atraso` : " · em dia"}`, href: `${prefix}/solicitacoes/${saleApp.get(row.sale_id)?.id ?? ""}` })),
    ...contacts.map((row) => ({ at: row.created_at, title: `Contato de cobrança (${row.channel})`, detail: `${row.outcome}${row.promised_on ? ` · prometeu para ${formatDay(row.promised_on)}` : ""}${row.note ? ` · ${row.note}` : ""}`, href: `${prefix}/solicitacoes/${saleApp.get(row.sale_id)?.id ?? ""}` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 80);

  const boughtCents = activeSales.reduce((sum, sale) => sum + Number(sale.sale_amount_cents), 0);
  // Store file: one money strip with a proportional bar (paid, still to fall due, overdue).
  const upcomingCents = openCents - overdueCents, barBase = Math.max(1, paidCents + openCents);
  const share = (cents: number) => `${Math.round(cents / barBase * 1000) / 10}%`;
  const moneyPart = area === "store" ? <section className="chronicle-widget cf-money" aria-label="Financeiro do cliente">
      <dl className="cf-money-row">
        <div><dt>Comprado</dt><dd>{formatCents(boughtCents)}</dd><small>{activeSales.length} compra(s) ativa(s) · {apps.length} solicitação(ões)</small></div>
        <div><dt><i className="is-paid" aria-hidden /> Pago</dt><dd>{formatCents(paidCents)}</dd><small>{paid.length} parcela(s) + entradas</small></div>
        <div><dt><i className="is-open" aria-hidden /> Em aberto</dt><dd>{formatCents(openCents)}</dd><small>{next ? `próxima: ${formatDay(next.due_on)} · ${formatCents(Number(next.amount_cents))}` : "nenhuma a vencer"}</small></div>
        <div className={overdue.length ? "is-bad" : undefined}><dt><i className="is-late" aria-hidden /> Vencido</dt><dd>{formatCents(overdueCents)}</dd><small>{overdue.length ? `${overdue.length} parcela(s) · maior atraso ${worstLate} dia(s)` : "nada vencido"}</small></div>
      </dl>
      <div className="cf-money-bar" role="img" aria-label={`Pago ${formatCents(paidCents)}, a vencer ${formatCents(upcomingCents)}, vencido ${formatCents(overdueCents)}`}>
        {paidCents + openCents === 0 ? <i className="is-empty" /> : <><i className="is-paid om-grow" style={{ width: share(paidCents) }} /><i className="is-open om-grow" style={{ width: share(upcomingCents) }} /><i className="is-late om-grow" style={{ width: share(overdueCents) }} /></>}
      </div>
      <p className="ob-quiet">{paidCents + openCents === 0 ? "A barra mostra o pago, o que vai vencer e o vencido assim que houver parcelas." : `Pago ${share(paidCents)} · a vencer ${share(upcomingCents)} · vencido ${share(overdueCents)} do total das parcelas e entradas.`}</p>
    </section> : <section className="metric-grid" aria-label="Financeiro do cliente">
      <Metric label="Comprado" value={formatCents(boughtCents)} note={`${activeSales.length} compra(s) ativa(s) · ${apps.length} solicitação(ões)`} icon={<ShoppingBag size={16} />} />
      <Metric label="Pago" value={formatCents(paidCents)} note={`${paid.length} parcela(s) + entradas`} icon={<CheckCircle2 size={16} />} />
      <Metric label="Em aberto" value={formatCents(openCents)} note={next ? `próxima: ${formatDay(next.due_on)} · ${formatCents(Number(next.amount_cents))}` : "nenhuma a vencer"} icon={<CalendarClock size={16} />} />
      <Metric label="Vencido" value={formatCents(overdueCents)} note={overdue.length ? `${overdue.length} parcela(s) · maior atraso ${worstLate} dia(s)` : "nada vencido"} icon={<AlertTriangle size={16} />} accent={overdue.length > 0} />
    </section>;
  const behaviourPart = <section className="detail-card">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2><Wallet size={15} className="mr-1 inline" />Comportamento de pagamento</h2><span className={`status-pill ${situation.tone}`}>{situation.label}</span></div>
          <div className="detail-data-grid mt-3">
            <Data label="Pontualidade" value={punctuality === null ? "Sem pagamentos ainda" : `${punctuality}% pagas em dia (${onTime} de ${paid.length})`} />
            <Data label="Atraso médio ao pagar" value={avgDelay === null ? "—" : `${avgDelay} dia(s)`} />
            <Data label="Aprovações" value={decided.length ? `${decided.filter((row) => row.action === "approved").length} de ${decided.length} decisões` : "—"} />
            <Data label="Cliente desde" value={apps.length ? formatDay(localDay([...apps].sort((a, b) => a.created_at.localeCompare(b.created_at))[0].created_at)) : "—"} />
          </div>
        </section>;
  const purchasesPart = <>
        <section className="detail-card">
          <h2><ReceiptText size={15} className="mr-1 inline" />Compras e parcelas</h2><p>{sales.length ? "Cada compra com a situação das parcelas hoje." : "Nenhuma compra concluída."}</p>
          {sales.length > 0 && <TableScroll label="Compras e parcelas"><table className="data-table customer-sales-table md:min-w-[720px]" role="table" aria-label="Compras e parcelas">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">Compra</th>{area === "operator" && <th scope="col" role="columnheader">Loja</th>}
              <th scope="col" role="columnheader">Valor</th><th scope="col" role="columnheader">Parcelas</th><th scope="col" role="columnheader">Em aberto</th>
              <th scope="col" role="columnheader">Situação</th><th scope="col" role="columnheader"><span className="screen-reader-only">Carnê</span></th>
            </tr></thead>
            <tbody role="rowgroup">{[...sales].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((sale) => {
              const own = active.filter((row) => row.sale_id === sale.id);
              const late = own.filter((row) => row.status !== "paid" && row.due_on < today);
              const app = appById.get(sale.application_id);
              return <tr role="row" key={sale.id} className={late.length ? "is-priority" : ""}>
                <td role="cell" data-label="Compra"><Link className="row-title" href={`${prefix}/solicitacoes/${sale.application_id}`}>{app?.protocol}</Link><small>{app?.sale_description || "Compra"} · {formatDay(localDay(sale.created_at))}</small></td>
                {area === "operator" && <td role="cell" data-label="Loja">{storeNames?.get(sale.store_id) ?? "—"}</td>}
                <td role="cell" data-label="Valor" className="font-bold">{formatCents(Number(sale.sale_amount_cents))}<small>entrada {formatCents(Number(sale.entry_cents))}{Number(sale.entry_cents) > 0 ? ` · ${sale.entry_status === "paid" ? "paga" : "pendente"}` : ""}</small></td>
                <td role="cell" data-label="Parcelas">{own.filter((row) => row.status === "paid").length}/{sale.installment_count} pagas<small>total {formatCents(Number(sale.total_installments_cents))}</small></td>
                <td role="cell" data-label="Em aberto">{formatCents(own.filter((row) => row.status !== "paid").reduce((sum, row) => sum + Number(row.amount_cents), 0))}{late.length > 0 && <small className="!font-bold !text-[var(--bad)]">{late.length} vencida(s)</small>}</td>
                <td role="cell" data-label="Situação"><span className={`status-pill ${sale.status === "cancelled" ? "status-declined" : late.length ? "status-pending" : own.every((row) => row.status === "paid") && own.length ? "status-approved" : "status-review"}`}>{sale.status === "cancelled" ? "Cancelada" : late.length ? "Em atraso" : own.every((row) => row.status === "paid") && own.length ? "Quitada" : "Em dia"}</span></td>
                <td role="cell"><Link className="row-subtle-link whitespace-nowrap" href={`/crediario/carnes/${sale.id}`}>Carnê</Link></td>
              </tr>;
            })}</tbody>
          </table></TableScroll>}
          {active.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-[11px] font-semibold text-brand disclosure-button">Ver todas as parcelas ({active.length})</summary>
            <div className="overflow-x-auto"><table className="installment-table mt-2 min-w-[560px]"><thead><tr><th>Compra</th><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Situação</th></tr></thead>
              <tbody>{[...active].sort((a, b) => a.due_on.localeCompare(b.due_on)).map((row) => <tr key={`${row.sale_id}-${row.installment_number}`}>
                <td>{saleApp.get(row.sale_id)?.protocol}</td><td>{row.installment_number}</td><td>{formatDay(row.due_on)}</td><td>{formatCents(Number(row.amount_cents))}</td>
                <td>{row.status === "paid" ? `Paga em ${row.paid_at ? formatDay(localDay(row.paid_at)) : "—"}${row.paid_at && localDay(row.paid_at) > row.due_on ? ` (${daysBetween(row.due_on, localDay(row.paid_at))}d de atraso)` : ""}` : row.due_on < today ? <span className="font-semibold text-[var(--bad)]">Vencida há {daysBetween(row.due_on, today)} dia(s)</span> : "A vencer"}</td>
              </tr>)}</tbody></table></div>
          </details>}
        </section>

        <section className="detail-card">
          <h2>Solicitações</h2><p>{apps.length} no total.</p>
          <ol className="timeline">{[...apps].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((app) => <li key={app.id}>
            <strong><Link className="row-title !inline" href={`${prefix}/solicitacoes/${app.id}`}>{app.protocol}</Link> · {formatCents(Number(app.proposed_sale_amount_cents))}{area === "operator" && storeNames ? ` · ${storeNames.get(app.store_id) ?? ""}` : ""}</strong>
            <small>{formatDateTime(app.created_at)}</small><span><ApplicationStatus status={saleByApp.has(app.id) && app.status === "sale_completed" ? "sale_completed" : app.status} /></span>
          </li>)}</ol>
        </section>
  </>;
  const historyPart = <section className="detail-card">
          <h2>Histórico</h2><p>Solicitações, decisões, pagamentos{area === "operator" ? " e contatos de cobrança" : ""}, do mais recente ao mais antigo.</p>
          {timeline.length === 0 ? <p className="text-xs text-muted">Nenhum evento ainda.</p>
            : <ol className="timeline">{timeline.map((item, index) => <li key={`${item.at}-${index}`}><strong>{item.title}</strong><small>{formatDateTime(item.at)}</small>{item.detail && <span><Link className="table-link" href={item.href}>{item.detail}</Link></span>}</li>)}</ol>}
        </section>;
  if (section) return <div className="cf-tab-stack">
    {section === "resumo" && <>{moneyPart}{behaviourPart}</>}
    {section === "compras" && purchasesPart}
    {section === "historico" && historyPart}
  </div>;
  return <>
    {moneyPart}

    <div className="detail-main">
      <div className="min-w-0">
        {behaviourPart}

        {purchasesPart}
      </div>

      <aside className="side-stack">
        {historyPart}
      </aside>
    </div>
  </>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
