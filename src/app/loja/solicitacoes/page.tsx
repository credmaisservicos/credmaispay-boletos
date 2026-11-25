import { searchTerm } from "@/lib/security/document-ref.mjs";
import { ActionMenu } from "@/components/action-menu";
import { SearchForm } from "@/components/search-form";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { StoreCrumb } from "@/components/store/store-crumb";
import { storeSaleStep } from "@/lib/workflow/store-sale";
import { storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import { ApplicationManagementMenu } from "@/components/application-management-menu";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { Calculator, Download, Eye, FilePlus2 } from "lucide-react";
import { PreviewDrawer, PreviewRows } from "@/components/store/preview-drawer";
import { selectByIds } from "@/lib/queries/batch";
import { ErrorNote } from "@/components/ui";
import { applicationTone, StoreApplicationStatus } from "@/components/store/store-status";
import { applicationListQuery, applicationReturnParam } from "@/lib/store/application-list-return";
import { CopyProtocol } from "@/components/store/copy-protocol";
import { ListPagination } from "@/components/list-pagination";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { APPLICATION_STATUS_LABELS, formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { addDays } from "@/lib/ui/dates";
import { WaitTimer } from "@/components/wait-timer";
import { StoreSavedFilters } from "@/components/store/saved-filters";
import { StoreToast } from "@/components/store/store-toast";
import { BulkActions, BulkCheck, BulkSelectAll } from "@/components/store/bulk-actions";

const GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "documentos", label: "Aguardando documentos", statuses: ["needs_information"] },
  { key: "aprovadas", label: "Aprovadas para venda", statuses: ["approved"] },
  { key: "acao", label: "Precisa de ação", statuses: ["needs_information", "approved"] },
  { key: "andamento", label: "Em análise", statuses: ["submitted", "in_review"] },
  { key: "vendidas", label: "Vendidas", statuses: ["sale_completed"] },
  { key: "contrato", label: "Aguardando aceite do contrato", statuses: ["sale_completed"] },
  { key: "expiradas", label: "Aprovação expirada", statuses: ["expired"] },
  { key: "recusadas", label: "Recusadas", statuses: ["rejected"] },
  { key: "canceladas", label: "Canceladas", statuses: ["cancelled"] },
  { key: "rascunhos", label: "Rascunhos", statuses: ["draft"] },
  { key: "arquivadas", label: "Arquivadas", statuses: null },
  { key: "descartados", label: "Rascunhos descartados", statuses: ["draft"] },
];
/** "12 min", "3 h", "2 dia(s)" since an instant (preview of an open request). */
function waitedFor(iso: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  return minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} dia(s)`;
}
/** Familiar status counts for the options that describe the loaded list. */
const COUNTED_GROUPS = ["todas", "acao", "documentos", "aprovadas", "andamento", "rascunhos", "vendidas"];

export default async function StoreApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; de?: string; ate?: string; min?: string; max?: string; pagina?: string; quem?: string; ordem?: string; loja?: string; ver?: string; visao?: string; lote?: string; ref?: string }> }) {
  const { client, storeId, user, membership } = await requireStore();
  const params = await searchParams;
  const canSell = storeCan(membership, "vender");
  const canComplete = canSell && storeCan(membership, "vendas_sensiveis");
  const { term: rawQuery, ref } = searchTerm(params);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  const group = GROUPS.find((item) => item.key === params.filtro)
    ?? (typeof params.filtro === "string" && Object.hasOwn(APPLICATION_STATUS_LABELS, params.filtro) ? { key: params.filtro, label: APPLICATION_STATUS_LABELS[params.filtro], statuses: [params.filtro] } : GROUPS[0]);

  const resultPromise = loadApplicationRows(client, { storeId, limit: 5000, managementState: group.key === "arquivadas" ? "archived" : group.key === "descartados" ? "discarded" : "active", ascending: false, search: digits.length >= 8 ? "" : rawQuery });
  const [result, { data: phoneMatches }, { data: members }, validUntil, { data: savedViews, error: savedViewsError }] = await Promise.all([
    resultPromise,
    // Phone search (8+ digits): customers whose phone contains the digits typed.
    digits.length >= 8 ? client.from("customers").select("id").like("phone", `%${digits.slice(-8)}%`).limit(200) : { data: [] as { id: string }[] },
    membership.role === "store_admin" ? client.rpc("store_member_emails", { p_store_id: storeId }) : { data: [] },
    resultPromise.then((result) => loadApprovalValidity(client, result.rows.filter((row) => row.status === "approved").map((row) => row.id))),
    client.from("store_saved_filters").select("id, name, query").eq("user_id", user.id).eq("store_id", storeId).eq("scope", "solicitacoes").order("created_at", { ascending: false }).limit(12),
  ]);
  const phoneIds = new Set((phoneMatches ?? []).map((row) => row.id));
  const memberList = (members ?? []) as { user_id: string; email: string }[];
  const who = params.quem === "eu" ? user.id : memberList.some((member) => member.user_id === params.quem) ? params.quem! : "";
  const order = ["valor", "antigas", "cliente"].includes(params.ordem ?? "") ? params.ordem! : "recentes";
  // Approvals past their validity are not actionable: they get their own filter and a new-request action.
  const today = todayInBrazil();
  const expired = new Set([...validUntil].filter(([, until]) => until < today).map(([id]) => id));
  const statusOf = (row: { id: string; status: string }) => row.status === "approved" && expired.has(row.id) ? "expired" : row.status;
  const matchesQuery = result.rows.filter((row) => group.key === "arquivadas" ? Boolean(row.archived_at) : group.key === "descartados" ? Boolean(row.discarded_at) : !row.archived_at && !row.discarded_at).filter((row) => !q
    || result.customers.get(row.customer_id)?.toLocaleLowerCase("pt-BR").includes(q)
    || row.protocol.toLocaleLowerCase("pt-BR").includes(q)
    || (digits.length >= 3 && result.customerCpfs.get(row.customer_id)?.includes(digits))
    || phoneIds.has(row.customer_id))
    .filter((row) => !who || row.created_by === who);
  // Period and value filters, then a page of 50.
  const day = storeFilterDay;
  const cents = (value?: string) => value && /^\d{1,9}([.,]\d{1,2})?$/.test(value) ? Math.round(Number(value.replace(",", ".")) * 100) : null;
  const from = day(params.de), to = day(params.ate), minCents = cents(params.min), maxCents = cents(params.max);
  const localDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const atStore = params.loja === "1";
  const isWaiting = (row: (typeof matchesQuery)[number]) => row.customer_waiting && ["submitted", "in_review"].includes(row.status);
  const periodFiltered = matchesQuery.filter((row) => (!from || localDay(row.created_at) >= from) && (!to || localDay(row.created_at) <= to)
    && (minCents === null || Number(row.proposed_sale_amount_cents) >= minCents) && (maxCents === null || Number(row.proposed_sale_amount_cents) <= maxCents));
  // "Cliente na loja": customers waiting at the counter for the analysis, served first.
  const waitingCount = periodFiltered.filter(isWaiting).length;
  const filtered = atStore ? periodFiltered.filter(isWaiting) : periodFiltered;
  const loadSaleDetails = async (applications: typeof filtered) => {
    const { data: saleRows } = await selectByIds<{ id: string; application_id: string; status: string; entry_cents: number; entry_status: string; entry_charge_method: string | null }>(client, "sales", "id, application_id, status, entry_cents, entry_status, entry_charge_method", applications.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id");
    const entryByApp = new Map(saleRows.map((row) => [row.application_id, row]));
    const { data: contractRows } = await selectByIds<{ sale_id: string; status: string }>(client, "sale_contracts", "sale_id, status", saleRows.map((row) => row.id), "sale_id");
    const contractBySale = new Map(contractRows.map((row) => [row.sale_id, row.status]));
    const contractOf = (id: string) => { const sale = entryByApp.get(id); return sale ? contractBySale.get(sale.id) : undefined; };
    return { entryByApp, contractOf };
  };
  // Only the contract filter needs sale details before pagination; other groups hydrate the visible page.
  const contractDetails = group.key === "contrato" ? await loadSaleDetails(filtered) : null;
  const inGroup = (item: { key: string; statuses: string[] | null }, row: (typeof filtered)[number]) => item.key === "contrato"
    ? row.status === "sale_completed" && contractDetails?.contractOf(row.id) === "pending"
    : !item.statuses || item.statuses.includes(statusOf(row));
  const grouped = filtered.filter((row) => inGroup(group, row));
  const allRows = [...grouped].sort((a, b) => order === "valor" ? Number(b.proposed_sale_amount_cents) - Number(a.proposed_sale_amount_cents)
    : order === "antigas" ? a.created_at.localeCompare(b.created_at)
      : order === "cliente" ? (result.customers.get(a.customer_id) ?? "").localeCompare(result.customers.get(b.customer_id) ?? "", "pt-BR")
        : b.created_at.localeCompare(a.created_at));
  const PAGE = 50;
  const pages = Math.max(1, Math.ceil(allRows.length / PAGE));
  const page = Math.min(pages, storeListPage(params.pagina));
  const rows = allRows.slice((page - 1) * PAGE, page * PAGE);
  const { entryByApp, contractOf } = contractDetails ?? await loadSaleDetails(rows);
  const daysLeft = (id: string) => { const until = validUntil.get(id); return until ? Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000) : null; };
  // withRef false: saved filters never keep the sealed CPF/CNPJ search (the reference expires).
  const hrefFor = (key: string, withQuery = true, withRef = true) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("filtro", key);
    if (withQuery && ref) { if (withRef) search.set("ref", ref); } else if (rawQuery && withQuery) search.set("q", rawQuery);
    if (withQuery) for (const [key, value] of [["de", from], ["ate", to], ["min", params.min ?? ""], ["max", params.max ?? ""], ["quem", params.quem ?? ""], ["ordem", order === "recentes" ? "" : order], ["loja", atStore ? "1" : ""]] as const) if (value) search.set(key, value);
    const value = search.toString();
    return value ? `/loja/solicitacoes?${value}` : "/loja/solicitacoes";
  };
  /** Current filters with some values replaced (empty removes); always back to page 1. */
  const linkWith = (overrides: Record<string, string>) => {
    const search = new URLSearchParams(hrefFor(group.key).split("?")[1] ?? "");
    for (const [key, value] of Object.entries(overrides)) { if (value) search.set(key, value); else search.delete(key); }
    const value = search.toString();
    return value ? `/loja/solicitacoes?${value}` : "/loja/solicitacoes";
  };
  const periods = [
    { key: "hoje", label: "Hoje", de: today, ate: today },
    { key: "semana", label: "Últimos 7 dias", de: addDays(today, -6), ate: today },
    { key: "mes", label: "Este mês", de: `${today.slice(0, 7)}-01`, ate: today },
  ];

  const activeFilters = [
    ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, href: linkWith({ q: "", ref: "" }) }] : []),
    ...(group.key !== "todas" ? [{ label: `Situação: ${group.label}`, href: linkWith({ filtro: "" }) }] : []),
    ...(from ? [{ label: `Desde ${from}`, href: linkWith({ de: "" }) }] : []),
    ...(to ? [{ label: `Até ${to}`, href: linkWith({ ate: "" }) }] : []),
    ...(minCents !== null ? [{ label: `Mínimo: ${formatCents(minCents)}`, href: linkWith({ min: "" }) }] : []),
    ...(maxCents !== null ? [{ label: `Máximo: ${formatCents(maxCents)}`, href: linkWith({ max: "" }) }] : []),
    ...(who ? [{ label: who === user.id ? "Minhas solicitações" : "Vendedor selecionado", href: linkWith({ quem: "" }) }] : []),
    ...(atStore ? [{ label: "Cliente na loja", href: linkWith({ loja: "" }) }] : []),
    ...(order !== "recentes" ? [{ label: `Ordem: ${{ antigas: "mais antigas", valor: "maior valor", cliente: "cliente A–Z" }[order]}`, href: linkWith({ ordem: "" }) }] : []),
  ];
  const invalidRange = Boolean(from && to && from > to) || (minCents !== null && maxCents !== null && minCents > maxCents);

  const countOf = (key: string) => filtered.filter((row) => inGroup(GROUPS.find((entry) => entry.key === key)!, row)).length;
  const actionCount = result.error ? 0 : countOf("acao");
  const listHref = page > 1 ? `${hrefFor(group.key)}${hrefFor(group.key).includes("?") ? "&" : "?"}pagina=${page}` : hrefFor(group.key);
  const returnParam = applicationReturnParam(applicationListQuery(listHref.split("?")[1]));
  const detailHref = (id: string) => `/loja/solicitacoes/${id}${returnParam ? `?${returnParam}` : ""}`;
  const newForCustomer = `/loja/solicitacoes/nova?cliente=`;
  /** Next step for the store on a row (also the main button of the preview). */
  const actionFor = (row: (typeof allRows)[number]) => {
    const status = statusOf(row);
    const sale = entryByApp.get(row.id);
    const contractStatus = contractOf(row.id);
    if (canSell && sale?.status === "active" && (contractStatus === "pending" || (contractStatus === "accepted" && sale.entry_status === "pending" && sale.entry_cents > 0))) {
      const step = storeSaleStep({
        detailHref: detailHref(row.id),
        saleHref: "/loja/solicitacoes/" + row.id + "/venda" + (returnParam ? "?" + returnParam : ""),
        approved: false, sale, contractStatus, contractUnavailable: false, canSell, canComplete,
        delivery: null, deliveryUnavailable: false,
      });
      if (step?.action) return step.action;
    }
    return !canSell ? { href: detailHref(row.id), label: "Ver solicitação" } : status === "expired"
      ? { href: `${newForCustomer}${row.customer_id}${returnParam ? `&${returnParam}` : ""}`, label: "Nova solicitação" }
      : row.status === "rejected" || row.status === "cancelled"
      ? { href: `${newForCustomer}${row.customer_id}&valor=${(Number(row.proposed_sale_amount_cents) / 100).toFixed(2)}&parcelas=${row.proposed_installment_count}&frequencia=${row.proposed_payment_frequency}${returnParam ? `&${returnParam}` : ""}`, label: "Refazer com ajustes" }
      : row.status === "needs_information"
      ? { href: `${detailHref(row.id)}#pendencia`, label: "Ver pendência" }
      : row.status === "draft"
        ? { href: `/loja/solicitacoes/nova?retomar=${row.id}${returnParam ? `&${returnParam}` : ""}`, label: "Continuar" }
        : row.status === "approved" && canComplete
          ? { href: `/loja/solicitacoes/${row.id}/venda${returnParam ? `?${returnParam}` : ""}#confirmar-venda`, label: "Concluir venda" }
          : { href: detailHref(row.id), label: "Abrir" };
  };
  const statusBadge = (row: (typeof allRows)[number]) => <StoreApplicationStatus status={statusOf(row)} />;
  // Preview drawer (?ver=<id>): only a row of the current filtered list, so the URL never reaches another store's data.
  const previewHref = (id: string) => `${listHref}${listHref.includes("?") ? "&" : "?"}ver=${id}`;
  const preview = typeof params.ver === "string" ? allRows.find((row) => row.id === params.ver) ?? null : null;
  const previewAction = preview ? actionFor(preview) : null;
  const previewNext = preview && previewAction && !preview.discarded_at && !["Abrir", "Ver solicitação"].includes(previewAction.label) ? previewAction : null;
  // Result of the bulk discard: "<discarded>-<kept>".
  const [bulkDone, bulkKept] = /^\d{1,2}-\d{1,2}$/.test(params.lote ?? "") ? params.lote!.split("-").map(Number) : [0, 0];
  return <div className="page-content store-list-page is-list-first ob-page lv-page">
    <StoreToast message={params.visao === "salva" ? "Filtro salvo." : params.visao === "removida" ? "Filtro removido." : bulkDone ? `${bulkDone} rascunho(s) descartado(s).` : null} />
    {bulkKept > 0 && <ErrorNote>{bulkKept} rascunho(s) não puderam ser descartados: já foram enviados ou têm documentos. Eles continuam em Rascunhos.</ErrorNote>}
    {params.lote === "vazio" && <ErrorNote>Selecione pelo menos um rascunho para descartar.</ErrorNote>}
    <header className="ob-hello">
      <div><StoreCrumb parent="Loja" href="/loja">Solicitações</StoreCrumb><h1>Solicitações</h1></div>
      {canSell && <div className="ob-acts"><Link href={returnParam ? `/loja/solicitacoes/nova?${returnParam}` : "/loja/solicitacoes/nova"} className="ob-btn is-dark"><span className="ob-btn-icon"><FilePlus2 size={16} aria-hidden /></span> Nova solicitação</Link><ActionMenu label="Mais opções" title="Solicitações"><Link className="button-secondary" href="/loja/simulador"><Calculator size={16} aria-hidden /> Simular parcelas</Link></ActionMenu></div>}
    </header>
    <section className="panel">
      <SearchForm key={hrefFor(group.key)} to="/loja/solicitacoes" className="ob-work-filters" role="search">
        {atStore && <input type="hidden" name="loja" value="1" />}
        <div className="ob-list-tools">
          <label className="ob-list-field ob-list-search" htmlFor="application-search">Buscar solicitação
            <input id="application-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF, telefone ou protocolo" />
          </label>
          <label className="ob-list-field" htmlFor="store-status">Situação
            <select id="store-status" name="filtro" defaultValue={group.key}>
              {[...GROUPS, ...(GROUPS.includes(group) ? [] : [group])].map((item) => <option key={item.key} value={item.key}>{item.label}{!result.error && COUNTED_GROUPS.includes(item.key) && " (" + countOf(item.key) + ")"}</option>)}
            </select>
          </label>
          <button className="ob-btn is-dark" type="submit">Aplicar</button>
        </div>
        <details open={Boolean(from || to || params.min || params.max || who || order !== "recentes")}>
          <summary className="disclosure-button">Mais filtros</summary>
          <div className="store-filter-grid">
            <label className="store-filter-field" htmlFor="store-from">Criada a partir de<input id="store-from" name="de" type="date" defaultValue={from} max={to || undefined} /></label>
            <label className="store-filter-field" htmlFor="store-to">Criada até<input id="store-to" name="ate" type="date" defaultValue={to} min={from || undefined} /></label>
            <label className="store-filter-field" htmlFor="store-min">Valor mínimo (R$)<input id="store-min" name="min" inputMode="decimal" autoComplete="off" defaultValue={params.min ?? ""} placeholder="Ex.: 100,00" /></label>
            <label className="store-filter-field" htmlFor="store-max">Valor máximo (R$)<input id="store-max" name="max" inputMode="decimal" autoComplete="off" defaultValue={params.max ?? ""} placeholder="Ex.: 2000,00" /></label>
            {memberList.length > 1 && <label className="store-filter-field" htmlFor="store-who">Quem cadastrou<select id="store-who" name="quem" defaultValue={params.quem ?? ""}><option value="">Toda a equipe</option><option value="eu">Só as minhas</option>{memberList.filter((member) => member.user_id !== user.id).map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)}</select></label>}
            <label className="store-filter-field" htmlFor="store-order">Ordenação<select id="store-order" name="ordem" defaultValue={order}><option value="recentes">Mais recentes</option><option value="antigas">Mais antigas</option><option value="valor">Maior valor</option><option value="cliente">Cliente (A–Z)</option></select></label>
          </div>
          <nav className="chip-row !flex-wrap !overflow-visible" aria-label="Atalhos de período">
            {periods.map((period) => { const active = from === period.de && to === period.ate; return <IntentLink key={period.key} className="filter-chip" href={linkWith(active ? { de: "", ate: "" } : { de: period.de, ate: period.ate })} aria-current={active ? "true" : undefined}>{period.label}</IntentLink>; })}
          </nav>
        </details>
      </SearchForm>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/solicitacoes" />
      {params.visao === "erro" && <p className="form-error" role="alert">Não foi possível salvar ou remover o filtro. Use um nome curto e diferente dos outros (até 12 filtros).</p>}
      <StoreSavedFilters scope="solicitacoes" current={hrefFor(group.key, true, false).split("?")[1] ?? ""} views={savedViews ?? []} failed={Boolean(savedViewsError)} />
      {invalidRange && <ErrorNote>O início do período ou valor mínimo é maior que o final. Ajuste os campos ou limpe os filtros.</ErrorNote>}
      {(waitingCount > 0 || atStore || actionCount > 0) && <nav className="ob-chips" aria-label="Atalhos de trabalho">
        {actionCount > 0 && group.key !== "acao" && <IntentLink className="ob-chip" href={hrefFor("acao")}>Precisa de ação <span className="chip-count">{actionCount}</span></IntentLink>}
        {(waitingCount > 0 || atStore) && <IntentLink className="ob-chip" href={linkWith({ loja: atStore ? "" : "1" })} aria-current={atStore ? "true" : undefined}>Cliente na loja <span className="chip-count">{waitingCount}</span></IntentLink>}
      </nav>}
      {result.error && <ErrorNote retry>Falha ao carregar solicitações. Tente novamente.</ErrorNote>}
      {!result.error && rows.length === 0 && (activeFilters.length === 0 && result.rows.length === 0
        ? <div className="lv-empty-start"><div><h2>Nenhuma solicitação ainda</h2><p className="ob-quiet">As solicitações aparecem aqui com a situação e o próximo passo.{canSell ? " Simule as parcelas ou abra uma solicitação para começar." : ""}</p></div></div>
        : <div className="empty-state"><p>{q ? "Nenhuma solicitação corresponde à busca. Confira o número ou procure pelo nome." : atStore ? "Nenhum cliente esperando na loja agora." : "Nenhuma solicitação neste filtro."} Ajuste ou limpe os filtros acima.</p></div>)}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3">
        {!result.error && rows.length > 0 && <StoreResultSummary page={page} count={rows.length} total={allRows.length} />}
        {canSell && <a className="button-secondary ml-auto" href={`/loja/solicitacoes/exportar?${hrefFor(group.key).split("?")[1] ?? ""}`}><Download size={16} aria-hidden /> Exportar CSV</a>}
      </div>
      {!result.error && result.rows.length >= 5000 && <p className="page-footnote">Mostrando as 5.000 solicitações mais recentes. Use a busca ou o período para encontrar as mais antigas.</p>}
      {rows.length > 0 && canSell && <BulkActions query={hrefFor(group.key).split("?")[1] ?? ""} />}
      {rows.length > 0 && <PreviewRows><div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards lv-preview-table min-w-[760px]">
        <thead><tr>{canSell && <th className="lv-check-cell"><BulkSelectAll /></th>}<th>Cliente / protocolo</th><th>Proposta</th><th>Status</th><th>Criada em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((row) => {
          const cpf = result.customerCpfs.get(row.customer_id);
          const status = statusOf(row);
          const action = actionFor(row);
          return <tr key={row.id} data-preview={previewHref(row.id)} data-tone={applicationTone(status)} className={[preview?.id === row.id ? "is-active" : "", isWaiting(row) ? "is-waiting" : ""].filter(Boolean).join(" ") || undefined}>
            {canSell && <td className="lv-check-cell"><BulkCheck id={row.id} draft={row.status === "draft" && !row.discarded_at} label={`Selecionar ${result.customers.get(row.customer_id) ?? "cliente"}, ${row.protocol}`} /></td>}
            <td>{row.discarded_at ? <strong className="row-title">{result.customers.get(row.customer_id) ?? "Cliente"}</strong> : <IntentLink href={detailHref(row.id)} className="row-title">{result.customers.get(row.customer_id) ?? "Cliente"}</IntentLink>}<small>{row.protocol}{cpf ? ` · CPF ${hideCpf(cpf)}` : ""} · <Link href={`/loja/clientes/${row.customer_id}`} className="row-subtle-link">ver cliente</Link></small>{isWaiting(row) && <span className="lv-waiting"><span className="om-live" aria-hidden="true" /><WaitTimer since={row.submitted_at ?? row.created_at} /></span>}</td>
            <td data-label="Proposta"><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency]}</small></td>
            <td data-label="Situação">{statusBadge(row)}
              {status === "approved" && daysLeft(row.id) !== null && <small className={daysLeft(row.id)! <= 2 ? "!font-bold !text-[var(--bad)]" : ""}>{daysLeft(row.id) === 0 ? "aprovação vence hoje" : `aprovação vence em ${daysLeft(row.id)} dia(s)`}</small>}
              {row.status === "sale_completed" && Number(entryByApp.get(row.id)?.entry_cents ?? 0) > 0 && <small className={entryByApp.get(row.id)?.entry_status === "paid" ? "" : "!font-bold !text-[var(--warn)]"}>{entryByApp.get(row.id)?.entry_charge_method === "store_pix" && entryByApp.get(row.id)?.entry_status !== "paid" ? "Entrada recebida na loja · repasse pendente" : `Entrada ${entryByApp.get(row.id)?.entry_status === "paid" ? "paga" : "pendente"}`}</small>}
              {row.status === "sale_completed" && contractOf(row.id) && contractOf(row.id) !== "cancelled" && <small className={contractOf(row.id) === "accepted" ? "" : "!font-bold !text-[var(--warn)]"}>contrato {contractOf(row.id) === "accepted" ? "aceito" : "aguardando aceite"}</small>}</td>
            <td data-label="Criada em" className="text-muted">{formatDateTime(row.created_at)}</td>
            <td className="text-right"><div className="inline-actions !flex-wrap">{row.discarded_at ? <IntentLink href={detailHref(row.id)} className="button-secondary">Ver rascunho</IntentLink> : !["Abrir", "Ver solicitação"].includes(action.label) && <IntentLink href={action.href} className={action.label === "Concluir venda" ? "button-primary" : "button-secondary"}>{action.label}</IntentLink>}<Link href={previewHref(row.id)} scroll={false} className="button-secondary" data-preview-id={row.id} aria-label={`Prévia de ${result.customers.get(row.customer_id) ?? "cliente"}, ${row.protocol}`}><Eye size={16} aria-hidden /> Prévia</Link>{canSell && <ApplicationManagementMenu id={row.id} status={row.status} archived={Boolean(row.archived_at)} discarded={Boolean(row.discarded_at)}/>}</div></td>
          </tr>;
        })}</tbody>
      </table></div></PreviewRows>}
      <ListPagination page={page} count={allRows.length} pageSize={PAGE} href={(n) => `${hrefFor(group.key)}${hrefFor(group.key).includes("?") ? "&" : "?"}pagina=${n}`} label="Páginas" />
    </section>
    {preview && <PreviewDrawer id={preview.id} title={result.customers.get(preview.customer_id) ?? "Cliente"} closeHref={listHref}>
      <p className="ob-label lv-drawer-protocol">{preview.protocol}{result.customerCpfs.get(preview.customer_id) ? ` · CPF ${hideCpf(result.customerCpfs.get(preview.customer_id)!)}` : ""}<CopyProtocol value={preview.protocol} /></p>
      <div className="lv-drawer-status">{statusBadge(preview)}{isWaiting(preview) && <WaitTimer since={preview.submitted_at ?? preview.created_at} />}</div>
      <strong className="ob-big">{formatCents(preview.proposed_sale_amount_cents)}</strong>
      <p className="ob-quiet">{preview.proposed_installment_count} × {formatCents(preview.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[preview.proposed_payment_frequency]}{preview.sale_description ? ` · ${preview.sale_description}` : ""}</p>
      <ul className="lv-drawer-facts">
        <li>Criada em {formatDateTime(preview.created_at)}</li>
        {preview.submitted_at && <li>Enviada à análise em {formatDateTime(preview.submitted_at)}{["submitted", "in_review"].includes(preview.status) ? ` · esperando ${waitedFor(preview.submitted_at)}` : ""}</li>}
        {statusOf(preview) === "approved" && daysLeft(preview.id) !== null && <li>{daysLeft(preview.id) === 0 ? "Aprovação vence hoje" : `Aprovação vence em ${daysLeft(preview.id)} dia(s)`}</li>}
        {preview.status === "sale_completed" && Number(entryByApp.get(preview.id)?.entry_cents ?? 0) > 0 && <li>{entryByApp.get(preview.id)?.entry_charge_method === "store_pix" && entryByApp.get(preview.id)?.entry_status !== "paid" ? "Entrada recebida na loja · repasse pendente" : `Entrada ${entryByApp.get(preview.id)?.entry_status === "paid" ? "paga" : "pendente"}`}</li>}
        {preview.status === "sale_completed" && contractOf(preview.id) && contractOf(preview.id) !== "cancelled" && <li>Contrato {contractOf(preview.id) === "accepted" ? "aceito" : "aguardando aceite"}</li>}
      </ul>
      <div className="lv-drawer-acts">
        {previewNext && <Link className="ob-btn is-dark" href={previewNext.href}>{previewNext.label}</Link>}
        {previewNext?.label !== "Ver pendência" && <Link className={previewNext ? "ob-btn" : "ob-btn is-dark"} href={detailHref(preview.id)}>{preview.discarded_at ? "Ver rascunho" : "Abrir ficha"}</Link>}
        <Link className="ob-btn" href={`/loja/clientes/${preview.customer_id}`}>Ver cliente</Link>
      </div>
    </PreviewDrawer>}
  </div>;
}
