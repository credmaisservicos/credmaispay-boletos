import { Search } from "lucide-react";
import { StoreCrumb } from "@/components/store/store-crumb";
import { PageHeader } from "@/components/chronicle/page-header";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requestCustomerDuplicateReview } from "@/app/actions/customer-duplicate-review";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { DUPLICATE_REVIEW_CAPABILITIES, DUPLICATE_REVIEW_REASONS } from "@/lib/store/customer-duplicate-review";
import { hideCpf } from "@/lib/ui/masks";
import { queryText } from "@/lib/ui/search-params.mjs";

const pageSize = 25;
type Candidate = { id: string; full_name: string; cpf: string; archived_at: string | null };
const errors: Record<string, string> = {
  selecao: "Selecione outro cadastro da unidade e informe o motivo.",
  acesso: "Um dos cadastros deixou de estar disponível nesta unidade. Confira a seleção.",
  limite: "A loja atingiu o limite de chamados abertos. Acompanhe os chamados em Suporte.",
  pedido: "Não foi possível abrir o chamado. Atualize a página e tente de novo.",
};

export default async function DuplicateCustomerPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ q?: string; erro?: string }>;
}) {
  const [{ client, storeId }, { id }, query, preview] = await Promise.all([
    requireStoreCan([...DUPLICATE_REVIEW_CAPABILITIES]), params, searchParams, isPreviewMode(),
  ]);
  if (!z.uuid().safeParse(id).success) notFound();
  const search = queryText(query.q, 80);
  const [{ data: customer, error }, results] = await Promise.all([
    client.from("customers").select("id, full_name, cpf").eq("id", id).eq("store_id", storeId).neq("full_name", "Titular anonimizado").maybeSingle(),
    search.length >= 2 ? client.from("customers").select("id, full_name, cpf, archived_at", { count: "exact" }).eq("store_id", storeId)
      .neq("id", id).neq("full_name", "Titular anonimizado").ilike("full_name", `%${search.replace(/[\\%_]/g, "\\$&")}%`)
      .order("full_name").order("id").limit(pageSize) : null,
  ]);
  if (!customer && !error) notFound();
  const notice = query.erro && Object.hasOwn(errors, query.erro) ? errors[query.erro] : null;
  const candidates = (results?.data ?? []) as Candidate[];
  return <div className="chronicle-page chronicle-queue customers-module">
    <PageHeader title="Pedir revisão para mesclagem" description={customer ? `${customer.full_name} · CPF ${hideCpf(customer.cpf)}` : undefined}
      lead={<StoreCrumb parent="Ficha do cliente" href={`/loja/clientes/${id}`}>Revisão de duplicados</StoreCrumb>} />
    {error && <ErrorNote retry>Não foi possível carregar a ficha.</ErrorNote>}
    {notice && <ErrorNote>{notice}</ErrorNote>}
    {customer && <section className="chronicle-widget customer-review">
      <p>A CredMaisPay confere os cadastros pelo chamado. Os dados e os históricos permanecem disponíveis durante a revisão.</p>
      <form method="get" role="search" aria-label="Buscar outro cadastro" className="lt-form">
        <label className="lt-search"><Search size={16} aria-hidden /><span className="screen-reader-only">Nome no segundo cadastro</span><input name="q" type="search" defaultValue={search} placeholder="Nome no segundo cadastro" minLength={2} maxLength={80} required /></label>
        <button className="lt-submit" type="submit">Buscar na unidade</button>
      </form>
      {results?.error && <ErrorNote retry>Não foi possível consultar os cadastros desta unidade.</ErrorNote>}
      {results?.data?.length === 0 && <p>Nenhum outro cadastro nesta busca.</p>}
      {(results?.count ?? 0) > pageSize && <p>Mostrando os primeiros {pageSize} cadastros. Refine o nome para localizar a ficha.</p>}
      {candidates.length > 0 && <form action={requestCustomerDuplicateReview} className="decision-form customer-review-form">
        <fieldset disabled={preview} className="customer-review-choices"><legend>Selecione o cadastro para revisão</legend>
          <input type="hidden" name="customer" value={customer.id} />
          {candidates.map(row => <label className="customer-review-choice" key={row.id}>
            <input type="radio" name="other" value={row.id} required />
            <span><strong>{row.full_name}</strong><small>CPF {hideCpf(row.cpf)}{row.archived_at ? " · Arquivado" : ""}</small></span>
          </label>)}
          <label className="form-field">Por que os cadastros parecem duplicados?
            <select name="reason" required defaultValue=""><option value="" disabled>Escolha um motivo</option>
              {Object.entries(DUPLICATE_REVIEW_REASONS).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </label>
          {!preview && <div><PendingSubmit className="button-primary" pendingLabel="Abrindo chamado…">Pedir revisão ao operador</PendingSubmit></div>}
        </fieldset>
        {preview && <p>A abertura do chamado está disponível ao entrar no painel da loja.</p>}
      </form>}
    </section>}
  </div>;
}
