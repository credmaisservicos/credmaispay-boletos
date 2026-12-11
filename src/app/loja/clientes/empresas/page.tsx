import { PageHeader } from "@/components/chronicle/page-header";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { ListPagination } from "@/components/list-pagination";
import { StoreResultSummary } from "@/components/store/list-controls";
import { StoreCrumb } from "@/components/store/store-crumb";
import { queryText } from "@/lib/ui/search-params.mjs";
import { CompanyContactImport } from "./company-contact-import";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCnpj } from "@/lib/validation/cnpj";
import { maskPhone } from "@/lib/ui/masks";

const PAGE_SIZE = 50;

export default async function CompanyContactsPage({ searchParams }: {
  searchParams: Promise<{ q?: string; pagina?: string }>;
}) {
  const { client, storeId, membership } = await requireStoreCan("clientes_ler");
  const params = await searchParams;
  const query = queryText(params.q, 100).replace(/[%_]/g, "");
  const requested = Number(params.pagina);
  const page = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 10_000) : 1;
  const loadPage = (selectedPage: number) => {
    let request = client.from("store_company_contacts").select("id, name, cnpj, phone, email, created_at", { count: "exact" });
    if (query) request = request.ilike("name", `%${query}%`);
    return request.order("name", { ascending: true }).range((selectedPage - 1) * PAGE_SIZE, selectedPage * PAGE_SIZE - 1);
  };
  let { data: contacts, count, error } = await loadPage(page);
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  if (!error && currentPage !== page) ({ data: contacts, count, error } = await loadPage(currentPage));
  const href = (nextPage: number) => `/loja/clientes/empresas?${new URLSearchParams({ ...(query ? { q: query } : {}), pagina: String(nextPage) })}`;

  const canImport = storeCan(membership, "clientes_importar");
  return <div className="chronicle-page chronicle-queue customers-module store-list-page">
    <PageHeader title="Empresas (PJ)" description="Consulte e organize os contatos empresariais da unidade."
      lead={<StoreCrumb parent="Clientes" href="/loja/clientes">Empresas</StoreCrumb>} />
    <div className={canImport ? "customer-split" : undefined}>
    <section className="queue-workspace" aria-label="Empresas cadastradas">
      <ListToolbar action="/loja/clientes/empresas" label="Buscar empresa"
        search={{ name: "q", value: query, maxLength: 100, placeholder: "Nome da empresa" }} />
      {!error && contacts?.length ? <StoreResultSummary page={currentPage} count={contacts.length} total={total} /> : null}
      {error ? <p className="form-error" role="alert">Não foi possível carregar as empresas. Atualize a página.</p>
        : contacts?.length ? <div className="queue-records overflow-x-auto" role="region" tabIndex={0} aria-label="Tabela de empresas">
          <table className="queue-table data-table store-cards" role="table" aria-label="Contatos empresariais"><thead className="store-card-table-head" role="rowgroup"><tr role="row">
            <th role="columnheader" scope="col">Empresa</th><th role="columnheader" scope="col">CNPJ</th><th role="columnheader" scope="col">Telefone</th><th role="columnheader" scope="col">E-mail</th>
          </tr></thead><tbody role="rowgroup">
            {contacts.map(contact => <tr key={contact.id} role="row">
              <td role="cell" data-label="Empresa">{contact.name}</td><td role="cell" data-label="CNPJ">{formatCnpj(contact.cnpj)}</td>
              <td role="cell" data-label="Telefone">{contact.phone ? maskPhone(contact.phone) : "—"}</td><td role="cell" data-label="E-mail">{contact.email ?? "—"}</td>
            </tr>)}
          </tbody></table>
        </div> : <div className="queue-empty"><p>{query ? "Nenhuma empresa corresponde à busca." : "Ainda não há empresas cadastradas."}</p></div>}
      {!error && <ListPagination page={currentPage} count={total} pageSize={PAGE_SIZE} href={href} label="Páginas de empresas" />}
    </section>
    {canImport && <CompanyContactImport unitId={storeId} />}
    </div>
  </div>;
}
