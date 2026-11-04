import Link from "next/link";
import { Download, FilePlus2, Search, UserRound } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { searchTerm } from "@/lib/queries/applications";
import { selectByIds } from "@/lib/queries/batch";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { hideCpf, hidePhone } from "@/lib/ui/masks";

/** Day six months before `today` (YYYY-MM-DD). */
const sixMonthsAgo = (today: string) => { const date = new Date(`${today}T12:00:00Z`); date.setUTCMonth(date.getUTCMonth() - 6); return date.toISOString().slice(0, 10); };

export default async function StoreCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; pagina?: string; filtro?: string; bairro?: string; valor?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const canExport = storeCan(membership, "vender") && storeCan(membership, "financeiro");
  const params = await searchParams;
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  let customerQuery = client.from("customers").select("id, full_name, cpf, phone, neighborhood, city, created_at, birth_date")
    .eq("store_id", storeId).order("full_name", { ascending: true }).limit(1000);
  // Search runs in the database so older customers are found beyond the first 1000.
  const term = searchTerm(rawQuery);
  if (term) customerQuery = customerQuery.or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*,phone.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`);
  const { data: customers, error } = await customerQuery;
  // Proposals of the listed customers only, in batches (responses are capped at max_rows).
  const { data: applications } = await selectByIds<{ id: string; customer_id: string; status: string; created_at: string }>(
    client, "applications", "id, customer_id, status, created_at", (customers ?? []).map((customer) => customer.id), "customer_id",
  );
  // Purchases and overdue installments per customer (recurring tag and late warning).
  const { data: sales } = await selectByIds<{ id: string; application_id: string; status: string; sale_amount_cents: number }>(client, "sales", "id, application_id, status, sale_amount_cents", applications.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id");
  const { data: lateInstallments } = await selectByIds<{ sale_id: string; due_on: string; status: string }>(client, "installments", "sale_id, due_on, status", sales.filter((row) => row.status === "active").map((row) => row.id), "sale_id");
  const today = todayInBrazil();
  const customerOfApp = new Map(applications.map((row) => [row.id, row.customer_id]));
  const customerOfSale = new Map(sales.map((row) => [row.id, customerOfApp.get(row.application_id)]));
  const purchases = new Map<string, number>();
  const spent = new Map<string, number>();
  for (const sale of sales) {
    const owner = customerOfApp.get(sale.application_id);
    if (!owner) continue;
    purchases.set(owner, (purchases.get(owner) ?? 0) + 1);
    if (sale.status !== "cancelled") spent.set(owner, (spent.get(owner) ?? 0) + Number(sale.sale_amount_cents));
  }
  // Segments: neighborhood (case-insensitive) and minimum amount bought in the store (R$).
  const neighborhoodKey = (value: string | null) => (value ?? "").trim().toLocaleLowerCase("pt-BR");
  const neighborhoods = [...new Map((customers ?? []).filter((customer) => neighborhoodKey(customer.neighborhood)).map((customer) => [neighborhoodKey(customer.neighborhood), customer.neighborhood!.trim()])).values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const bairro = neighborhoodKey(params.bairro ?? "").slice(0, 100);
  const minSpentCents = /^\d{1,9}([.,]\d{1,2})?$/.test(params.valor ?? "") ? Math.round(Number(params.valor!.replace(",", ".")) * 100) : null;
  const late = new Set(lateInstallments.filter((row) => row.status !== "paid" && row.status !== "cancelled" && row.due_on < today).map((row) => customerOfSale.get(row.sale_id)).filter(Boolean));
  const latest = new Map<string, { status: string; created_at: string; count: number }>();
  for (const application of [...applications].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const current = latest.get(application.customer_id);
    if (current) current.count += 1;
    else latest.set(application.customer_id, { status: application.status, created_at: application.created_at, count: 1 });
  }
  const matched = (customers ?? []).filter((customer) => !q
    || customer.full_name.toLocaleLowerCase("pt-BR").includes(q)
    || (digits.length >= 3 && (customer.cpf.includes(digits) || customer.phone.includes(digits))))
    .filter((customer) => params.filtro === "atraso" ? late.has(customer.id) : params.filtro === "recorrentes" ? (purchases.get(customer.id) ?? 0) >= 2
      : params.filtro === "aniversario" ? customer.birth_date?.slice(5, 7) === today.slice(5, 7)
        : params.filtro === "inativos" ? (latest.get(customer.id)?.created_at ?? customer.created_at) < sixMonthsAgo(today) : true)
    .filter((customer) => (!bairro || neighborhoodKey(customer.neighborhood) === bairro) && (minSpentCents === null || (spent.get(customer.id) ?? 0) >= minSpentCents));
  const PAGE = 50;
  const pages = Math.max(1, Math.ceil(matched.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(params.pagina) || 1));
  const rows = matched.slice((page - 1) * PAGE, page * PAGE);
  const link = (extra: Record<string, string>) => { const search = new URLSearchParams(); if (rawQuery) search.set("q", rawQuery); if (params.filtro) search.set("filtro", params.filtro); if (bairro) search.set("bairro", params.bairro!); if (minSpentCents !== null) search.set("valor", params.valor!); for (const [key, value] of Object.entries(extra)) { if (value) search.set(key, value); else search.delete(key); } const value = search.toString(); return value ? `/loja/clientes?${value}` : "/loja/clientes"; };

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Clientes</h1><p>Clientes cadastrados nesta loja, com o histórico de solicitações e compras.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/clientes/importar">Importar planilha</Link>{canExport && <a className="button-secondary" href={`/loja/clientes/exportar${rawQuery ? `?q=${encodeURIComponent(rawQuery)}` : ""}`}><Download size={14} /> Exportar CSV</a>}</div></div>
    <section className="panel">
      <div className="panel-header"><div><h2>Cadastro de clientes</h2><p>Somente clientes desta loja, em ordem alfabética</p></div><span className="count-pill">{matched.length}</span></div>
      <form method="get" className="search-form" role="search">
        <label className="screen-reader-only" htmlFor="customer-search">Buscar por nome, CPF ou celular</label>
        <input id="customer-search" name="q" type="search" defaultValue={rawQuery} placeholder="Nome, CPF ou celular" />
        {params.filtro && <input type="hidden" name="filtro" value={params.filtro} />}
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
        <details className="w-full" open={Boolean(bairro || minSpentCents !== null)}><summary className="table-link cursor-pointer">Mais filtros</summary><div className="search-form mt-2">
        <label className="screen-reader-only" htmlFor="customer-neighborhood">Bairro</label>
        <select id="customer-neighborhood" name="bairro" defaultValue={neighborhoods.find((name) => neighborhoodKey(name) === bairro) ?? ""}><option value="">Todos os bairros</option>{neighborhoods.map((name) => <option key={name} value={name}>{name}</option>)}</select>
        <label className="screen-reader-only" htmlFor="customer-spent">Comprou a partir de (R$)</label>
        <input id="customer-spent" name="valor" inputMode="decimal" defaultValue={params.valor ?? ""} placeholder="Comprou a partir de R$" className="!max-w-[170px]" />
        <button className="button-secondary" type="submit">Aplicar</button></div></details>
        {(rawQuery || bairro || minSpentCents !== null) && <Link className="button-secondary" href={params.filtro ? `/loja/clientes?filtro=${encodeURIComponent(params.filtro)}` : "/loja/clientes"}>Limpar</Link>}
      </form>
      <nav className="chip-row" aria-label="Filtros"><Link className="filter-chip" href={link({ filtro: "", pagina: "" })} aria-current={!params.filtro ? "true" : undefined}>Todos</Link><Link className="filter-chip" href={link({ filtro: "recorrentes", pagina: "" })} aria-current={params.filtro === "recorrentes" ? "true" : undefined}>Recorrentes</Link><Link className="filter-chip" href={link({ filtro: "atraso", pagina: "" })} aria-current={params.filtro === "atraso" ? "true" : undefined}>Com parcela em atraso <span className="chip-count">{late.size}</span></Link><Link className="filter-chip" href={link({ filtro: "aniversario", pagina: "" })} aria-current={params.filtro === "aniversario" ? "true" : undefined}>Aniversariantes do mês</Link><Link className="filter-chip" href={link({ filtro: "inativos", pagina: "" })} aria-current={params.filtro === "inativos" ? "true" : undefined}>Sem compra há 6 meses</Link></nav>
      {(params.filtro === "aniversario" || params.filtro === "inativos") && <p className="status-explainer px-4">{params.filtro === "aniversario" ? "Mande um parabéns com uma condição especial: o botão WhatsApp abre a mensagem pronta." : "Clientes que não pedem crédito há mais de 6 meses: chame para uma nova compra."}</p>}
      {error && <ErrorNote>Não foi possível carregar os clientes.</ErrorNote>}
      {!error && rows.length === 0 && (q
        ? <div className="empty-state"><p>Nenhum cliente encontrado. Se for a primeira compra, faça uma nova solicitação.</p><Link href="/loja/solicitacoes/nova" className="button-primary mt-4"><FilePlus2 size={14} /> Nova solicitação</Link></div>
        : <p className="empty-state">Nenhum cliente cadastrado ainda. Eles aparecem ao enviar a primeira solicitação.</p>)}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Cliente</th><th>Contato</th><th>Propostas</th><th>Última proposta</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((customer) => {
          const info = latest.get(customer.id);
          return <tr key={customer.id}>
            <td><Link href={`/loja/clientes/${customer.id}`} className="row-title"><UserRound size={12} className="mr-1 inline" />{customer.full_name}</Link><small>CPF {hideCpf(customer.cpf)}{spent.get(customer.id) ? ` · comprou ${formatCents(spent.get(customer.id)!)}` : ""}{(purchases.get(customer.id) ?? 0) >= 2 && <span className="priority-tag !bg-[var(--good-soft)] !text-[var(--good)]">Recorrente · {purchases.get(customer.id)} compras</span>}{late.has(customer.id) && <span className="priority-tag !bg-[var(--bad-soft)] !text-[var(--bad)]">Parcela em atraso</span>}</small><Link href={`/loja/clientes/${customer.id}`} className="button-primary !min-h-8 !px-3 !mt-1.5 md:!hidden">Ver cliente</Link></td>
            <td>{hidePhone(customer.phone)}<small>{[customer.neighborhood, customer.city].filter(Boolean).join(" · ")}{(params.filtro === "aniversario" || params.filtro === "inativos") && customer.phone.replace(/\D/g, "").length >= 10 ? <> · <a className="table-link" target="_blank" rel="noreferrer" href={`https://wa.me/55${customer.phone.replace(/\D/g, "")}?text=${encodeURIComponent(params.filtro === "aniversario" ? `Feliz aniversário, ${customer.full_name.split(" ")[0]}! A ${storeName} preparou uma condição especial para você comprar no crediário este mês. Passe aqui!` : `Olá, ${customer.full_name.split(" ")[0]}! Sentimos sua falta na ${storeName}. Temos novidades e você pode comprar no crediário de novo. Quer ver?`)}`}>WhatsApp</a></> : null}</small></td>
            <td>{info?.count ?? 0}</td>
            <td>{info ? <><ApplicationStatus status={info.status} store /><small>{formatDateTime(info.created_at)}</small></> : <span className="text-muted">—</span>}</td>
            <td className="text-right"><Link href={`/loja/clientes/${customer.id}`} className="table-link">Ver cliente</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={link({ pagina: String(page - 1) })}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={link({ pagina: String(page + 1) })}>Próxima</Link> : <span />}</nav>}
    </section>
  </div>;
}
