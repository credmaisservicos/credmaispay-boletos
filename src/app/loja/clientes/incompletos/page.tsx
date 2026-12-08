import Link from "next/link";
import { ConfirmAction } from "@/components/confirm-action";
import { PendingSubmit } from "@/components/pending-submit";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { completeIncompleteCustomer, removeIncompleteCustomer } from "./actions";

const PAGE_SIZE = 50;
const SAVED: Record<string, string> = { cliente: "Cliente cadastrado.", empresa: "Empresa cadastrada em Empresas (PJ).", removido: "Nome removido da lista." };
const ERRORS: Record<string, string> = {
  dados: "Confira o CPF ou CNPJ e o telefone com DDD. Para CPF, o telefone é obrigatório.",
  repetido: "Este CPF ou CNPJ já está cadastrado nesta loja. Se for a mesma pessoa, remova o nome desta lista.",
  contato: "Este CPF já tem telefone e e-mail confirmados. Use Cadastrar cliente com os mesmos contatos e depois remova o nome desta lista.",
};

/** Names brought from the store's old system without CPF or CNPJ. Informing the document turns each one into a real record. */
export default async function IncompleteCustomersPage({ searchParams }: {
  searchParams: Promise<{ q?: string; pagina?: string; salvo?: string; erro?: string }>;
}) {
  const { client, storeId, membership } = await requireStoreCan("clientes_ler");
  const params = await searchParams;
  const canEdit = storeCan(membership, "clientes_editar");
  const query = (params.q ?? "").trim().replace(/[%_\\]/g, "").slice(0, 100);
  const requested = Number(params.pagina);
  const page = Number.isInteger(requested) && requested > 0 ? Math.min(requested, 10_000) : 1;
  const loadPage = (selected: number) => {
    let request = client.from("store_incomplete_customers").select("id, name, phone, email", { count: "exact" }).eq("store_id", storeId);
    if (query) request = request.ilike("name", `%${query}%`);
    return request.order("name").order("id").range((selected - 1) * PAGE_SIZE, selected * PAGE_SIZE - 1);
  };
  let current = page, { data: rows, count, error } = await loadPage(page);
  // Completing the last name of the last page leaves that page empty.
  if (page > 1 && !rows?.length) { current = 1; ({ data: rows, count, error } = await loadPage(1)); }
  const total = count ?? 0, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const href = (next: number) => `/loja/clientes/incompletos?${new URLSearchParams({ ...(query ? { q: query } : {}), pagina: String(next) })}`;

  return <div className="page-content ob-page grid gap-4">
    <header className="ob-hello om-rise">
      <div><p className="ob-eyebrow">Clientes</p><h1>Cadastros a completar</h1>
        <p>Nomes trazidos do sistema antigo sem CPF ou CNPJ. Informe o documento para usar o cadastro.</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/clientes">Ver clientes</Link></div>
    </header>
    {params.salvo && SAVED[params.salvo] && <p className="form-success" role="status">{SAVED[params.salvo]}</p>}
    {params.erro && <p className="form-error" role="alert">{ERRORS[params.erro] ?? "Não foi possível concluir. Atualize a página e tente de novo."}</p>}
    <section className="ob-card" aria-label="Cadastros a completar">
      <form action="/loja/clientes/incompletos" method="get" className="flex flex-wrap items-end gap-3 pb-4" role="search">
        <label className="form-field">Buscar nome<input name="q" type="search" maxLength={100} defaultValue={query} /></label>
        <button className="ob-chip" type="submit">Buscar</button>
        <span className="ob-quiet">{total} {total === 1 ? "nome" : "nomes"}</span>
      </form>
      {error ? <p className="form-error" role="alert">Não foi possível carregar a lista. Atualize a página.</p>
        : !rows?.length ? <p className="ob-quiet">{query ? "Nenhum nome corresponde à busca." : "Nenhum cadastro a completar."}</p>
        : <ul className="action-list">{rows.map((row) => {
          const hidden = { id: row.id, q: query, pagina: String(current) };
          return <li key={row.id} className="action-item flex-wrap">
            <div className="min-w-0"><strong>{row.name}</strong>{row.email && <small>{row.email}</small>}</div>
            {canEdit && <div className="flex flex-wrap items-end gap-2">
              <form action={completeIncompleteCustomer} className="flex flex-wrap items-end gap-2">
                {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
                <label className="form-field">CPF ou CNPJ<input name="document" required maxLength={20} autoComplete="off" aria-label={`CPF ou CNPJ de ${row.name}`} /></label>
                <label className="form-field">Telefone com DDD<input name="phone" type="tel" maxLength={16} autoComplete="off" defaultValue={row.phone ?? ""} aria-label={`Telefone com DDD de ${row.name}`} /></label>
                <PendingSubmit className="button-secondary" pendingLabel="Salvando…">Completar</PendingSubmit>
              </form>
              <ConfirmAction action={removeIncompleteCustomer} hidden={hidden} label="Remover" warning={`${row.name} sai desta lista. Não dá para desfazer.`} confirmLabel="Quero remover este nome" />
            </div>}
          </li>;
        })}</ul>}
      {!error && total > PAGE_SIZE && <nav className="ob-acts pt-4" aria-label="Páginas dos cadastros a completar">
        {current > 1 && <Link className="ob-chip" href={href(current - 1)}>Anterior</Link>}
        <span className="ob-quiet">Página {current} de {pages}</span>
        {current < pages && <Link className="ob-chip" href={href(current + 1)}>Próxima</Link>}
      </nav>}
    </section>
  </div>;
}
