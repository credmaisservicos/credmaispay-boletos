import { ModuleExportLink } from "@/components/module-export-link";
import { CopyButton } from "@/components/copy-button";
import { commercialFocusHref, commercialHiddenParams, commercialParams, commercialRange, commercialSearch, commercialUuid, commercialDate, type CommercialPage } from "@/lib/commercial-reporting";
import { CommercialFilters, CommercialPagination } from "@/components/commercial-reporting-filters";
import { StoreCommercialAlerts } from "@/components/commercial-alerts";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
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
import styles from "./orcamentos.module.css";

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
  return <div className="page-content store-list-page ob-page lv-page">
    <header className="ob-hello"><div><StoreCrumb parent="Mais ferramentas" href="/loja/modulos#mais-ferramentas">Orçamentos</StoreCrumb><h1>Orçamentos</h1><p>Combine valores com o cliente e marque o próximo contato. A análise de crédito começa na proposta.</p></div><div className="ob-acts"><a className="ob-btn" href="#interesses">Ver interesses</a></div></header>
    <StoreToast message={params.salvo ? "Registro salvo." : null} />
    {params.erro && <ErrorNote>{params.erro === "convert" ? "Não foi possível iniciar a proposta. Confira validade, cadastro, interesse do cliente e limite atual de parcelas." : "Não foi possível salvar. Confira os campos e tente novamente."}</ErrorNote>}
    {failed && <ErrorNote retry>Não foi possível carregar os orçamentos, clientes ou condições. Tente novamente.</ErrorNote>}
    {!failed && !canPrepare && <ErrorNote retry>Não foi possível confirmar o limite de parcelas. Atualize antes de preparar um orçamento.</ErrorNote>}
    {unavailableSelection && <ErrorNote>O registro escolhido não está disponível para edição. <Link className="row-subtle-link" href={listHref}>Voltar aos orçamentos</Link></ErrorNote>}
    {canPrepare && !unavailableSelection && <details className={`ob-card scroll-mt-24 ${styles.editor}`} id="formulario" key={editing?.id ?? lead?.id ?? "new"} open={Boolean(editing || lead || params.cliente_q)}>
      <summary className={`ob-btn ${styles.entry}`}>{formTitle}<ChevronDown size={16} aria-hidden /></summary>
      <div className="min-w-0">
        {(editing || lead || params.cliente_q) && <Link className="row-subtle-link inline-flex min-h-11 items-center" href={listHref}>{returnLabel}</Link>}
        <form method="get" action="/loja/orcamentos#formulario" className="form-grid items-end">
          {commercialHiddenParams(params, ["cliente_q", "editar", "interesse"]).map(([key, value]) => <input key={key} type="hidden" name={key} value={value} />)}
          <input type="hidden" name="editar" value={editing?.id ?? ""} /><input type="hidden" name="interesse" value={lead?.id ?? ""} />
          <label className="form-field">Buscar cliente pelo nome<input name="cliente_q" type="search" maxLength={80} defaultValue={customerSearch} /></label><button className="button-secondary" type="submit">Buscar cliente</button>
        </form>
        <p className="form-microcopy my-3">A seleção mostra até 500 clientes. Use a busca para localizar outros cadastros.</p>
        {!customers.length ? <p>{customerSearch ? "Nenhum cliente corresponde à busca. Tente outro nome." : "Cadastre o cliente antes de preparar um orçamento."} {canRegisterCustomer ? <Link className="row-subtle-link inline-flex min-h-11 items-center" href="/loja/clientes/novo">Cadastrar cliente</Link> : "Peça a uma pessoa com acesso a Clientes para conferir o cadastro."}</p> : <StoreQuotationForm key={`${storeId}:${user.id}:${editing?.id ?? lead?.id ?? "new"}`} customers={customers} initial={initial} editing={editing} customerId={selectedCustomerId ?? undefined} interestId={editing?.interest_id ?? lead?.id ?? undefined} requestKey={randomUUID()} maxInstallments={maxInstallments} today={today} returnQuery={new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => typeof entry[1] === "string")).toString()} />}
      </div>
    </details>}
    <StoreCommercialAlerts />
    <section className="panel scroll-mt-24" id="orcamentos" tabIndex={-1}>
      <div className="panel-header"><div><h2>Orçamentos salvos</h2><p>{quotesResult.error ? "Consulta indisponível." : `${quotePage?.total ?? 0} registros no filtro.`}</p></div><ModuleExportLink area="loja" module="orcamentos" params={params} /></div>
      <CommercialFilters params={params} prefix="o_" stages={QUOTATION_STAGES}/>
      {!quotesResult.error && !quotes.length && <p className="ob-ghost mx-4 mb-4">{params.o_q || params.o_filtro || params.o_de || params.o_ate ? "Nenhum orçamento corresponde aos filtros. Ajuste a busca ou o período." : "Os orçamentos salvos aparecem aqui. Use Novo orçamento para preparar o primeiro."}</p>}
      <ul className="grid list-none gap-2 p-4 pt-0">{quotes.map(quote => { const cancelledInterest = quote.cancelled_interest;
        const canShare = !cancelledInterest && quotationShareable(quote, today);
        return <li className="detail-card grid min-w-0 gap-2 p-3 [overflow-wrap:anywhere] sm:p-4" key={quote.id}>
        <h3>{quote.description}</h3><p>{quote.customer_name ?? customerNames.get(quote.customer_id) ?? "Cliente cadastrado"} · {QUOTATION_STAGES[quote.stage]}{quote.valid_until < today ? " · validade encerrada" : ""}</p>
        <p>{formatCents(Number(quote.amount_cents))} · entrada {formatCents(Number(quote.entry_cents))} · {quote.installment_count} parcelas desejadas</p><p>Validade: {quote.valid_until.split("-").reverse().join("/")}{quote.next_contact_on ? ` · próximo contato: ${quote.next_contact_on.split("-").reverse().join("/")}` : ""}</p>
        {cancelledInterest && <p role="status">O cliente cancelou este interesse. Confirme uma nova intenção antes de criar outro orçamento.</p>}
        {!quote.application_id && !cancelledInterest && quote.stage === "closed" && <p className="ob-quiet">O orçamento foi encerrado. Prepare outro para retomar o atendimento.</p>}
        {!quote.application_id && !cancelledInterest && ["open", "sent"].includes(quote.stage) && quote.valid_until < today && <p className="ob-quiet">Atualize a validade para iniciar a proposta.</p>}
        <div className="inline-actions flex-wrap">
          {canShare && <><CopyButton value={quotationShareLines(storeName, quote).join("\n")} label="Copiar texto para WhatsApp" />
            <a className="button-secondary" href={`/loja/orcamentos/${quote.id}/pdf?unidade=${encodeURIComponent(storeId)}`}>Baixar orçamento em PDF</a></>}
          {quote.application_id ? <Link className="button-secondary" href={`/loja/solicitacoes/${quote.application_id}`}>Abrir proposta</Link> : <>
          {canShare && <form action={convertStoreQuotation}><input type="hidden" name="id" value={quote.id} /><PendingSubmit className="button-secondary">Iniciar proposta</PendingSubmit></form>}
          <Link className="row-subtle-link inline-flex min-h-11 items-center" href={`${commercialFocusHref("/loja/orcamentos",params,"editar",quote.id)}#formulario`}>Editar orçamento</Link>
          {["open", "sent"].includes(quote.stage) && <form action={closeStoreQuotation}><input type="hidden" name="id" value={quote.id} /><PendingSubmit className="table-link min-h-11">Encerrar orçamento</PendingSubmit></form>}
        </>}</div>
      </li>; })}</ul><CommercialPagination path="/loja/orcamentos" params={params} page={quoteRange.page} count={quotePage?.total??0} name="o_pagina"/>
    </section>
    <section className="panel scroll-mt-24" id="interesses" tabIndex={-1}>
      <div className="panel-header"><div><h2>Clientes interessados</h2><p>{interestsResult.error ? "Consulta indisponível." : `${leadPage?.total ?? 0} interesses no filtro. Confira a identidade e o cadastro antes da proposta.`}</p></div><ModuleExportLink area="loja" module="interesses" params={params} /></div>
      <CommercialFilters params={params} prefix="i_" stages={INTEREST_STAGES}/>
      {!interestsResult.error && !leads.length && <p className="ob-ghost mx-4 mb-4">{params.i_q || params.i_filtro || params.i_de || params.i_ate ? "Nenhum interesse corresponde aos filtros. Ajuste a busca ou o período." : "Pedidos de clientes pelo app ou pela vitrine aparecem aqui para você preparar o orçamento."}</p>}
      <ul className="grid list-none gap-2 p-4 pt-0">{leads.map(item => <li className="detail-card grid min-w-0 gap-2 p-3 [overflow-wrap:anywhere] sm:p-4" key={item.id}>
        <h3>{item.contact_name || item.customer_name || "Cliente interessado"}</h3>
        <p>{item.description} · {INTEREST_STAGES[item.stage]} · {formatDateTime(item.created_at)}</p>
        <p>{formatCents(Number(item.amount_cents))} · entrada {formatCents(Number(item.entry_cents))} · {item.installment_count} parcelas desejadas</p>
        {item.contact_phone ? <p>Telefone <a className="row-subtle-link inline-flex min-h-11 items-center" href={`tel:+55${item.contact_phone}`}>{item.contact_phone}</a> · compartilhado em {formatDateTime(item.contact_shared_at)}</p> : <p>Contato removido pelo fluxo de privacidade.</p>}
        {item.customer_name && item.customer_name !== item.contact_name && <p>Cadastro da loja: {item.customer_name}</p>}
        {["saved", "contacted", "quoted"].includes(item.stage) && <div className="inline-actions flex-wrap">
          {item.customer_id ? <Link className="button-secondary" href={`${commercialFocusHref("/loja/orcamentos",params,"interesse",item.id)}#formulario`}>Preparar orçamento</Link> : canRegisterCustomer && <Link className="button-secondary" href={`/loja/clientes/novo?nome=${encodeURIComponent(item.contact_name ?? "")}&telefone=${encodeURIComponent(item.contact_phone ?? "")}`}>Conferir e cadastrar cliente</Link>}
          <form action={updateStoreInterest}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="stage" value="contacted" /><PendingSubmit className="table-link min-h-11">Registrar contato</PendingSubmit></form>
          <form action={updateStoreInterest}><input type="hidden" name="id" value={item.id} /><input type="hidden" name="stage" value="closed" /><PendingSubmit className="table-link min-h-11">Encerrar interesse</PendingSubmit></form>
        </div>}
      </li>)}</ul><CommercialPagination path="/loja/orcamentos" params={params} page={leadRange.page} count={leadPage?.total??0} name="i_pagina"/>
    </section>
    {!failed && <details className="ob-card ob-fold">
      <summary>Indicadores de orçamentos</summary>
      {!failed && (() => {
      const open = quotes.filter((quote) => ["open", "sent"].includes(quote.stage));
      const expiring = open.filter((quote) => quote.valid_until >= today && quote.valid_until <= new Date(Date.parse(`${today}T12:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10)).length;
      return <div className="lv-funnel om-stagger">
        <div className="ob-card ob-dark"><div className="ob-head"><h2>Em orçamento</h2></div><strong className="lv-num">{formatCents(open.reduce((sum, quote) => sum + Number(quote.amount_cents), 0))}</strong><p className="ob-quiet">{open.length} aberto(s) nesta página</p></div>
        <div className="ob-card"><div className="ob-head"><h2>Vencem em 3 dias</h2></div><strong className={`lv-num${expiring ? " is-bad" : ""}`}><CountUp value={expiring} /></strong><p className="ob-quiet">Orçamentos nesta página</p></div>
        <div className="ob-card"><div className="ob-head"><h2>Viraram proposta</h2></div><strong className="lv-num"><CountUp value={quotes.filter((quote) => quote.application_id).length} /></strong><span className="lv-meter" aria-hidden="true"><i className="om-grow" style={{ width: `${quotes.length ? Math.round(quotes.filter((quote) => quote.application_id).length / quotes.length * 100) : 0}%` }} /></span><p className="ob-quiet">de {quotes.length} nesta página</p></div>
        <div className="ob-card"><div className="ob-head"><h2>Interesses no filtro</h2></div><strong className="lv-num"><CountUp value={leadPage?.total ?? 0} /></strong></div>
      </div>;
    })()}
    </details>}
  </div>;
}
