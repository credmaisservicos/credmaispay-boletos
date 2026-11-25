import { IntentLink as Link } from "@/components/intent-link";
import Form from "next/form";
import { ChevronRight, Search, ShoppingBag, Store } from "lucide-react";
import { Progress } from "../progress";
import { openItems, purchaseOutstandingCents, requireCustomerOverview, type CustomerPurchase } from "@/lib/customer/session";
import { dayLong, dayShort, localDay, money } from "../format";
import { purchaseListQuery } from "../navigation.mjs";

type Params = { q?: string | string[]; status?: string | string[]; periodo?: string | string[] };
const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

export default async function CustomerPurchasesPage({ searchParams }: { searchParams: Promise<Params> }) {
  const overview = await requireCustomerOverview();
  const params = await searchParams;
  const q = (typeof params.q === "string" ? params.q : "").trim().slice(0, 120);
  const status = params.status === "andamento" || params.status === "quitadas" ? params.status : "todas";
  const filters = purchaseListQuery({ status, q, periodo: params.periodo });
  const month = filters.get("periodo") ?? "";
  const query = filters.toString();
  const listHref = (nextStatus = status, search = q, period = month) => {
    const next = purchaseListQuery({ status: nextStatus, q: search, periodo: period }).toString();
    return next ? `/cliente/compras?${next}` : "/cliente/compras";
  };
  const items = openItems(overview);
  const openOf = (purchase: CustomerPurchase) => items.filter((item) => item.purchase.sale_id === purchase.sale_id);
  const isDone = (purchase: CustomerPurchase) => purchase.status !== "cancelled" && (purchase.status === "paid" || purchase.installments.length > 0) && purchaseOutstandingCents(purchase) === 0;
  const searchTerm = normalize(q);
  const matches = overview.purchases.filter((purchase) => (!month || localDay(purchase.created_at).startsWith(month)) && normalize(`${purchase.product} ${purchase.store}`).includes(searchTerm));
  const shown = matches.filter((purchase) => status === "todas" || (status === "quitadas" ? isDone(purchase) : purchase.status !== "cancelled" && !isDone(purchase)))
    .sort((a, b) => Number(isDone(a)) - Number(isDone(b)) || b.created_at.localeCompare(a.created_at));
  const card = (purchase: CustomerPurchase) => {
    const agreement = purchase.agreement?.status === "active" || purchase.agreement?.status === "completed";
    const installments = agreement ? purchase.agreement!.installments : purchase.installments;
    const paid = installments.filter((item) => item.status === "paid").length;
    const open = openOf(purchase);
    const lateCount = open.filter((item) => item.late).length;
    const next = open[0];
    const finished = isDone(purchase);
    const contractPending = purchase.contract?.status === "pending" && purchase.status !== "cancelled";
    const total = Number(purchase.entry_cents) + Number(purchase.total_installments_cents);
    const paidCents = (purchase.entry_status === "paid" || (purchase.entry_status === "pending" && purchase.entry_charge_method === "store_pix") ? Number(purchase.entry_cents) : 0)
      + purchase.installments.filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0)
      + (purchase.agreement?.installments ?? []).filter((item) => item.status === "paid").reduce((sum, item) => sum + Number(item.paid_amount_cents ?? item.amount_cents), 0);
    return <Link key={purchase.sale_id} href={`/cliente/compras/${purchase.sale_id}${query ? `?${query}` : ""}${contractPending ? "#contrato" : ""}`} className="capp-card capp-purchase">
      <div className="capp-purchase-head"><span className="capp-row-icon"><ShoppingBag size={21} aria-hidden /></span><div><strong>{purchase.product}</strong><small><Store size={12} className="inline" aria-hidden /> {purchase.store} · {dayLong(localDay(purchase.created_at))}</small></div><ChevronRight size={18} className="capp-chevron" aria-hidden /></div>
      <div className="capp-finance-feature-head">
        {purchase.status === "cancelled" ? <span className="capp-pill">Cancelada</span> : finished ? <span className="capp-pill is-good">Quitada</span> : <span className={`capp-pill ${lateCount ? "is-bad" : "is-info"}`}>{contractPending ? "Contrato pendente" : lateCount ? `${lateCount} em atraso` : agreement ? "Acordo em andamento" : "Em andamento"}</span>}
        {next && <span className="capp-muted">{next.label === "Entrada" ? "Entrada pendente" : <>{next.late ? "Venceu" : "Próximo vencimento"} em {dayShort(next.due_on)}</>}</span>}
      </div>
      <div className="capp-grid">
        <div><span>Pago</span><strong className="sensitive-value">{money(paidCents)}</strong></div>
        <div><span>{finished || purchase.status === "cancelled" ? "Total da compra" : "Saldo em aberto"}</span><strong className="sensitive-value">{money(finished || purchase.status === "cancelled" ? total : purchaseOutstandingCents(purchase))}</strong></div>
      </div>
      {installments.length > 0 && <><Progress value={paid} max={installments.length} text={`${paid} de ${installments.length} parcelas pagas${agreement ? " no acordo" : ""}`} /><p className="capp-muted">{paid} de {installments.length} {agreement ? "pagamentos do acordo pagos" : "parcelas pagas"}</p></>}
      <span className="capp-back-link">{contractPending ? "Ler e aceitar contrato" : "Ver compra e parcelas"} <ChevronRight size={16} aria-hidden /></span>
    </Link>;
  };
  return <>
    <div className="capp-page-heading"><h1 className="capp-title">Suas compras</h1><p>Confira o saldo, as parcelas e os documentos de cada compra.</p></div>
    <Form action="/cliente/compras" className="capp-search-form">
      <label className="sr-only" htmlFor="purchase-search">Buscar por produto ou loja</label><Search size={20} aria-hidden />
      <input id="purchase-search" name="q" type="search" defaultValue={q} placeholder="Buscar produto ou loja…" maxLength={120} autoComplete="off" />
      <input type="hidden" name="status" value={status} />{month && <input type="hidden" name="periodo" value={month} />}<button type="submit">Buscar</button>
    </Form>
    <nav className="capp-segments" aria-label="Filtrar compras">{([{ id: "todas", label: "Todas" }, { id: "andamento", label: "Em andamento" }, { id: "quitadas", label: "Quitadas" }] as const).map((tab) => <Link key={tab.id} href={listHref(tab.id)} aria-current={tab.id === status ? "page" : undefined}>{tab.label}</Link>)}</nav>
    {overview.purchases.length > 0 && <details className="capp-card capp-fold">
      <summary>Período{month && ` · ${month.split("-").reverse().join("/")}`} <ChevronRight size={17} aria-hidden /></summary>
      <Form action="/cliente/compras" className="capp-form capp-fold-body">
        <label htmlFor="purchase-month">Mês da compra</label>
        <input id="purchase-month" name="periodo" type="month" defaultValue={month} min="2000-01" max="2099-12" />
        <input type="hidden" name="status" value={status} />{q && <input type="hidden" name="q" value={q} />}
        <button className="capp-button is-secondary" type="submit">Filtrar por mês</button>
        {month && <Link className="capp-back-link action-control" href={listHref(status, q, "")}>Limpar mês</Link>}
      </Form>
    </details>}
    {q && <div className="capp-search-result"><p>{shown.length} resultado{shown.length === 1 ? "" : "s"} para <strong>“{q}”</strong></p><Link className="action-control" href={listHref(status, "")}>Limpar busca</Link></div>}
    {shown.length > 0 ? <div className="capp-list">{shown.map(card)}</div> : <div className="capp-empty"><span><ShoppingBag size={30} aria-hidden /></span><strong>{overview.purchases.length ? "Nenhuma compra encontrada" : "Nenhuma compra ainda"}</strong><small>{overview.purchases.length ? "Tente outro produto, loja ou filtro." : "Suas compras no crediário aparecerão aqui."}</small><Link href={overview.purchases.length ? "/cliente/compras" : "/cliente/lojas"} className="capp-button is-secondary">{overview.purchases.length ? "Ver todas as compras" : "Conhecer lojas parceiras"}</Link></div>}
    {overview.purchases.length > 0 && <Link className="capp-back-link action-control" href="/cliente/documentos">Buscar contratos e recibos <ChevronRight size={16} aria-hidden /></Link>}
  </>;
}
