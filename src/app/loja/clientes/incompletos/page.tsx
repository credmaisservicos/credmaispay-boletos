import { ListToolbar } from "@/components/ui/list-toolbar";
import { PageHeader } from "@/components/chronicle/page-header";
import { StoreCrumb } from "@/components/store/store-crumb";
import { StoreResultSummary } from "@/components/store/list-controls";
import { ModalAction } from "@/components/modal-action";
import { ListPagination } from "@/components/list-pagination";
import { queryText } from "@/lib/ui/search-params.mjs";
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
  const query = queryText(params.q, 100).replace(/[%_\\]/g, "");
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
  const total = count ?? 0;
  const href = (next: number) => `/loja/clientes/incompletos?${new URLSearchParams({ ...(query ? { q: query } : {}), pagina: String(next) })}`;

  return <div className="chronicle-page chronicle-queue customers-module store-list-page">
    <PageHeader title="Cadastros a completar" description="Informe o CPF ou CNPJ dos nomes trazidos do sistema antigo."
      lead={<StoreCrumb parent="Clientes" href="/loja/clientes">A completar</StoreCrumb>} />
    {params.salvo && SAVED[params.salvo] && <p className="form-success" role="status">{SAVED[params.salvo]}</p>}
    {params.erro && <p className="form-error" role="alert">{ERRORS[params.erro] ?? "Não foi possível concluir. Atualize a página e tente de novo."}</p>}
    <section className="queue-workspace" aria-label="Cadastros a completar">
      <ListToolbar action="/loja/clientes/incompletos" label="Buscar cadastro"
        search={{ name: "q", value: query, maxLength: 100, placeholder: "Nome do cadastro" }} />
      {!error && rows?.length ? <StoreResultSummary page={current} count={rows.length} total={total} /> : null}
      {error ? <p className="form-error" role="alert">Não foi possível carregar a lista. Atualize a página.</p>
        : !rows?.length ? <div className="queue-empty"><p>{query ? "Nenhum nome corresponde à busca." : "Nenhum cadastro a completar."}</p></div>
        : <ul className="customer-results">{rows.map((row) => {
          const hidden = { id: row.id, q: query, pagina: String(current) };
          return <li key={row.id} className="customer-result-row chronicle-widget">
            <div className="min-w-0"><strong>{row.name}</strong>{row.email && <small>{row.email}</small>}</div>
            {canEdit && <div className="chronicle-header-actions">
              <ModalAction label="Completar cadastro" title={`Completar cadastro de ${row.name}`} triggerClassName="chronicle-button">
              <form action={completeIncompleteCustomer} className="decision-form">
                {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
                <label className="form-field">CPF ou CNPJ<input name="document" required maxLength={20} autoComplete="off" aria-label={`CPF ou CNPJ de ${row.name}`} /></label>
                <label className="form-field">Telefone com DDD<input name="phone" type="tel" maxLength={16} autoComplete="off" defaultValue={row.phone ?? ""} aria-label={`Telefone com DDD de ${row.name}`} /></label>
                <PendingSubmit className="chronicle-button" data-primary pendingLabel="Salvando…">Completar</PendingSubmit>
              </form>
              </ModalAction>
              <ConfirmAction action={removeIncompleteCustomer} hidden={hidden} label="Remover" warning={`${row.name} sai desta lista. Não dá para desfazer.`} confirmLabel="Quero remover este nome" />
            </div>}
          </li>;
        })}</ul>}
      {!error && <ListPagination page={current} count={total} pageSize={PAGE_SIZE} href={href} label="Páginas dos cadastros a completar" />}
    </section>
  </div>;
}
