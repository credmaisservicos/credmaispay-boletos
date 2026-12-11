import { ModuleExportLink } from "@/components/module-export-link";
import { CopyButton } from "@/components/copy-button";
import { commercialFocusHref, commercialHiddenParams, commercialParams, commercialRange, commercialSearch, commercialUuid, commercialDate, type CommercialPage } from "@/lib/commercial-reporting";
import { CommercialPagination } from "@/components/commercial-reporting-filters";
import { QuotationFilters } from "./quotation-filters";
import { StoreCommercialAlerts } from "@/components/commercial-alerts";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { ActionMenu } from "@/components/action-menu";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { quotationShareable, quotationShareLines } from "@/lib/store/quotation-sharing";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { StoreCrumb } from "@/components/store/store-crumb";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreQuotationForm } from "@/components/store-draft-forms";
import { closeStoreQuotation, convertStoreQuotation, updateStoreInterest } from "@/app/actions/store-modules";
import { INTEREST_STAGES, QUOTATION_STAGES, type StoreInterest, type StoreQuotation } from "@/lib/store-modules";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import "./orcamentos.css";

type Lead = StoreInterest & { contact_name: string; contact_phone: string; contact_shared_at: string };
export default async function StoreQuotationsPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const { client, storeId, storeName, user, membership } = await requireStoreCan("agenda_ler");
  const canRegisterCustomer = storeCan(membership, "clientes_editar");
  const params = commercialParams(await searchParams), customerSearch = (params.cliente_q ?? "").trim().slice(0, 80);
  const quoteRange=commercialRange(params.o_pagina),leadRange=commercialRange(params.i_pagina);
  const [quotesResult, customersResult, interestsResult, limitResult,editingResult,leadResult] = await Promise.all([
    client.rpc("store_quotations_page",{p_page:quoteRange.page,p_query:commercialSearch(params.o_q),p_stage:params.o_filtro??"",p_from:commercialDate(params.o_de),p_until:commercialDate(params.o_ate)}),
    client.from("customers").select("id, full_name").eq("store_id", storeId).is("archived_at", null).ilike("full_name", `%${customerSearch}%`).order("full_name").limit(500),
    client.rpc("store_interests_page",{p_page:leadRange.page,p_query:commercialSearch(params.i_q),p_stage:params.i_filtro??"",p_from:commercialDate(params.i_de),p_until:commercialDate(params.i_ate)}), client.rpc("my_max_installments"),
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
  const unavailableSelection = (params.editar && !editing) || (params.interesse && !lead);
  const canPrepare = !failed && Number.isInteger(maxInstallments) && maxInstallments > 0;
  const listQuery = new URLSearchParams(commercialHiddenParams(params, ["editar", "interesse", "cliente_q"])).toString();
  const listHref = `/loja/orcamentos${listQuery ? `?${listQuery}` : ""}#${params.interesse ? "interesses" : "orcamentos"}`;
  const returnLabel = params.interesse ? "Voltar aos interesses" : editing ? "Voltar à lista filtrada" : "Voltar aos orçamentos";
  const formTitle = editing ? "Editar orçamento" : lead ? "Preparar orçamento para o interesse" : "Novo orçamento";
  const showEditor = Boolean(editing || lead || params.cliente_q || params.novo === "1");
  const newHref = commercialFocusHref("/loja/orcamentos", params, "novo", "1");
  const openQuotes = quotes.filter((quote) => ["open", "sent"].includes(quote.stage));
  const pendingTotal = openQuotes.reduce((sum, quote) => sum + Number(quote.amount_cents), 0);

  return <div className="chronicle-page chronicle-queue store-list-page quotation-module">
    <PageHeader title={showEditor ? formTitle : "Orçamentos"}
      lead={<StoreCrumb parent="Mais ferramentas" href="/loja/modulos#mais-ferramentas">Orçamentos</StoreCrumb>}
      description={showEditor ? "Confira o cadastro e registre as condições combinadas." : "Combine valores com o cliente e marque o próximo contato. A análise de crédito começa na proposta."}
      actions={showEditor ? <Link className="chronicle-button" href={listHref}>{returnLabel}</Link> : <>
        <Link className="chronicle-button" href="/loja/agenda">Abrir agenda</Link>
        {canPrepare && <Link className="chronicle-button" data-primary href={newHref}><Plus size={16} aria-hidden /> Novo orçamento</Link>}
      </>} />
    <StoreToast message={params.salvo ? "Registro salvo." : null} />
    {params.erro && <ErrorNote>{params.erro === "convert" ? "Não foi possível iniciar a proposta. Confira validade, cadastro, interesse do cliente e limite atual de parcelas." : "Não foi possível salvar. Confira os campos e tente novamente."}</ErrorNote>}
    {failed && <ErrorNote retry>Não foi possível carregar os orçamentos, clientes ou condições. Tente novamente.</ErrorNote>}
    {!failed && !canPrepare && <ErrorNote retry>Não foi possível confirmar o limite de parcelas. Atualize antes de preparar um orçamento.</ErrorNote>}
    {unavailableSelection && <ErrorNote>O registro escolhido não está disponível para edição. <Link className="row-subtle-link" href={listHref}>Voltar aos orçamentos</Link></ErrorNote>}
    {showEditor ? canPrepare && !unavailableSelection && <div className="quotation-editor" id="formulario" key={editing?.id ?? lead?.id ?? "new"}>
      <section className="chronicle-widget quotation-search" aria-labelledby="quotation-search-title">
        <div className="chronicle-widget-header"><h2 id="quotation-search-title">Localizar cadastro</h2></div>
        <form method="get" action="/loja/orcamentos">
          {commercialHiddenParams(params, ["cliente_q", "editar", "interesse"]).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
          <input type="hidden" name="editar" value={editing?.id ?? ""} /><input type="hidden" name="interesse" value={lead?.id ?? ""} />
          {!editing && !lead && <input type="hidden" name="novo" value="1" />}
          <label className="form-field">Buscar cliente pelo nome<input name="cliente_q" type="search" maxLength={80} defaultValue={customerSearch} /></label><button className="chronicle-button" type="submit">Buscar cliente</button>
        </form>
        <p className="form-microcopy">A seleção mostra até 500 clientes. Use a busca para localizar outros cadastros.</p>
      </section>
      <section className="chronicle-widget quotation-main" aria-labelledby="quotation-form-title">
        <div className="chronicle-widget-header"><h2 id="quotation-form-title">Cliente e condições</h2></div>
        {!customers.length ? <p>{customerSearch ? "Nenhum cliente corresponde à busca. Tente outro nome." : canRegisterCustomer ? "Cadastre o cliente no módulo Clientes antes de preparar o orçamento." : "Peça a uma pessoa com acesso a Clientes para conferir o cadastro."}</p> : <StoreQuotationForm key={`${storeId}:${user.id}:${editing?.id ?? lead?.id ?? "new"}`} customers={customers} initial={initial} editing={editing} customerId={selectedCustomerId ?? undefined} interestId={editing?.interest_id ?? lead?.id ?? undefined} requestKey={randomUUID()} maxInstallments={maxInstallments} today={today} returnQuery={listQuery} cancelHref={listHref} />}
      </section>
    </div> : <>
    <nav className="quotation-sections" aria-label="Listas de orçamentos"><a className="chronicle-button" href="#orcamentos">Orçamentos salvos</a><a className="chronicle-button" href="#interesses">Clientes interessados</a></nav>
    <StoreCommercialAlerts />
    <section className="chronicle-widget quotation-list scroll-mt-24" id="orcamentos" tabIndex={-1}>
      <div className="chronicle-widget-header"><div><h2>Orçamentos salvos</h2><p>{quotesResult.error ? "Consulta indisponível." : `${quotePage?.total ?? 0} registros no filtro.`}</p></div><ModuleExportLink area="loja" module="orcamentos" params={params} /></div>
      <QuotationFilters params={params} prefix="o_" stages={QUOTATION_STAGES} id="orcamentos" label="Buscar orçamentos" />
      {!quotesResult.error && !quotes.length && <p className="queue-empty">{params.o_q || params.o_filtro || params.o_de || params.o_ate ? "Nenhum orçamento corresponde aos filtros. Ajuste a busca ou o período." : "Os orçamentos salvos aparecem aqui. Use Novo orçamento para preparar o primeiro."}</p>}
      <ul className="quotation-entries">{quotes.map(quote => { const cancelledInterest = quote.cancelled_interest;
        const canShare = !cancelledInterest && quotationShareable(quote, today);
        return <li className="quotation-entry" key={quote.id}>
        <h3>{quote.description}</h3><p>{quote.customer_name ?? customerNames.get(quote.customer_id) ?? "Cliente cadastrado"} · {QUOTATION_STAGES[quote.stage]}{quote.valid_until < today ? " · validade encerrada" : ""}</p>
        <p>{formatCents(Number(quote.amount_cents))} · entrada {formatCents(Number(quote.entry_cents))} · {quote.installment_count} parcelas desejadas</p><p>Validade: {quote.valid_until.split("-").reverse().join("/")}{quote.next_contact_on ? ` · próximo contato: ${quote.next_contact_on.split("-").reverse().join("/")}` : ""}</p>
        {cancelledInterest && <p role="status">O cliente cancelou este interesse. Confirme uma nova intenção antes de criar outro orçamento.</p>}
        {!quote.application_id && !cancelledInterest && quote.stage === "closed" && <p className="ob-quiet">O orçamento foi encerrado. Prepare outro para retomar o atendimento.</p>}
        {!quote.application_id && !cancelledInterest && ["open", "sent"].includes(quote.stage) && quote.valid_until < today && <p className="ob-quiet">Atualize a validade para iniciar a proposta.</p>}
        <div className="quotation-actions">
          {quote.application_id ? <Link className="chronicle-button" href={`/loja/solicitacoes/${quote.application_id}`}>Abrir proposta</Link>
            : <Link className="chronicle-button" href={commercialFocusHref("/loja/orcamentos", params, "editar", quote.id)}>Editar orçamento</Link>}
          {(canShare || (!quote.application_id && ["open", "sent"].includes(quote.stage))) && <ActionMenu label={`Ações de ${quote.description}`} title={quote.description}>
          {canShare && <><CopyButton value={quotationShareLines(storeName, quote).join("\n")} label="Copiar texto para WhatsApp" />
            <a className="button-secondary" href={`/loja/orcamentos/${quote.id}/pdf?unidade=${encodeURIComponent(storeId)}`}>Baixar orçamento em PDF</a></>}
          {!quote.application_id && <>
          {canShare && <form action={convertStoreQuotation}><input type="hidden" name="id" value={quote.id} /><PendingSubmit className="button-secondary">Iniciar proposta</PendingSubmit></form>}
          {["open", "sent"].includes(quote.stage) && <form action={closeStoreQuotation}><input type="hidden" name="id" value={quote.id} /><PendingSubmit className="table-link min-h-11">Encerrar orçamento</PendingSubmit></form>}
          </>}
          </ActionMenu>}
        </div>
      </li>; })}</ul><CommercialPagination path="/loja/orcamentos" params={params} page={quoteRange.page} count={quotePage?.total??0} name="o_pagina"/>
    </section>
    <section className="chronicle-widget quotation-list scroll-mt-24" id="interesses" tabIndex={-1}>
      <div className="chronicle-widget-header"><div><h2>Clientes interessados</h2><p>{interestsResult.error ? "Consulta indisponível." : `${leadPage?.total ?? 0} interesses no filtro. Confira a identidade e o cadastro antes da proposta.`}</p></div><ModuleExportLink area="loja" module="interesses" params={params} /></div>
      <QuotationFilters params={params} prefix="i_" stages={INTEREST_STAGES} id="interesses" label="Buscar interesses" />
      {!interestsResult.error && !leads.length && <p className="queue-empty">{params.i_q || params.i_filtro || params.i_de || params.i_ate ? "Nenhum interesse corresponde aos filtros. Ajuste a busca ou o período." : "Pedidos de clientes pelo app ou pela vitrine aparecem aqui para você preparar o orçamento."}</p>}
      <ul className="quotation-entries">{leads.map(item => <li className="quotation-entry" key={item.id}>
        <h3>{item.contact_name || item.customer_name || "Cliente interessado"}</h3>
        <p>{item.description} · {INTEREST_STAGES[item.stage]} · {formatDateTime(item.created_at)}</p>
        <p>{formatCents(Number(item.amount_cents))} · entrada {formatCents(Number(item.entry_cents))} · {item.installment_count} parcelas desejadas</p>
        {item.contact_phone ? <p>Telefone <a className="row-subtle-link inline-flex min-h-11 items-center" href={`tel:+55${item.contact_phone}`}>{item.contact_phone}</a> · compartilhado em {formatDateTime(item.contact_shared_at)}</p> : <p>Contato removido pelo fluxo de privacidade.</p>}
        {item.customer_name && item.customer_name !== item.contact_name && <p>Cadastro da loja: {item.customer_name}</p>}
        {["saved", "contacted", "quoted"].includes(item.stage) && <div className="quotation-actions">
          {item.customer_id ? <Link className="chronicle-button" href={commercialFocusHref("/loja/orcamentos", params, "interesse", item.id)}>Preparar orçamento</Link> : canRegisterCustomer && <p className="ob-quiet">Cadastre o cliente no módulo Clientes antes de preparar o orçamento.</p>}
          <ActionMenu label={`Ações de ${item.contact_name || item.customer_name || "cliente interessado"}`} title={item.contact_name || item.customer_name || "Cliente interessado"}>
          <form action={updateStoreInterest}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="stage" value="contacted" /><PendingSubmit className="table-link min-h-11">Registrar contato</PendingSubmit></form>
          <form action={updateStoreInterest}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="stage" value="closed" /><PendingSubmit className="table-link min-h-11">Encerrar interesse</PendingSubmit></form>
          </ActionMenu>
        </div>}
      </li>)}</ul><CommercialPagination path="/loja/orcamentos" params={params} page={leadRange.page} count={leadPage?.total??0} name="i_pagina"/>
    </section>
    {!failed && <details className="chronicle-widget quotation-indicators">
      <summary>Indicadores de orçamentos</summary>
      <dl className="queue-summary" aria-label="Resumo dos orçamentos e interesses">
        <div><dt>Em orçamento nesta página</dt><dd>{formatCents(pendingTotal)}</dd></div>
        <div><dt>Vencem em 3 dias</dt><dd>{openQuotes.filter((quote) => quote.valid_until >= today && quote.valid_until <= new Date(Date.parse(`${today}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10)).length}</dd></div>
        <div><dt>Viraram proposta nesta página</dt><dd>{quotes.filter((quote) => quote.application_id).length}</dd></div>
        <div><dt>Interesses no filtro</dt><dd>{leadPage?.total ?? 0}</dd></div>
      </dl>
    </details>}
    </>}
  </div>;
}
