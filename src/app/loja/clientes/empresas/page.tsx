import Link from "next/link";
import { Building2, UserRound } from "lucide-react";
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
  const query = (params.q ?? "").trim().replace(/[%_]/g, "").slice(0, 100);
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

  return <div className="page-content ob-page grid gap-4">
    <header className="ob-hello om-rise">
      <div><p className="ob-eyebrow">Clientes</p><h1>Empresas (PJ)</h1>
        <p>Contatos empresariais separados dos cadastros de pessoas físicas.</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/clientes"><UserRound size={16} aria-hidden /> Ver pessoas físicas</Link></div>
    </header>
    {storeCan(membership, "clientes_importar") && <CompanyContactImport unitId={storeId} />}
    <section className="ob-card" aria-labelledby="companies-list-title">
      <div className="ob-head"><div><h2 id="companies-list-title"><Building2 className="inline size-5" aria-hidden /> Empresas cadastradas</h2>
        <p>{total} empresas nesta unidade</p></div></div>
      <form action="/loja/clientes/empresas" method="get" className="flex flex-wrap items-end gap-3 pb-4" role="search">
        <label className="form-field">Buscar empresa
          <input name="q" type="search" maxLength={100} defaultValue={query} placeholder="Nome da empresa" />
        </label>
        <button className="ob-chip" type="submit">Buscar</button>
      </form>
      {error ? <p className="form-error" role="alert">Não foi possível carregar as empresas. Atualize a página.</p>
        : contacts?.length ? <div className="overflow-x-auto">
          <table className="data-table store-cards"><thead><tr><th>Empresa</th><th>CNPJ</th><th>Telefone</th><th>E-mail</th></tr></thead><tbody>
            {contacts.map(contact => <tr key={contact.id}>
              <td data-label="Empresa">{contact.name}</td><td data-label="CNPJ">{formatCnpj(contact.cnpj)}</td>
              <td data-label="Telefone">{contact.phone ? maskPhone(contact.phone) : "—"}</td><td data-label="E-mail">{contact.email ?? "—"}</td>
            </tr>)}
          </tbody></table>
        </div> : <p className="ob-quiet">{query ? "Nenhuma empresa corresponde à busca." : "Ainda não há empresas cadastradas."}</p>}
      {!error && total > PAGE_SIZE && <nav className="ob-acts pt-4" aria-label="Paginação de empresas">
        {currentPage > 1 && <Link className="ob-chip" href={href(currentPage - 1)}>Anterior</Link>}
        <span className="ob-quiet">Página {currentPage} de {pages}</span>
        {currentPage < pages && <Link className="ob-chip" href={href(currentPage + 1)}>Próxima</Link>}
      </nav>}
    </section>
    <p className="form-microcopy">Este cadastro guarda contatos de empresas. Não consulta bureau, abre crédito nem envia mensagens.</p>
  </div>;
}
