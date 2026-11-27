import { queryText } from "@/lib/ui/search-params.mjs";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeContactPhone, storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import { FICHAS_FILTERS, fichasReturnParam } from "@/lib/store/application-list-return";
import { storeCan } from "@/lib/store/permissions";
import { searchTerm } from "@/lib/queries/applications";
import { searchTerm as sealedSearch } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import { ActionMenu } from "@/components/action-menu";
import { PendingSubmit } from "@/components/pending-submit";
import { StoreCrumb } from "@/components/store/store-crumb";
import Link from "next/link";
import { Camera, ClipboardList, Megaphone } from "lucide-react";
import { restorePreApplication } from "@/app/actions/store-edits";
import { assignStorePreApplication, setPreApplicationStatus } from "@/app/actions/store-tools";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { RankBars } from "@/components/charts";
import { ListPagination } from "@/components/list-pagination";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { BulkFichas } from "./bulk-fichas";

type PreApplication = { id: string; status: string; full_name: string; cpf: string; phone: string; product: string | null; amount_cents: number | null; created_at: string; upload_session_id: string | null; source: string | null; preferred_visit: string | null; assigned_staff_id: string | null };

/** Day N days ago (YYYY-MM-DD). */

/** Where the form came from, in plain words (the link's ?ref= is free text chosen by the store). */
const SOURCE_LABELS: Record<string, string> = { equipe_rua: "equipe de rua", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", qr: "cartaz (QR code)", cartaz: "cartaz", outros: "Outras origens" };
const sourceLabel = (source: string) => Object.hasOwn(SOURCE_LABELS, source) ? SOURCE_LABELS[source] : source.replace(/[-_]/g, " ");

const STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: "Nova", tone: "status-pending" }, opened: { label: "Em atendimento", tone: "status-review" },
  converted: { label: "Virou solicitação", tone: "status-approved" }, discarded: { label: "Descartada", tone: "status-cancelled" },
};

