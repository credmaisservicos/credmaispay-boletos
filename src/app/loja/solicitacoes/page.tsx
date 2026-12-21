import { searchTerm } from "@/lib/security/document-ref.mjs";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { StoreResultSummary } from "@/components/store/list-controls";
import { PageHeader } from "@/components/chronicle/page-header";
import { storeApplicationStep, storeSaleStep, type StoreSaleStep } from "@/lib/workflow/store-sale";
import { storeListPage } from "@/lib/store/list-filters";
import { STORE_APPLICATION_GROUPS as GROUPS, storeApplicationAuthor, storeApplicationFilters, type StoreApplicationMember } from "@/lib/store/application-list";
import { ApplicationManagementMenu } from "@/components/application-management-menu";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { Download, Eye, FilePlus2 } from "lucide-react";
import { PreviewDrawer, PreviewRows } from "@/components/store/preview-drawer";
import { ErrorNote } from "@/components/ui";
import { applicationTone, StoreApplicationStatus } from "@/components/store/store-status";
import { applicationListQuery, applicationReturnParam } from "@/lib/store/application-list-return";
import { CopyProtocol } from "@/components/store/copy-protocol";
import { ListPagination } from "@/components/list-pagination";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { APPLICATION_PAGE_SIZE, loadApplicationRequestList, requestGroupCount } from "@/lib/queries/applications";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { addDays } from "@/lib/ui/dates";
import { WaitTimer } from "@/components/wait-timer";
import { StoreSavedFilters } from "@/components/store/saved-filters";
import { StoreToast } from "@/components/store/store-toast";
import { BulkActions, BulkCheck, BulkSelectAll } from "@/components/store/bulk-actions";

