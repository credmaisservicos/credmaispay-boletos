import Link from "next/link";
import { Search, UserRound } from "lucide-react";
import { ApplicationStatus, ErrorNote } from "@/components/ui";
import { searchTerm } from "@/lib/queries/applications";
import { selectByIds } from "@/lib/queries/batch";
import { requireStore } from "@/lib/store/context";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";

export default async function StoreCustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client, storeId } = await requireStore();
  const params = await searchParams;
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  let customerQuery = client.from("customers").select("id, full_name, cpf, phone, city, created_at")
    .eq("store_id", storeId).order("full_name", { ascending: true }).limit(1000);
  // Search runs in the database so older customers are found beyond the first 1000.
  const term = searchTerm(rawQuery);
  if (term) customerQuery = customerQuery.or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`);
  const { data: customers, error } = await customerQuery;
  // Proposals of the listed customers only, in batches (responses are capped at max_rows).
  const { data: applications } = await selectByIds<{ customer_id: string; status: string; created_at: string }>(
    client, "applications", "customer_id, status, created_at", (customers ?? []).map((customer) => customer.id), "customer_id",
  );
  const latest = new Map<string, { status: string; created_at: string; count: number }>();
  for (const application of [...applications].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const current = latest.get(application.customer_id);
    if (current) current.count += 1;
    else latest.set(application.customer_id, { status: application.status, created_at: application.created_at, count: 1 });
  }
  const rows = (customers ?? []).filter((customer) => !q
    || customer.full_name.toLocaleLowerCase("pt-BR").includes(q)
    || (digits.length >= 3 && customer.cpf.includes(digits)));

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Clientes</h1><p>Clientes cadastrados nesta loja, com o histórico de solicitações e compras.</p></div></div>
    <section className="panel">
      <div className="panel-header"><div><h2>Cadastro de clientes</h2><p>Somente clientes desta loja · até 1000 em ordem alfabética</p></div><span className="count-pill">{rows.length}</span></div>
      <form method="get" className="search-form" role="search">
        <label className="screen-reader-only" htmlFor="customer-search">Buscar por nome ou CPF</label>
        <input id="customer-search" name="q" type="search" defaultValue={rawQuery} placeholder="Nome ou CPF" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
        {rawQuery && <Link className="button-secondary" href="/loja/clientes">Limpar</Link>}
      </form>
      {error && <ErrorNote>Não foi possível carregar os clientes.</ErrorNote>}
      {!error && rows.length === 0 && <p className="empty-state">{q ? "Nenhum cliente corresponde à busca." : "Nenhum cliente cadastrado ainda. Eles aparecem ao enviar a primeira solicitação."}</p>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[720px]">
        <thead><tr><th>Cliente</th><th>Contato</th><th>Propostas</th><th>Última proposta</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((customer) => {
          const info = latest.get(customer.id);
          return <tr key={customer.id}>
            <td><Link href={`/loja/clientes/${customer.id}`} className="row-title"><UserRound size={12} className="mr-1 inline" />{customer.full_name}</Link><small>CPF {formatCpf(customer.cpf)}</small></td>
            <td>{customer.phone}<small>{customer.city ?? ""}</small></td>
            <td>{info?.count ?? 0}</td>
            <td>{info ? <><ApplicationStatus status={info.status} /><small>{formatDateTime(info.created_at)}</small></> : <span className="text-muted">—</span>}</td>
            <td className="text-right"><Link href={`/loja/clientes/${customer.id}`} className="table-link">Abrir ficha</Link></td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
  </div>;
}