/** Forms filled by customers on the store's public page (data + document photos). */
export default async function StoreSelfServiceFormsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; restaurada?: string; lote_atribuido?: string; lote_descartado?: string; q?: string; origem?: string | string[]; ordem?: string; de?: string; ate?: string; ref?: string; ficha?: string; visitas?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStoreCan("propostas_ler");
  const params = await searchParams;
  const canSell = storeCan(membership, "propostas_criar");
  const canComplement = storeCan(membership, "propostas_complementar");
  const canReadDocuments = storeCan(membership, "documentos_ler");
  const filters = FICHAS_FILTERS;
  const specificForm = parseUnitId(params.ficha);
  const filter = filters.some((item) => item.key === params.filtro) ? params.filtro! : specificForm ? "todas" : "abertas";
  const { term: rawQuery, ref } = sealedSearch(params), term = searchTerm(rawQuery);
  const source = queryText(params.origem);
  const order = params.ordem === "antigas" ? "antigas" : "recentes";
  const from = storeFilterDay(params.de), to = storeFilterDay(params.ate);
  let page = storeListPage(params.pagina);
  const PAGE = 50;
  const buildQuery = (n: number) => {
    let query = client.from("pre_applications").select("id, status, full_name, cpf, phone, product, amount_cents, created_at, upload_session_id, source, preferred_visit, assigned_staff_id", { count: "exact" }).eq("store_id", storeId).order("created_at", { ascending: order === "antigas" }).order("id").range((n - 1) * PAGE, n * PAGE - 1);
    if (specificForm) query = query.eq("id", specificForm);
    if (filter === "abertas") query = query.in("status", ["new", "opened"]);
    if (filter === "novas") query = query.eq("status", "new");
    if (filter === "atendimento") query = query.eq("status", "opened");
    if (filter === "descartadas") query = query.eq("status", "discarded");
    if (term) query = query.or(term.digits.length >= 3 ? `full_name.ilike.*${term.text}*,cpf.like.*${term.digits}*,phone.like.*${term.digits}*` : `full_name.ilike.*${term.text}*`);
    if (source) query = query.eq("source", source);
    if (from) query = query.gte("created_at", `${from}T00:00:00-03:00`);
    if (to) query = query.lt("created_at", new Date(Date.parse(`${to}T00:00:00-03:00`) + 86_400_000).toISOString());
    return query;
  };
  const waiting = (status: string) => client.from("pre_applications").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("status", status);
  const [initial, { data: visitRows, error: visitsError }, { count: newCount }, { count: openedCount }] = await Promise.all([
    buildQuery(page), client.from("store_page_visits").select("source, visits").eq("store_id", storeId).gte("day", todayInBrazil(-30)),
    waiting("new"), waiting("opened"),
  ]);
  let { data, error, count } = initial;
  let pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  if (page > 1 && ((!error && page > pages) || error?.code === "PGRST103")) {
    page = error ? 1 : pages;
    const last = await buildQuery(page);
    data = last.data; error = last.error; count = last.count;
    pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  }
  const rows = (data ?? []) as PreApplication[];
  const { data: assignees } = storeCan(membership, "propostas_atribuir")
    ? await client.rpc("store_pre_application_assignees")
    : { data: [] };
  const assignmentOptions = (assignees ?? []) as { user_id: string; display_name: string }[];
  const queryFor = (extra: Record<string, string>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries({ filtro: filter, ...(ref ? { ref } : { q: rawQuery }), origem: source, ordem: order === "antigas" ? order : "", de: from, ate: to, ...extra })) if (value) query.set(key, value);
    return query.toString();
  };
  const link = (extra: Record<string, string>) => `/loja/fichas?${queryFor(extra)}`;
  const pageLink = (n: number) => link({ pagina: String(n) });
  const returnQuery = queryFor({ pagina: page > 1 ? String(page) : "" });
  const returnParam = fichasReturnParam(returnQuery);
  const activeFilters = [
    ...(specificForm ? [{ label: "Ficha selecionada", href: "/loja/fichas" }] : []),
    ...(rawQuery ? [{ label: `Busca: ${rawQuery}`, href: link({ q: "", ref: "" }) }] : []),
    ...(filter !== "abertas" ? [{ label: filters.find((item) => item.key === filter)!.label, href: link({ filtro: "abertas" }) }] : []),
    ...(source ? [{ label: `Origem: ${sourceLabel(source)}`, href: link({ origem: "" }) }] : []),
    ...(from ? [{ label: `Desde ${from}`, href: link({ de: "" }) }] : []),
    ...(to ? [{ label: `Até ${to}`, href: link({ ate: "" }) }] : []),
    ...(order === "antigas" ? [{ label: "Mais antigas primeiro", href: link({ ordem: "" }) }] : []),
  ];
  const visits = new Map<string, number>();
  for (const row of visitRows ?? []) visits.set(row.source || "direto", (visits.get(row.source || "direto") ?? 0) + Number(row.visits));
  const totalVisits = [...visits.values()].reduce((sum, value) => sum + value, 0);
  const sessions = canReadDocuments ? rows.flatMap((row) => row.upload_session_id ? [row.upload_session_id] : []) : [];
  const cpfs = [...new Set(rows.map((row) => row.cpf))];
  const [{ data: files, error: filesError }, { data: customers, error: customersError }, { data: referrals }] = await Promise.all([
    sessions.length ? client.from("upload_session_files").select("session_id, slot").in("session_id", sessions) : Promise.resolve({ data: [] as { session_id: string; slot: string }[], error: null }),
    cpfs.length ? client.from("customers").select("id, cpf").eq("store_id", storeId).in("cpf", cpfs) : Promise.resolve({ data: [] as { id: string; cpf: string }[], error: null }),
    rows.length ? client.from("referrals").select("pre_application_id, referrer_first_name").in("pre_application_id", rows.map((row) => row.id)) : Promise.resolve({ data: [] as { pre_application_id: string; referrer_first_name: string }[] }),
  ]);
  const referrerOf = new Map((referrals ?? []).map((row) => [row.pre_application_id, row.referrer_first_name]));
  const photoSlots = new Map<string, Set<string>>();
  for (const file of files ?? []) {
    const slots = photoSlots.get(file.session_id) ?? new Set<string>();
    slots.add(file.slot);
    photoSlots.set(file.session_id, slots);
  }
  // A form becomes "converted" once this CPF has an application sent after the form was received.
  const customerIds = (customers ?? []).map((row) => row.id);
  const { data: applications, error: applicationsError } = customerIds.length
    ? await client.from("applications").select("id, customer_id, submitted_at").in("customer_id", customerIds).not("submitted_at", "is", null).order("submitted_at", { ascending: false })
    : { data: [] as { id: string; customer_id: string; submitted_at: string }[], error: null };
  const relatedUnavailable = Boolean(customersError || applicationsError);
  const cpfOfCustomer = new Map((customers ?? []).map((row) => [row.id, row.cpf]));
  const applicationFor = (row: PreApplication) => (applications ?? []).find((app) => cpfOfCustomer.get(app.customer_id) === row.cpf && app.submitted_at >= row.created_at);
  const bulkAvailable = !error && !relatedUnavailable && (canComplement || assignmentOptions.length > 0)
    && rows.some((row) => ["new", "opened"].includes(row.status) && !applicationFor(row));

  return <div className="page-content store-list-page ob-page lv-page">
    <header className="ob-hello">
      <div><StoreCrumb parent="Loja" href="/loja">Fichas online</StoreCrumb><h1>Fichas online</h1><p>Confira os dados e documentos recebidos antes de criar a solicitação.</p></div>
      {(error || rows.length > 0 || activeFilters.length > 0) && <div className="ob-acts"><Link className="ob-btn" href="/loja/divulgacao"><Megaphone size={15} aria-hidden /> Link e cartaz da loja</Link></div>}
    </header>
    {params.erro && <ErrorNote>Não foi possível atualizar a ficha. Confira a situação na lista antes de tentar de novo.</ErrorNote>}
    <StoreToast message={params.restaurada ? "Ficha restaurada. Ela voltou para “Para atender”." : params.lote_atribuido === "1" ? "Responsável atribuído às fichas marcadas." : params.lote_descartado === "1" ? "Fichas marcadas movidas para Descartadas." : null} />
    <section className="panel" aria-labelledby="forms-filter-title">
      <h2 id="forms-filter-title" className="screen-reader-only">Buscar fichas</h2>
      <SearchForm key={link({ pagina: "" })} to="/loja/fichas" className="ob-work-filters" role="search">
        <div className="ob-list-tools">
          <label className="ob-list-field ob-list-search" htmlFor="forms-search">Buscar ficha
            <input id="forms-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou telefone" />
          </label>
          <label className="ob-list-field" htmlFor="forms-status">Situação
            <select id="forms-status" name="filtro" defaultValue={filter}>{filters.map((item) => {
              const total = item.key === "novas" ? newCount : item.key === "atendimento" ? openedCount : null;
              return <option key={item.key} value={item.key}>{item.label}{!error && total !== null && " (" + total + ")"}</option>;
            })}</select>
          </label>
          <button className="ob-btn is-dark" type="submit">Aplicar</button>
        </div>
        <details open={Boolean(source || from || to || order === "antigas")}>
          <summary className="disclosure-button">Mais filtros</summary>
          <div className="store-filter-grid">
          <label className="store-filter-field" htmlFor="forms-source">Origem exata<input id="forms-source" name="origem" defaultValue={source} list="forms-sources" autoComplete="off" maxLength={100} placeholder="Todas as origens" /><datalist id="forms-sources">{[...new Set(["whatsapp", "instagram", "facebook", "qr", "equipe_rua", ...[...visits.keys()].filter((value) => value !== "direto")])].map((value) => <option key={value} value={value} />)}</datalist></label>
          <label className="store-filter-field" htmlFor="forms-from">Recebida a partir de<input id="forms-from" name="de" type="date" defaultValue={from} max={to || undefined} /></label>
          <label className="store-filter-field" htmlFor="forms-to">Recebida até<input id="forms-to" name="ate" type="date" defaultValue={to} min={from || undefined} /></label>
          <label className="store-filter-field" htmlFor="forms-order">Ordenação<select id="forms-order" name="ordem" defaultValue={order}><option value="recentes">Mais recentes</option><option value="antigas">Mais antigas primeiro</option></select></label>
          </div>
        </details>
      </SearchForm>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/fichas" />
      {from && to && from > to && <ErrorNote>A data inicial é maior que a final. Ajuste o período ou limpe os filtros.</ErrorNote>}
      {!error && rows.length > 0 && <StoreResultSummary page={page} count={rows.length} total={count ?? 0} />}
    </section>
    {error && <ErrorNote retry>Não foi possível carregar as fichas. Tente novamente para consultar a fila.</ErrorNote>}
    {(filesError || relatedUnavailable) && <ErrorNote retry>Não foi possível consultar todos os documentos ou vínculos com solicitações. Tente novamente antes de iniciar um atendimento.</ErrorNote>}
    {!error && rows.length === 0 && <section className="ob-card lv-empty"><ClipboardList size={24} aria-hidden /><div><h2>{activeFilters.length ? "Nenhuma ficha neste filtro" : "Nenhuma ficha para atender"}</h2><p className="ob-quiet">{activeFilters.length ? "Ajuste ou limpe os filtros acima para ver outras fichas." : "As fichas preenchidas pelo link ou pelo cartaz da loja aparecem aqui."}</p></div>{!activeFilters.length && <Link className="ob-btn is-dark" href="/loja/divulgacao">Divulgar link da loja</Link>}</section>}
    {bulkAvailable && <BulkFichas back={returnQuery} canDiscard={canComplement} assignees={assignmentOptions} />}
    {rows.length > 0 && <div className="overflow-x-auto ob-card lv-table-card"><table className="data-table store-cards" role="table" aria-label="Fichas recebidas">
      <thead role="rowgroup" className="store-card-table-head"><tr role="row">
        <th role="columnheader" scope="col">Cliente</th><th role="columnheader" scope="col">Produto e valor</th><th role="columnheader" scope="col">Recebida</th>
        {canReadDocuments && <th role="columnheader" scope="col">Documentos</th>}<th role="columnheader" scope="col"><span className="screen-reader-only">Ações</span></th>
      </tr></thead>
      <tbody role="rowgroup" className="om-stagger">{rows.map((row) => {
      const application = applicationFor(row);
      const status = application && row.status !== "discarded" ? STATUS.converted : STATUS[row.status] ?? { label: "Situação não reconhecida", tone: "status-review" };
      const slots = row.upload_session_id ? photoSlots.get(row.upload_session_id) : undefined;
      const photos = slots?.size ?? 0;
      const missingDocs = [
        !slots?.has("identity") && "identidade",
        !slots?.has("address") && "comprovante de endereço",
        !["bank_statement_1", "bank_statement_2", "bank_statement_3"].every((slot) => slots?.has(slot)) && "extratos dos 3 meses",
        !slots?.has("payslip") && !slots?.has("other_income") && "comprovante de renda",
      ].filter(Boolean);
      const phone = storeContactPhone(row.phone);
      const converted = Boolean(application) || row.status === "converted";
      return <tr role="row" key={row.id}>
        <td role="cell">{bulkAvailable && !converted && ["new", "opened"].includes(row.status) && <label className="lv-check-target"><input className="lv-check" type="checkbox" form="fichas-bulk" name="ids" value={row.id} aria-label={`Marcar ficha de ${row.full_name}`} /></label>}<strong className="row-title">{row.full_name}</strong><small>CPF {hideCpf(row.cpf)}</small>{canSell && <details><summary className="row-subtle-link">Ver CPF completo</summary><small>{formatCpf(row.cpf)}</small></details>}<span className="inline-actions mt-1">{referrerOf.has(row.id) && <span className="status-pill status-review" title={`Indicação de ${referrerOf.get(row.id)}`}>Indicação</span>}<span className={`status-pill ${status.tone}`}>{status.label}</span></span>
          {row.status === "discarded" && <small>Fora da fila. Restaure só se o cliente quiser continuar.</small>}</td>
        <td role="cell" data-label="Produto e valor">{row.product || "Produto não informado"}<small>{row.amount_cents !== null ? formatCents(Number(row.amount_cents)) : "Valor não informado"}{row.preferred_visit ? ` · visita: ${row.preferred_visit}` : ""}</small></td>
        <td role="cell" data-label="Recebida"><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time><small>{row.source ? sourceLabel(row.source) : "Link direto"}</small></td>
        {canReadDocuments && <td role="cell" data-label="Documentos"><span className="inline-flex items-center gap-1"><Camera size={14} aria-hidden />{filesError ? "Indisponível" : photos === 0 ? "Nenhum arquivo enviado" : `${photos} ${photos === 1 ? "arquivo recebido" : "arquivos recebidos"}`}</span>
          {!converted && row.status !== "discarded" && <small>{filesError ? "Tente novamente antes de orientar o cliente." : photos === 0 ? "Peça os documentos ou fotografe na loja." : missingDocs.length ? `Confira as pendências: ${missingDocs.join(", ")}.` : "Revise os arquivos antes de enviar."}</small>}</td>}
        <td role="cell" className="text-right"><div className="inline-actions !flex-wrap">
          {application ? <Link className="button-primary" href={`/loja/solicitacoes/${application.id}${returnParam ? `?${returnParam}` : ""}`}>Ver solicitação</Link>
            : converted ? <Link className="button-secondary" href={`/loja/solicitacoes?q=${encodeURIComponent(row.full_name)}`}>Buscar solicitação</Link>
            : !relatedUnavailable && (row.status === "discarded"
              ? canComplement && <form action={restorePreApplication}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="voltarFichas" value={returnQuery} /><PendingSubmit className="button-secondary" pendingLabel="Restaurando…">Restaurar</PendingSubmit></form>
              : canSell && <form action={setPreApplicationStatus}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="status" value="opened" /><input type="hidden" name="voltarFichas" value={returnQuery} /><PendingSubmit className="button-primary" pendingLabel="Abrindo ficha…">{row.status === "opened" ? "Continuar atendimento" : "Conferir e criar solicitação"}</PendingSubmit></form>)}
          {assignmentOptions.length > 0 && !converted && row.status !== "discarded" && <details>
            <summary className="button-secondary">Atribuir responsável</summary>
            <form action={assignStorePreApplication} className="mt-2">
              <input type="hidden" name="id" value={row.id} /><input type="hidden" name="voltarFichas" value={returnQuery} />
              <label className="store-filter-field">Responsável<select name="user_id" required defaultValue={row.assigned_staff_id ?? ""}>
                <option value="" disabled>Escolher pessoa</option>
                {assignmentOptions.map((person) => <option key={person.user_id} value={person.user_id}>{person.display_name}</option>)}
              </select></label>
              <PendingSubmit className="button-secondary" pendingLabel="Atribuindo…">Atribuir</PendingSubmit>
            </form>
          </details>}
          {(phone || (canSell && !relatedUnavailable && !converted && row.status !== "discarded")) && <ActionMenu title={`Ficha de ${row.full_name}`}>{phone && <a className="button-secondary" href={`https://wa.me/${phone}?text=${encodeURIComponent(`Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Recebemos sua ficha do crediário. ${filesError ? "Podemos conferir os documentos e combinar o atendimento?" : photos >= 4 ? "Quando pode vir à loja para conferirmos os documentos?" : "Para seguir, precisamos das fotos dos documentos (RG ou CNH, comprovante de endereço e de renda). Pode mandar por aqui ou trazer na loja?"}`)}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
          {canSell && !relatedUnavailable && !converted && row.status !== "discarded" && <details><summary className="button-secondary cursor-pointer">Descartar</summary><form action={setPreApplicationStatus} className="mt-2"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="status" value="discarded" /><input type="hidden" name="voltarFichas" value={returnQuery} /><PendingSubmit className="button-secondary" pendingLabel="Descartando…">Confirmar: descartar a ficha de {row.full_name.split(" ")[0]}</PendingSubmit></form></details>}</ActionMenu>}
        </div></td>
      </tr>;
    })}</tbody></table></div>}
    <ListPagination page={page} count={count ?? 0} pageSize={PAGE} href={pageLink} label="Páginas das fichas" />
    <details className="ob-card scroll-mt-24" id="visitas" open={params.visitas === "1"}><summary className="disclosure-button">{visitsError ? "Visitas ao link da loja" : `Visitas ao link em 30 dias (${totalVisits})`}</summary>{visitsError ? <ErrorNote retry>Não foi possível consultar as visitas.</ErrorNote> : <RankBars title="Origem das visitas" empty="Nenhuma visita nos últimos 30 dias." rows={[...visits.entries()].sort((a, b) => b[1] - a[1]).map(([origin, value]) => ({ key: origin, label: origin === "direto" ? "Link direto" : sourceLabel(origin), href: origin === "direto" || origin === "outros" ? undefined : link({ origem: origin }), value, display: String(value) }))} />}</details>
  </div>;
}