/** "12 min", "3 h", "2 dia(s)" since an instant (preview of an open request). */
function waitedFor(iso: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60_000));
  return minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} dia(s)`;
}
/** Familiar status counts for the options that describe the loaded list. */
const COUNTED_GROUPS = ["todas", "acao", "documentos", "aprovadas", "andamento", "rascunhos", "vendidas"];
// The daily groups are tabs; the others stay in the Filtros panel.
const TAB_GROUPS = ["todas", "acao", "andamento", "contrato", "rascunhos", "vendidas"];

export default async function StoreApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; de?: string; ate?: string; min?: string; max?: string; pagina?: string; quem?: string; ordem?: string; loja?: string; ver?: string; visao?: string; lote?: string; ref?: string }> }) {
  const { client, storeId, user, membership } = await requireStoreCan("propostas_ler");
  const params = await searchParams;
  const canSell = storeCan(membership, "propostas_criar");
  const canExport = storeCan(membership, "propostas_exportar");
  const canManage = storeCan(membership, "propostas_complementar");
  const canBulk = canSell && canExport && canManage;
  const canComplete = storeCan(membership, "vendas_concluir");
  const canAccept = storeCan(membership, "propostas_aceite") && storeCan(membership, "documentos_ler");
  const { term: rawQuery, ref } = searchTerm(params);
  const { group, args } = storeApplicationFilters(params);
  const { p_min: minCents, p_max: maxCents, p_order: order, p_waiting: atStore } = args;
  const from = args.p_from ?? "", to = args.p_to ?? "";

  const membersPromise = membership.role === "store_admin"
    ? Promise.resolve(client.rpc("store_member_emails", { p_store_id: storeId })).then(({ data, error }) => ({
      members: !error && Array.isArray(data) ? data as StoreApplicationMember[] : [],
      unavailable: Boolean(error || !Array.isArray(data)),
    }))
    : Promise.resolve({ members: [], unavailable: false });
  const load = (author: string | null) => loadApplicationRequestList(client, {
    ...args, p_store_id: storeId, p_query: rawQuery, p_author: author, p_page: storeListPage(params.pagina),
  });
  const resultPromise = params.quem && params.quem !== "eu"
    ? membersPromise.then(({ members }) => {
      const author = storeApplicationAuthor(params.quem, user.id, members);
      return author ? load(author) : null;
    })
    : load(storeApplicationAuthor(params.quem, user.id, []));
  const [result, { members: memberList, unavailable: membersUnavailable }, { data: savedViews, error: savedViewsError }] = await Promise.all([
    resultPromise,
    membersPromise,
    client.from("store_saved_filters").select("id, name, query").eq("user_id", user.id).eq("store_id", storeId).eq("scope", "solicitacoes").order("created_at", { ascending: false }).limit(12),
  ]);

  const who = storeApplicationAuthor(params.quem, user.id, memberList);
  const invalidAuthor = Boolean(params.quem && !who);
  const today = todayInBrazil();
  const { items: rows = [], page = 1, count = 0, waiting_count: waitingCount = 0 } = result ?? {};
  const listAvailable = Boolean(result && !result.error);
  type Row = (typeof rows)[number];
  const isWaiting = (row: Row) => row.customer_waiting && ["submitted", "in_review"].includes(row.status);
  const daysLeft = (row: Row) => row.valid_until
    ? Math.round((Date.parse(`${row.valid_until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
    : null;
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
    ...(params.quem ? [{ label: who === user.id ? "Minhas solicitações" : who ? "Vendedor selecionado" : "Filtro de vendedor indisponível", href: linkWith({ quem: "" }) }] : []),
    ...(atStore ? [{ label: "Cliente na loja", href: linkWith({ loja: "" }) }] : []),
    ...(order !== "recentes" ? [{ label: `Ordem: ${{ antigas: "mais antigas", valor: "maior valor", cliente: "cliente A–Z" }[order]}`, href: linkWith({ ordem: "" }) }] : []),
  ];
  const toolbarFilters = activeFilters.filter((item) => !item.label.startsWith("Ordem:")
    && !(TAB_GROUPS.includes(group.key) && item.label.startsWith("Situação:")));
  const invalidRange = Boolean(from && to && from > to) || (minCents !== null && maxCents !== null && minCents > maxCents);

  const countOf = (key: string) => requestGroupCount(result?.status_counts ?? {}, GROUPS.find(entry => entry.key === key)!.statuses);
  const actionCount = listAvailable ? countOf("acao") : 0;
  const listHref = page > 1 ? `${hrefFor(group.key)}${hrefFor(group.key).includes("?") ? "&" : "?"}pagina=${page}` : hrefFor(group.key);
  const returnParam = applicationReturnParam(applicationListQuery(listHref.split("?")[1]));
  const detailHref = (id: string) => `/loja/solicitacoes/${id}${returnParam ? `?${returnParam}` : ""}`;
  const newForCustomer = `/loja/solicitacoes/nova?cliente=`;
  const saleStepFor = (row: Row) => {
    const saleHref = `/loja/solicitacoes/${row.id}/venda${returnParam ? `?${returnParam}` : ""}`;
    const approved = row.display_status === "approved";
    const sale = !approved && row.sale_status === "active" && (row.contract_status === "pending" || (row.contract_status === "accepted" && row.entry_status === "pending" && Number(row.entry_cents) > 0))
      ? { status: row.sale_status, entry_cents: Number(row.entry_cents), entry_status: row.entry_status ?? "", entry_charge_method: row.entry_charge_method }
      : null;
    if (row.discarded_at || (!approved && !sale)) return null;
    return storeSaleStep({
      detailHref: detailHref(row.id), saleHref, approved, sale, contractStatus: row.contract_status ?? undefined,
      contractUnavailable: false, canAccept, canComplete, canEditDelivery: false, delivery: null, deliveryUnavailable: false,
    });
  };
  const ownerFor = (row: Row, saleStep: StoreSaleStep | null) => {
    if (saleStep) return saleStep.owner;
    // The list has no delivery or advance data to assign an owner after payment.
    if (row.status === "sale_completed" || row.display_status === "expired") return null;
    return storeApplicationStep({ status: row.status, detailHref: detailHref(row.id), discarded: Boolean(row.discarded_at) }).owner;
  };
  /** Next step for the store on a row (also the main button of the preview). */
  const actionFor = (row: Row, saleStep: StoreSaleStep | null) => {
    if (saleStep?.action) return saleStep.action;
    const status = row.display_status;
    // Expired approvals redo with the proposed values, as rejected and cancelled requests do.
    return canSell && (status === "expired" || row.status === "rejected" || row.status === "cancelled")
      ? { href: `${newForCustomer}${row.customer_id}&refazer=${row.id}&parcelas=${row.proposed_installment_count}&frequencia=${row.proposed_payment_frequency}${returnParam ? `&${returnParam}` : ""}`, label: "Refazer com ajustes" }
      : row.status === "needs_information"
      ? { href: `${detailHref(row.id)}#pendencia`, label: "Ver pendência" }
      : row.status === "draft" && canSell
        ? { href: `/loja/solicitacoes/nova?retomar=${row.id}${returnParam ? `&${returnParam}` : ""}`, label: "Continuar" }
        : { href: detailHref(row.id), label: "Abrir" };
  };
  /** Entry line of a completed sale; null without entry. Only a pending entry asks for attention. */
  const entryNote = (row: Row) => {
    if (Number(row.entry_cents ?? 0) <= 0 || row.entry_status === "not_required") return null;
    if (row.entry_status === "paid") return { text: "Entrada paga", pending: false };
    if (row.entry_status === "cancelled") return { text: "Entrada cancelada", pending: false };
    return { text: row.entry_charge_method === "store_pix" ? "Envio da entrada pendente" : "Entrada pendente", pending: true };
  };
  const statusBadge = (row: Row) => <StoreApplicationStatus status={row.display_status} />;
  // Preview drawer (?ver=<id>): only a row of the current filtered list, so the URL never reaches another store's data.
  const previewHref = (id: string) => `${listHref}${listHref.includes("?") ? "&" : "?"}ver=${id}`;
  const preview = typeof params.ver === "string" ? rows.find((row) => row.id === params.ver) ?? null : null;
  const previewSaleStep = preview ? saleStepFor(preview) : null;
  const previewAction = preview ? actionFor(preview, previewSaleStep) : null;
  const previewOwner = preview ? ownerFor(preview, previewSaleStep) : null;
  const previewNext = preview && previewAction && !preview.discarded_at && !["Abrir", "Ver solicitação"].includes(previewAction.label) ? previewAction : null;
  // Result of the bulk discard: "<discarded>-<kept>".
  const [bulkDone, bulkKept] = /^\d{1,2}-\d{1,2}$/.test(params.lote ?? "") ? params.lote!.split("-").map(Number) : [0, 0];
  return <div className="chronicle-page chronicle-queue request-list store-list-page lv-page">
    <StoreToast message={params.visao === "salva" ? "Filtro salvo." : params.visao === "removida" ? "Filtro removido." : bulkDone ? `${bulkDone} rascunho(s) descartado(s).` : null} />
    {bulkKept > 0 && <ErrorNote>{bulkKept} rascunho(s) não puderam ser descartados: já foram enviados ou têm documentos. Eles continuam em Rascunhos.</ErrorNote>}
    {params.lote === "vazio" && <ErrorNote>Selecione pelo menos um rascunho para descartar.</ErrorNote>}
    <PageHeader title={group.key === "vendidas" ? "Minhas vendas no crediário" : "Solicitações"}
      description={group.key === "vendidas" ? "O período filtra a criação das solicitações." : "Acompanhe a análise, as pendências e o próximo passo de cada proposta."}
      actions={<>
        {canExport && listAvailable && <a className="chronicle-button" href={`/loja/solicitacoes/exportar?${hrefFor(group.key).split("?")[1] ?? ""}`}><Download size={16} aria-hidden /> Exportar CSV</a>}
        {canSell && <Link href={returnParam ? `/loja/solicitacoes/nova?${returnParam}` : "/loja/solicitacoes/nova"} className="chronicle-button" data-primary><FilePlus2 size={16} aria-hidden /> Nova solicitação</Link>}
      </>} />
    <section className="queue-workspace" aria-label="Fila de solicitações">
      <ListToolbar key={`filters:${hrefFor(group.key)}`} action="/loja/solicitacoes" label="Filtrar solicitações" sealedSearch
        search={{ name: "q", value: rawQuery, maxLength: 100, placeholder: "Nome, CPF, telefone ou protocolo" }}
        sort={{ name: "ordem", value: order, options: [{ value: "recentes", label: "Mais recentes" }, { value: "antigas", label: "Mais antigas" }, { value: "valor", label: "Maior valor" }, { value: "cliente", label: "Cliente (A–Z)" }] }}
        filterCount={[from, to, minCents !== null, maxCents !== null, params.quem, atStore].filter(Boolean).length}
        filters={<>
          <label htmlFor="store-status">Situação<select id="store-status" name="filtro" defaultValue={group.key}>
            {[...GROUPS, ...(GROUPS.includes(group) ? [] : [group])].map((item) => <option key={item.key} value={item.key}>{item.label}{listAvailable && COUNTED_GROUPS.includes(item.key) && " (" + countOf(item.key) + ")"}</option>)}
          </select></label>
          <label htmlFor="store-from">Criada a partir de<input id="store-from" name="de" type="date" defaultValue={from} max={to || undefined} /></label>
          <label htmlFor="store-to">Criada até<input id="store-to" name="ate" type="date" defaultValue={to} min={from || undefined} /></label>
          <nav className="lt-active" aria-label="Atalhos de período">{periods.map((period) => { const active = from === period.de && to === period.ate; return <IntentLink key={period.key} className="lt-chip" href={linkWith(active ? { de: "", ate: "" } : { de: period.de, ate: period.ate })} aria-current={active ? "true" : undefined}>{period.label}</IntentLink>; })}</nav>
          <label htmlFor="store-min">Valor mínimo (R$)<input id="store-min" name="min" inputMode="decimal" autoComplete="off" defaultValue={params.min ?? ""} placeholder="Ex.: 100,00" /></label>
          <label htmlFor="store-max">Valor máximo (R$)<input id="store-max" name="max" inputMode="decimal" autoComplete="off" defaultValue={params.max ?? ""} placeholder="Ex.: 2000,00" /></label>
          {(memberList.length > 1 || params.quem) && <label htmlFor="store-who">Quem cadastrou<select id="store-who" name="quem" defaultValue={params.quem ?? ""}><option value="">Toda a equipe</option><option value="eu">Só as minhas</option>{invalidAuthor && <option value={params.quem}>Vendedor indisponível</option>}{memberList.filter((member) => member.user_id !== user.id).map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)}</select></label>}
          <label><input type="checkbox" name="loja" value="1" defaultChecked={atStore} /> Só cliente aguardando na loja ({waitingCount})</label>
        </>}
        active={toolbarFilters.map((item) => ({ label: item.label, removeHref: item.href }))}
        clearHref={toolbarFilters.length ? "/loja/solicitacoes" : undefined}
        tabs={TAB_GROUPS.map((key) => ({ label: key === "contrato" ? "Aceite pendente" : GROUPS.find((item) => item.key === key)!.label, href: hrefFor(key), count: !listAvailable ? undefined : key === "acao" ? actionCount : COUNTED_GROUPS.includes(key) ? countOf(key) : undefined, current: group.key === key }))} tabsLabel="Situação" showEmptyTabs />
      {params.visao === "erro" && <p className="form-error" role="alert">Não foi possível salvar ou remover o filtro. Use um nome curto e diferente dos outros (até 12 filtros).</p>}
      <StoreSavedFilters scope="solicitacoes" current={hrefFor(group.key, true, false).split("?")[1] ?? ""} views={savedViews ?? []} failed={Boolean(savedViewsError)} />
      {invalidRange && <ErrorNote>O início do período ou valor mínimo é maior que o final. Ajuste os campos ou limpe os filtros.</ErrorNote>}
      {invalidAuthor && <ErrorNote retry={membersUnavailable}>{membersUnavailable ? "Não foi possível verificar o vendedor. Tente novamente ou remova o filtro." : "Vendedor indisponível nesta unidade. Selecione outro ou remova o filtro."}</ErrorNote>}
      {result?.error && <ErrorNote retry>Falha ao carregar solicitações. Tente novamente.</ErrorNote>}
      {listAvailable && rows.length === 0 && (activeFilters.length === 0 && count === 0
        ? <div className="queue-empty"><h2>Nenhuma solicitação ainda</h2><p>As solicitações iniciadas aparecem aqui com a situação e o próximo passo.</p></div>
        : <div className="queue-empty"><p>{rawQuery ? "Nenhuma solicitação corresponde à busca. Confira o número ou procure pelo nome." : atStore ? "Nenhum cliente esperando na loja agora." : "Nenhuma solicitação neste filtro."} Ajuste ou limpe os filtros acima.</p></div>)}
      {listAvailable && rows.length > 0 && <div className="queue-list-tools" key={`selection:${listHref}`}>
        <div className="request-list-count">
          <StoreResultSummary page={page} count={rows.length} total={count} />
          {canBulk && <BulkSelectAll />}
        </div>
        {canBulk && <BulkActions query={hrefFor(group.key).split("?")[1] ?? ""} />}
      </div>}
      {rows.length > 0 && <PreviewRows key={`results:${listHref}`}><div className="queue-records overflow-x-auto" tabIndex={0} role="region" aria-label="Tabela de solicitações"><table className="queue-table data-table store-cards lv-preview-table" role="table" aria-label="Solicitações da loja">
        <thead role="rowgroup" className="store-card-table-head"><tr role="row">
          {canBulk && <th role="columnheader" scope="col" className="lv-check-cell"><span className="screen-reader-only">Seleção</span></th>}
          <th role="columnheader" scope="col">Cliente / protocolo</th><th role="columnheader" scope="col">Valor e parcelas</th>
          <th role="columnheader" scope="col">Status</th><th role="columnheader" scope="col">Criada em</th><th role="columnheader" scope="col"><span className="screen-reader-only">Ações</span></th>
        </tr></thead>
        <tbody role="rowgroup">{rows.map((row) => {
          const cpf = row.cpf;
          const status = row.display_status;
          const saleStep = saleStepFor(row);
          const action = actionFor(row, saleStep);
          const owner = ownerFor(row, saleStep);
          return <tr role="row" key={row.id} data-preview={previewHref(row.id)} data-tone={applicationTone(status)} className={[preview?.id === row.id ? "is-active" : "", isWaiting(row) ? "is-waiting" : ""].filter(Boolean).join(" ") || undefined}>
            {canBulk && <td role="cell" className="lv-check-cell"><BulkCheck id={row.id} draft={row.status === "draft" && !row.discarded_at} label={`Selecionar ${row.customer_name ?? "cliente"}, ${row.protocol}`} /></td>}
            <td role="cell">{row.discarded_at ? <strong className="row-title">{row.customer_name ?? "Cliente"}</strong> : <IntentLink href={detailHref(row.id)} className="row-title">{row.customer_name ?? "Cliente"}</IntentLink>}<small>{row.protocol}{cpf ? ` · CPF ${hideCpf(cpf)}` : ""} · <Link href={`/loja/clientes/${row.customer_id}`} className="row-subtle-link text-nowrap">ver cliente</Link></small>{isWaiting(row) && <span className="lv-waiting"><span className="om-live" aria-hidden="true" /><WaitTimer since={row.submitted_at ?? row.created_at} /></span>}</td>
            <td role="cell" data-label="Valor e parcelas"><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency]}</small></td>
            <td role="cell" data-label="Situação">{statusBadge(row)}
              {owner && <small>Quem precisa agir: {owner}</small>}
              {status === "approved" && daysLeft(row) !== null && <small className={daysLeft(row)! <= 2 ? "!font-bold !text-[var(--bad)]" : ""}>{daysLeft(row) === 0 ? "aprovação vence hoje" : `aprovação vence em ${daysLeft(row)} dia(s)`}</small>}
              {row.status === "sale_completed" && entryNote(row) && <small className={entryNote(row)!.pending ? "!font-bold !text-[var(--warn)]" : ""}>{entryNote(row)!.text}</small>}
              {row.status === "sale_completed" && row.contract_status && row.contract_status !== "cancelled" && <small className={row.contract_status === "accepted" ? "" : "!font-bold !text-[var(--warn)]"}>contrato {row.contract_status === "accepted" ? "aceito" : "aguardando aceite"}</small>}</td>
            <td role="cell" data-label="Criada em" className="text-muted text-nowrap">{formatDateTime(row.created_at)}</td>
            <td role="cell" className="text-right"><div className="inline-actions !flex-wrap">{row.discarded_at ? <IntentLink href={detailHref(row.id)} className="button-secondary">Ver rascunho</IntentLink> : !["Abrir", "Ver solicitação"].includes(action.label) && <IntentLink href={action.href} className={action.label === "Concluir venda" ? "button-primary" : "button-secondary"}>{action.label}</IntentLink>}<Link href={previewHref(row.id)} scroll={false} className="button-secondary" data-preview-id={row.id} aria-label={`Prévia de ${row.customer_name ?? "cliente"}, ${row.protocol}`}><Eye size={16} aria-hidden /> Prévia</Link>{canManage && <ApplicationManagementMenu id={row.id} status={row.status} archived={Boolean(row.archived_at)} discarded={Boolean(row.discarded_at)}/>}</div></td>
          </tr>;
        })}</tbody>
      </table></div></PreviewRows>}
      <ListPagination page={page} count={count} pageSize={APPLICATION_PAGE_SIZE} href={(n) => `${hrefFor(group.key)}${hrefFor(group.key).includes("?") ? "&" : "?"}pagina=${n}`} label="Páginas" />
    </section>
    {preview && <PreviewDrawer id={preview.id} title={preview.customer_name ?? "Cliente"} closeHref={listHref}>
      <p className="ob-label lv-drawer-protocol">{preview.protocol}{preview.cpf ? ` · CPF ${hideCpf(preview.cpf)}` : ""}<CopyProtocol value={preview.protocol} /></p>
      <div className="lv-drawer-status">{statusBadge(preview)}{isWaiting(preview) && <WaitTimer since={preview.submitted_at ?? preview.created_at} />}</div>
      <strong className="ob-big">{formatCents(preview.proposed_sale_amount_cents)}</strong>
      <p className="ob-quiet">{preview.proposed_installment_count} × {formatCents(preview.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[preview.proposed_payment_frequency]}{preview.sale_description ? ` · ${preview.sale_description}` : ""}</p>
      <ul className="lv-drawer-facts">
        {previewOwner && <li>Quem precisa agir: {previewOwner}</li>}
        <li>Criada em {formatDateTime(preview.created_at)}</li>
        {preview.submitted_at && <li>Enviada à análise em {formatDateTime(preview.submitted_at)}{["submitted", "in_review"].includes(preview.status) ? ` · esperando ${waitedFor(preview.submitted_at)}` : ""}</li>}
        {preview.display_status === "approved" && daysLeft(preview) !== null && <li>{daysLeft(preview) === 0 ? "Aprovação vence hoje" : `Aprovação vence em ${daysLeft(preview)} dia(s)`}</li>}
        {preview.status === "sale_completed" && entryNote(preview) && <li>{entryNote(preview)!.text}</li>}
        {preview.status === "sale_completed" && preview.contract_status && preview.contract_status !== "cancelled" && <li>Contrato {preview.contract_status === "accepted" ? "aceito" : "aguardando aceite"}</li>}
      </ul>
      <div className="lv-drawer-acts">
        {previewNext && <Link className="chronicle-button" data-primary href={previewNext.href}>{previewNext.label}</Link>}
        {previewNext?.label !== "Ver pendência" && <Link className="chronicle-button" data-primary={!previewNext || undefined} href={detailHref(preview.id)}>{preview.discarded_at ? "Ver rascunho" : "Abrir ficha"}</Link>}
        <Link className="chronicle-button" href={`/loja/clientes/${preview.customer_id}`}>Ver cliente</Link>
      </div>
    </PreviewDrawer>}
  </div>;
}
