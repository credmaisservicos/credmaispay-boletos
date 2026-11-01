import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Search } from "lucide-react";
import { ApplicationStatus } from "@/components/ui";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";

type Customer = { id: string; store_id: string; full_name: string; cpf: string; phone: string };
type Application = { id: string; store_id: string; customer_id: string; protocol: string; status: string; proposed_sale_amount_cents: number; created_at: string };

/** Global search for either panel; RLS limits a store to its own rows. */
export async function SearchResults({ client, area, query }: { client: SupabaseClient; area: "operator" | "store"; query: string }) {
  const q = query.trim().slice(0, 100);
  const digits = q.replace(/\D/g, "");
  const prefix = area === "operator" ? "/operador" : "/loja";
  const term = q.replace(/[%_,()]/g, " ").trim();
  let customers: Customer[] = [], applications: Application[] = [], stores: { id: string; name: string; slug: string }[] = [];
  if (term.length >= 2) {
    const customerFilter = digits.length >= 3 ? `full_name.ilike.%${term}%,cpf.like.%${digits}%,phone.like.%${digits}%` : `full_name.ilike.%${term}%`;
    const [{ data: c }, { data: a }, { data: s }] = await Promise.all([
      client.from("customers").select("id, store_id, full_name, cpf, phone").or(customerFilter).order("full_name").limit(30),
      client.from("applications").select("id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at").ilike("protocol", `%${term}%`).order("created_at", { ascending: false }).limit(20),
      area === "operator" ? client.from("stores").select("id, name, slug").or(`name.ilike.%${term}%,slug.ilike.%${term}%`).order("name").limit(10) : Promise.resolve({ data: [] }),
    ]);
    customers = (c ?? []) as Customer[]; applications = (a ?? []) as Application[]; stores = (s ?? []) as typeof stores;
  }
  const { data: customerApps } = await selectByIds<Application>(client, "applications", "id, store_id, customer_id, protocol, status, proposed_sale_amount_cents, created_at", customers.map((row) => row.id), "customer_id");
  const all = [...applications, ...customerApps.filter((row) => !applications.some((item) => item.id === row.id))];
  const { data: names } = await selectByIds<{ id: string; full_name: string }>(client, "customers", "id, full_name", all.map((row) => row.customer_id));
  const { data: storeRows } = area === "operator" ? await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...all.map((row) => row.store_id), ...customers.map((row) => row.store_id)]) : { data: [] };
  const customerName = new Map(names.map((row) => [row.id, row.full_name]));
  const storeName = new Map(storeRows.map((row) => [row.id, row.name]));
  const total = customers.length + all.length + stores.length;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Busca</p><h1>{q ? `Resultados para “${q}”` : "Buscar"}</h1><p>Cliente (nome, CPF ou telefone), protocolo{area === "operator" ? " ou loja" : ""}. Atalho: tecla /.</p></div></div>
    <form role="search" className="search-form !px-0" action={`${prefix}/busca`}>
      <label className="screen-reader-only" htmlFor="search-page">Buscar</label>
      <input id="search-page" name="q" type="search" defaultValue={q} minLength={2} maxLength={100} autoFocus />
      <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
      {area === "operator" && digits.length === 11 && <Link className="button-secondary" href={`/operador/cpf/${digits}`}>Visão completa do CPF</Link>}
    </form>
    {q.length >= 2 && total === 0 && <p className="empty-state">Nada encontrado. Confira a grafia ou busque por parte do nome, CPF ou protocolo.</p>}
    <div className="detail-main">
      <section className="panel">
        <div className="panel-header"><div><h2>Solicitações</h2><p>Pelo protocolo ou pelo cliente encontrado</p></div><span className="count-pill">{all.length}</span></div>
        {all.length === 0 ? <p className="empty-state">Nenhuma solicitação.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[620px]">
          <thead><tr><th>Cliente / protocolo</th>{area === "operator" && <th>Loja</th>}<th>Valor</th><th>Status</th><th>Criada</th></tr></thead>
          <tbody>{all.slice(0, 50).map((row) => <tr key={row.id}>
            <td><Link className="row-title" href={`${prefix}/solicitacoes/${row.id}`}>{customerName.get(row.customer_id) ?? "Cliente"}</Link><small>{row.protocol}</small></td>
            {area === "operator" && <td>{storeName.get(row.store_id) ?? "—"}</td>}
            <td>{formatCents(Number(row.proposed_sale_amount_cents))}</td>
            <td><ApplicationStatus status={row.status} /></td>
            <td>{formatDateTime(row.created_at)}</td>
          </tr>)}</tbody>
        </table></div>}
      </section>
      <aside className="side-stack">
        <section className="panel">
          <div className="panel-header"><div><h2>Clientes</h2></div><span className="count-pill">{customers.length}</span></div>
          <ul className="action-list">{customers.map((row) => <li key={row.id} className="action-item">
            <div className="min-w-0"><strong>{row.full_name}</strong><small>{formatCpf(row.cpf)} · {row.phone}{area === "operator" ? ` · ${storeName.get(row.store_id) ?? ""}` : ""}</small></div>
            <Link className="button-secondary shrink-0" href={area === "operator" ? `/operador/cpf/${row.cpf}` : `/loja/clientes/${row.id}`}>Abrir</Link>
          </li>)}</ul>
          {customers.length === 0 && <p className="empty-state">Nenhum cliente.</p>}
        </section>
        {area === "operator" && <section className="panel">
          <div className="panel-header"><div><h2>Lojas</h2></div><span className="count-pill">{stores.length}</span></div>
          <ul className="action-list">{stores.map((row) => <li key={row.id} className="action-item"><div className="min-w-0"><strong>{row.name}</strong><small>{row.slug}</small></div><Link className="button-secondary shrink-0" href={`/operador/lojas/${row.id}`}>Abrir</Link></li>)}</ul>
          {stores.length === 0 && <p className="empty-state">Nenhuma loja.</p>}
        </section>}
      </aside>
    </div>
  </div>;
}
