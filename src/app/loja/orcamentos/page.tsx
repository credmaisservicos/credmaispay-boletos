import { ModuleExportLink } from "@/components/module-export-link";
import { commercialFocusHref,commercialParams,commercialRange, commercialSearch, commercialUuid, commercialDate, type CommercialPage } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import { StoreCommercialAlerts } from "@/components/commercial-alerts";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { requireStoreCan } from "@/lib/store/context";
import { ErrorNote } from "@/components/ui";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreModuleTerms } from "@/components/store-modules-forms";
import { closeStoreQuotation, convertStoreQuotation, saveStoreQuotation, updateStoreInterest } from "@/app/actions/store-modules";
import { INTEREST_STAGES, QUOTATION_STAGES, type StoreInterest, type StoreQuotation } from "@/lib/store-modules";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";

type Lead = StoreInterest & { contact_name: string; contact_phone: string; contact_shared_at: string };
export default async function StoreQuotationsPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, storeId } = await requireStoreCan("vender");
  const params = commercialParams(await searchParams), customerSearch = (params.cliente_busca ?? "").trim().slice(0, 80);
  const quoteRange=commercialRange(params.q_pagina),leadRange=commercialRange(params.i_pagina);
  const [quotesResult, customersResult, interestsResult, limitResult,editingResult,leadResult] = await Promise.all([
    client.rpc("store_quotations_page",{p_page:quoteRange.page,p_query:commercialSearch(params.q_busca),p_stage:params.q_estado??"",p_from:commercialDate(params.q_de),p_until:commercialDate(params.q_ate)}),
    client.from("customers").select("id, full_name").eq("store_id", storeId).is("archived_at", null).ilike("full_name", `%${customerSearch}%`).order("full_name").limit(500),
    client.rpc("store_interests_page",{p_page:leadRange.page,p_query:commercialSearch(params.i_busca),p_stage:params.i_estado??"",p_from:commercialDate(params.i_de),p_until:commercialDate(params.i_ate)}), client.rpc("my_max_installments"),
    commercialUuid(params.editar)?client.from("store_quotations").select("*").eq("store_id",storeId).eq("id",params.editar!).neq("stage","converted").maybeSingle():Promise.resolve({data:null,error:null}),
    commercialUuid(params.interesse)?client.rpc("store_interests_page",{p_id:params.interesse}):Promise.resolve({data:null,error:null}),
  ]);
  const quotePage=quotesResult.data as CommercialPage<StoreQuotation&{cancelled_interest:boolean;customer_name:string}>|null,leadPage=interestsResult.data as CommercialPage<Lead>|null;
  const quotes=quotePage?.items??[], customers=customersResult.data??[],leads=leadPage?.items??[];
  const editing=editingResult.data as StoreQuotation|undefined;
  const selectedLead=(leadResult.data as CommercialPage<Lead>|null)?.items[0];
  const lead=selectedLead&&["saved","contacted","quoted"].includes(selectedLead.stage)&&selectedLead.customer_id?selectedLead:undefined;
  const initial = editing ?? (lead ? { description: lead.description, amount_cents: lead.amount_cents, entry_cents: lead.entry_cents, installment_count: lead.installment_count, payment_frequency: lead.payment_frequency } : undefined);
  const selectedCustomerId = editing?.customer_id ?? lead?.customer_id;
  const selectedCustomer = selectedCustomerId && !customers.some(item => item.id === selectedCustomerId)
    ? await client.from("customers").select("id, full_name").eq("store_id", storeId).eq("id", selectedCustomerId).is("archived_at", null).maybeSingle()
    : { data: null, error: null };
  if (selectedCustomer.data) customers.push(selectedCustomer.data);
  const customerNames = new Map(customers.map(item => [item.id, item.full_name]));
  const failed = editingResult.error || leadResult.error || quotesResult.error || customersResult.error || selectedCustomer.error || interestsResult.error || limitResult.error;
  const maxInstallments = Number(limitResult.data), today = todayInBrazil();
  return <div className="page-content store-list-page">
    <div className="page-heading"><div><p className="eyebrow">Vendas</p><h1>Orçamentos e oportunidades</h1><p>Prepare a próxima compra. O orçamento não aprova crédito nem gera cobrança.</p></div><Link className="button-secondary" href="/loja/solicitacoes">Solicitações</Link></div>
    <StoreCommercialAlerts />
    {params.salvo && <p className="info-banner" role="status">Registro salvo.</p>}
    {params.erro && <ErrorNote>{params.erro === "convert" ? "Não foi possível iniciar a proposta. Confira validade, cadastro, interesse do cliente e limite atual de parcelas." : "Não foi possível salvar. Confira os campos e tente novamente."}</ErrorNote>}
    {failed && <ErrorNote retry>Não foi possível carregar os orçamentos, clientes ou condições. Tente novamente.</ErrorNote>}
    {(params.editar && !editing || params.interesse && !lead) && <ErrorNote>O registro escolhido não está disponível para edição. Volte à lista e confira sua situação.</ErrorNote>}
    {!failed && Number.isInteger(maxInstallments) && maxInstallments > 0 && !(params.editar && !editing) && !(params.interesse && !lead) && <section className="panel mb-4" id="formulario"><div className="panel-header"><h2>{editing ? "Editar orçamento" : lead ? "Orçamento para o interesse" : "Novo orçamento"}</h2></div><div className="p-4 pt-0">
      <form method="get" className="form-grid items-end"><input type="hidden" name="editar" value={editing?.id ?? ""} /><input type="hidden" name="interesse" value={lead?.id ?? ""} /><label className="form-field">Buscar cliente pelo nome<input name="cliente_busca" type="search" maxLength={80} defaultValue={customerSearch} /></label><button className="button-secondary mb-3" type="submit">Buscar cliente</button></form><p className="form-microcopy mb-4">Até 500 clientes na seleção. Use a busca para localizar outros cadastros.</p>
      {!customers.length ? <p>Cadastre o cliente antes de preparar um orçamento. <Link href="/loja/clientes/novo">Cadastrar cliente</Link></p> : <form action={saveStoreQuotation} className="form-grid">
        <input type="hidden" name="id" value={editing?.id ?? ""} /><input type="hidden" name="request_key" value={randomUUID()} /><input type="hidden" name="interest_id" value={editing?.interest_id ?? lead?.id ?? ""} />
        <label className="form-field form-field-wide">Cliente desta loja<select name="customer_id" required defaultValue={editing?.customer_id ?? lead?.customer_id ?? ""}><option value="">Selecione o cliente</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.full_name}</option>)}</select></label>
        <StoreModuleTerms variant="store" value={initial} maxInstallments={maxInstallments} />
        <label className="form-field">Válido até<input name="valid_until" type="date" min={today} required defaultValue={editing?.valid_until ?? today} /></label>
        <label className="form-field">Próximo contato (opcional)<input name="next_contact_on" type="date" min={today} defaultValue={editing?.next_contact_on ?? ""} /></label>
        <label className="form-field">Etapa<select name="stage" defaultValue={editing?.stage ?? "open"}><option value="open">Em conversa</option><option value="sent">Orçamento enviado</option><option value="closed">Encerrado</option></select></label>
        <p className="form-microcopy form-field-wide mb-3">Condições desejadas. Antes de enviar a proposta, confira identidade, cadastro e taxas atuais no formulário de solicitação.</p>
        <div className="inline-actions form-field-wide"><PendingSubmit className="button-primary">Salvar orçamento</PendingSubmit>{editing && <Link className="button-secondary" href="/loja/orcamentos">Cancelar edição</Link>}</div>
      </form>}
    </div></section>}
    <section className="panel mb-4"><div className="panel-header"><div><h2>Orçamentos salvos</h2><ModuleExportLink area="loja" module="orcamentos" params={params} /><p>{quotePage?.total??0} registros no filtro.</p></div></div>{!failed && !quotes.length && <p className="p-4 pt-0">Nenhum orçamento salvo. Comece pelo cliente e produto acima.</p>}
      <CommercialFilters params={params} prefix="q_" stages={QUOTATION_STAGES}/><div className="complete-card-list p-4 pt-0">{quotes.map(quote => { const cancelledInterest = quote.cancelled_interest; return <article className="detail-card" key={quote.id}>
        <h3>{quote.description}</h3><p>{quote.customer_name ?? customerNames.get(quote.customer_id) ?? "Cliente cadastrado"} · {QUOTATION_STAGES[quote.stage]}{quote.valid_until < today ? " · validade encerrada" : ""}</p>
        <p>{formatCents(Number(quote.amount_cents))} · entrada {formatCents(Number(quote.entry_cents))} · {quote.installment_count} parcelas desejadas</p><p>Validade: {quote.valid_until.split("-").reverse().join("/")}{quote.next_contact_on ? ` · próximo contato: ${quote.next_contact_on.split("-").reverse().join("/")}` : ""}</p>
        {cancelledInterest && <p role="status">O cliente cancelou este interesse. Preserve o histórico e confirme uma nova intenção antes de criar outro orçamento.</p>}
        <div className="inline-actions">{quote.application_id ? <Link className="button-primary" href={`/loja/solicitacoes/${quote.application_id}`}>Abrir proposta</Link> : <><Link className="button-secondary" href={`${commercialFocusHref("/loja/orcamentos",params,"editar",quote.id)}#formulario`}>Editar</Link>{["open", "sent"].includes(quote.stage) && <><form action={closeStoreQuotation}><input type="hidden" name="id" value={quote.id} /><PendingSubmit className="button-secondary">Encerrar orçamento</PendingSubmit></form>{quote.valid_until >= today && !cancelledInterest && <form action={convertStoreQuotation}><input type="hidden" name="id" value={quote.id} /><PendingSubmit className="button-primary">Iniciar proposta</PendingSubmit></form>}</>}</>}</div>
      </article>; })}</div><CommercialPagination path="/loja/orcamentos" params={params} page={quoteRange.page} count={quotePage?.total??0} name="q_pagina"/>
    </section>
    <section className="panel" id="interesses"><div className="panel-header"><div><h2>Clientes interessados</h2><ModuleExportLink area="loja" module="interesses" params={params} /><p>{leadPage?.total??0} interesses no filtro. Confira a identidade e o cadastro antes da proposta.</p></div></div>{!interestsResult.error && !leads.length && <p className="p-4 pt-0">Nenhum interesse recebido ainda.</p>}
      <CommercialFilters params={params} prefix="i_" stages={INTEREST_STAGES}/><div className="complete-card-list p-4 pt-0">{leads.map(item => <article className="detail-card" key={item.id}><h3>{item.description}</h3><p>{item.contact_name} · {INTEREST_STAGES[item.stage]} · {formatDateTime(item.created_at)}</p><p>{formatCents(Number(item.amount_cents))} · entrada {formatCents(Number(item.entry_cents))} · {item.installment_count} parcelas desejadas</p>{item.contact_phone ? <p>Contato informado pelo cliente: <a href={`tel:+55${item.contact_phone}`}>{item.contact_phone}</a>. Compartilhado em {formatDateTime(item.contact_shared_at)}; confirme a identidade.</p> : <p>Contato removido pelo fluxo de privacidade.</p>}<p>{item.customer_name}</p>
        {["saved", "contacted", "quoted"].includes(item.stage) && <div className="inline-actions">{item.customer_id ? <Link className="button-primary" href={`${commercialFocusHref("/loja/orcamentos",params,"interesse",item.id)}#formulario`}>Preparar orçamento</Link> : <Link className="button-secondary" href={`/loja/clientes/novo?nome=${encodeURIComponent(item.contact_name ?? "")}&telefone=${encodeURIComponent(item.contact_phone ?? "")}`}>Conferir e cadastrar cliente</Link>}<form action={updateStoreInterest}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="stage" value="contacted" /><PendingSubmit className="button-secondary">Registrar contato</PendingSubmit></form><form action={updateStoreInterest}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="stage" value="closed" /><PendingSubmit className="button-secondary">Encerrar interesse</PendingSubmit></form></div>}
      </article>)}</div><CommercialPagination path="/loja/orcamentos" params={params} page={leadRange.page} count={leadPage?.total??0} name="i_pagina"/>
    </section>
  </div>;
}
