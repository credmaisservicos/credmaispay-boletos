import { queryText } from "@/lib/ui/search-params.mjs";
import { StoreActiveFilters, StoreResultSummary } from "@/components/store/list-controls";
import { storeContactPhone, storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import { storeCan } from "@/lib/store/permissions";
import { searchTerm } from "@/lib/queries/applications";
import { searchTerm as sealedSearch } from "@/lib/security/document-ref.mjs";
import { SearchForm } from "@/components/search-form";
import { ActionMenu } from "@/components/action-menu";
import Link from "next/link";
import { Camera, ClipboardList, Megaphone, Search } from "lucide-react";
import { restorePreApplication } from "@/app/actions/store-edits";
import { setPreApplicationStatus } from "@/app/actions/store-tools";
import { ErrorNote } from "@/components/ui";
import { StoreToast } from "@/components/store/store-toast";
import { RankBars } from "@/components/charts";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime } from "@/lib/ui/labels";
import { CountUp } from "@/components/operator/count-up";

type PreApplication = { id: string; status: string; full_name: string; cpf: string; phone: string; product: string | null; amount_cents: number | null; created_at: string; upload_session_id: string | null; source: string | null; preferred_visit: string | null };

/** Day N days ago (YYYY-MM-DD). */
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Where the form came from, in plain words (the link's ?ref= is free text chosen by the store). */
const SOURCE_LABELS: Record<string, string> = { equipe_rua: "equipe de rua", whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook", qr: "cartaz (QR code)", cartaz: "cartaz" };
const sourceLabel = (source: string) => Object.hasOwn(SOURCE_LABELS, source) ? SOURCE_LABELS[source] : source.replace(/[-_]/g, " ");

const STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: "Nova", tone: "status-pending" }, opened: { label: "Em atendimento", tone: "status-review" },
  converted: { label: "Virou solicitação", tone: "status-approved" }, discarded: { label: "Descartada", tone: "status-cancelled" },
};

/** Forms filled by customers on the store's public page (data + document photos). */
export default async function StoreSelfServiceFormsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; pagina?: string; erro?: string; restaurada?: string; q?: string; origem?: string | string[]; ordem?: string; de?: string; ate?: string; ref?: string }> }) {
  const { client, storeId, storeName, membership } = await requireStore();
  const params = await searchParams;
  const canSell = storeCan(membership, "vender");
  const filters = [{ key: "abertas", label: "Para atender" }, { key: "novas", label: "Somente novas" }, { key: "atendimento", label: "Em atendimento" }, { key: "todas", label: "Todas" }, { key: "descartadas", label: "Descartadas" }];
  const filter = filters.some((item) => item.key === params.filtro) ? params.filtro! : "abertas";
  const { term: rawQuery, ref } = sealedSearch(params), term = searchTerm(rawQuery);
  const source = queryText(params.origem);
  const order = params.ordem === "antigas" ? "antigas" : "recentes";
  const from = storeFilterDay(params.de), to = storeFilterDay(params.ate);
  let page = storeListPage(params.pagina);
  const PAGE = 50;
  const buildQuery = (n: number) => {
    let query = client.from("pre_applications").select("id, status, full_name, cpf, phone, product, amount_cents, created_at, upload_session_id, source, preferred_visit", { count: "exact" }).eq("store_id", storeId).order("created_at", { ascending: order === "antigas" }).order("id").range((n - 1) * PAGE, n * PAGE - 1);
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
    buildQuery(page), client.from("store_page_visits").select("source, visits").eq("store_id", storeId).gte("day", daysAgo(30)),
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
  const link = (extra: Record<string, string>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries({ filtro: filter, ...(ref ? { ref } : { q: rawQuery }), origem: source, ordem: order === "antigas" ? order : "", de: from, ate: to, ...extra })) if (value) query.set(key, value);
    return `/loja/fichas?${query}`;
  };
  const pageLink = (n: number) => link({ pagina: String(n) });
  const activeFilters = [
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
  const sessions = rows.flatMap((row) => row.upload_session_id ? [row.upload_session_id] : []);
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

  return <div className="page-content store-list-page ob-page lv-page">
    <div className="ob-hello">
      <div><p>{newCount ? `${newCount} ficha(s) nova(s) esperando atendimento` : "Nenhuma ficha nova agora"} · {visitsError ? "visitas indisponíveis" : `${totalVisits} visita(s) ao link em 30 dias`}</p><h1>Fichas online</h1></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/divulgacao"><Megaphone size={15} aria-hidden /> Link e cartaz da loja</Link></div>
    </div>
    <p className="ob-quiet">Clientes que preencheram a ficha pelo link da loja. Abra, confira e envie para análise.</p>
    <div className="lv-funnel om-stagger">
      <Link href={link({ filtro: "novas", pagina: "" })} className="ob-card ob-dark"><div className="ob-head"><h2>Novas</h2>{(newCount ?? 0) > 0 && <span className="om-live" aria-hidden="true" />}</div><strong className="lv-num"><CountUp value={newCount ?? 0} /></strong><p className="ob-quiet">{newCount ? "Esperando o primeiro atendimento" : "Nenhuma ficha nova agora"}</p></Link>
      <Link href={link({ filtro: "atendimento", pagina: "" })} className="ob-card"><div className="ob-head"><h2>Em atendimento</h2></div><strong className="lv-num"><CountUp value={openedCount ?? 0} /></strong></Link>
      <div className="ob-card"><div className="ob-head"><h2>Visitas ao link</h2></div><strong className="lv-num">{visitsError ? "—" : <CountUp value={totalVisits} />}</strong><p className="ob-quiet">últimos 30 dias</p></div>
      <Link href="/loja/divulgacao" className="ob-card"><div className="ob-head"><h2>Divulgar mais</h2><span className="ob-arrow"><Megaphone size={15} aria-hidden /></span></div><p className="ob-quiet">Cartaz com QR code, link para WhatsApp e redes.</p></Link>
    </div>
    {params.erro && <ErrorNote>Não foi possível atualizar a ficha.</ErrorNote>}
    <StoreToast message={params.restaurada ? "Ficha restaurada. Ela voltou para “Para atender”." : null} />
    <div className="lv-duo">
    <section className="panel" aria-labelledby="forms-filter-title">
      <h2 id="forms-filter-title" className="screen-reader-only">Buscar fichas</h2>
      <SearchForm to="/loja/fichas" className="search-form" role="search">
        <label className="store-filter-field" htmlFor="forms-search">Buscar ficha<input id="forms-search" name="q" type="search" autoComplete="off" maxLength={100} defaultValue={rawQuery} placeholder="Nome, CPF ou telefone…" /></label>
        <label className="store-filter-field" htmlFor="forms-status">Situação<select id="forms-status" name="filtro" defaultValue={filter}>{filters.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <button className="button-secondary" type="submit"><Search size={16} aria-hidden /> Buscar</button>
        <details className="w-full" open={Boolean(source || from || to || order === "antigas")}><summary className="disclosure-button">Origem, período e ordenação</summary><div className="store-filter-grid">
          <label className="store-filter-field" htmlFor="forms-source">Origem exata<input id="forms-source" name="origem" defaultValue={source} list="forms-sources" autoComplete="off" maxLength={100} placeholder="Todas as origens" /><datalist id="forms-sources">{[...new Set(["whatsapp", "instagram", "facebook", "qr", "equipe_rua", ...[...visits.keys()].filter((value) => value !== "direto")])].map((value) => <option key={value} value={value} />)}</datalist></label>
          <label className="store-filter-field" htmlFor="forms-from">Recebida a partir de<input id="forms-from" name="de" type="date" defaultValue={from} max={to || undefined} /></label>
          <label className="store-filter-field" htmlFor="forms-to">Recebida até<input id="forms-to" name="ate" type="date" defaultValue={to} min={from || undefined} /></label>
          <label className="store-filter-field" htmlFor="forms-order">Ordenação<select id="forms-order" name="ordem" defaultValue={order}><option value="recentes">Mais recentes</option><option value="antigas">Mais antigas primeiro</option></select></label>
          <button className="button-secondary" type="submit">Aplicar filtros</button>
        </div></details>
      </SearchForm>
      <nav className="ob-chips" aria-label="Situação das fichas">{filters.map((item) => <Link key={item.key} className="ob-chip" href={link({ filtro: item.key, pagina: "" })} aria-current={filter === item.key ? "true" : undefined}>{item.label}</Link>)}</nav>
      <StoreActiveFilters items={activeFilters} clearHref="/loja/fichas" />
      {from && to && from > to && <ErrorNote>A data inicial é maior que a final. Ajuste o período ou limpe os filtros.</ErrorNote>}
      {!error && <StoreResultSummary page={page} count={rows.length} total={count ?? 0} />}
    </section>
    <section className="ob-card"><div className="ob-head"><h2>De onde vêm as visitas</h2></div>{visitsError ? <ErrorNote retry>Não foi possível consultar as visitas.</ErrorNote> : <RankBars title="Origem das visitas" empty="Nenhuma visita nos últimos 30 dias. Compartilhe o link da loja." rows={[...visits.entries()].sort((a, b) => b[1] - a[1]).map(([origin, value]) => ({ key: origin, label: origin === "direto" ? "Link direto" : sourceLabel(origin), href: origin === "direto" ? undefined : link({ origem: origin }), value, display: String(value) }))} />}</section>
    </div>
    {error && <ErrorNote retry>Não foi possível carregar as fichas.</ErrorNote>}
    {(filesError || relatedUnavailable) && <ErrorNote retry>Não foi possível consultar todos os documentos ou vínculos com solicitações. Tente novamente antes de iniciar um atendimento.</ErrorNote>}
    {!error && rows.length === 0 && <section className="ob-card lv-empty"><ClipboardList size={24} aria-hidden /><div><h2>Nenhuma ficha neste filtro</h2><p className="ob-quiet">Quando um cliente preencher a ficha pelo link ou pelo cartaz da loja, ela aparece aqui com os documentos enviados e o botão para atender.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/fichas">Limpar filtros</Link><Link className="ob-btn is-dark" href="/loja/divulgacao">Divulgar link da loja</Link></div></section>}
    {rows.length > 0 && <div className="overflow-x-auto ob-card lv-table-card"><table className="data-table store-cards">
      <thead><tr><th>Cliente</th><th>Produto e valor</th><th>Recebida</th><th>Documentos</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
      <tbody className="om-stagger">{rows.map((row) => {
      const application = applicationFor(row);
      const status = application && row.status !== "discarded" ? STATUS.converted : STATUS[row.status] ?? { label: "Situação não reconhecida", tone: "status-review" };
      const photos = row.upload_session_id ? photoSlots.get(row.upload_session_id)?.size ?? 0 : 0;
      const phone = storeContactPhone(row.phone);
      const converted = Boolean(application) || row.status === "converted";
      return <tr key={row.id}>
        <td><strong className="row-title">{row.full_name}</strong><small>CPF {formatCpf(row.cpf)}</small><span className="inline-actions mt-1">{referrerOf.has(row.id) && <span className="status-pill status-review" title={`Indicação de ${referrerOf.get(row.id)}`}>Indicação</span>}<span className={`status-pill ${status.tone}`}>{status.label}</span></span>
          {converted && <small>Já originou uma solicitação.</small>}{row.status === "discarded" && <small>Fora da fila. Restaure só se o cliente quiser continuar.</small>}</td>
        <td data-label="Produto e valor">{row.product || "Produto não informado"}<small>{row.amount_cents !== null ? formatCents(Number(row.amount_cents)) : "Valor não informado"}{row.preferred_visit ? ` · visita: ${row.preferred_visit}` : ""}</small></td>
        <td data-label="Recebida"><time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time><small>{row.source ? sourceLabel(row.source) : "Link direto"}</small></td>
        <td data-label="Documentos"><span className="inline-flex items-center gap-1"><Camera size={14} aria-hidden />{filesError ? "Indisponível" : `${photos} de 7`}</span><small>{filesError ? "Tente novamente antes de orientar o cliente." : photos === 0 ? "Peça os documentos ou fotografe na loja." : photos < 4 ? "Confira os que faltam." : "Revise antes de enviar."}</small></td>
        <td className="text-right"><div className="inline-actions">
          {application ? <Link className="button-primary" href={`/loja/solicitacoes/${application.id}`}>Ver solicitação</Link>
            : converted ? <Link className="button-secondary" href={`/loja/solicitacoes?q=${encodeURIComponent(row.full_name)}`}>Buscar solicitação</Link> : canSell && !relatedUnavailable && row.status !== "discarded" && <form action={setPreApplicationStatus}><input type="hidden" name="id" value={row.id} /><input type="hidden" name="status" value="opened" /><button className="button-primary" type="submit">{row.status === "opened" ? "Continuar atendimento" : "Conferir e criar solicitação"}</button></form>}
          {(phone || (canSell && !relatedUnavailable && !converted)) && <ActionMenu title={`Ficha de ${row.full_name}`}>{phone && <a className="button-secondary" href={`https://wa.me/${phone}?text=${encodeURIComponent(`Olá, ${row.full_name.split(" ")[0]}! Aqui é da ${storeName}. Recebemos sua ficha do crediário. ${filesError ? "Podemos conferir os documentos e combinar o atendimento?" : photos >= 4 ? "Quando pode vir à loja para conferirmos os documentos?" : "Para seguir, precisamos das fotos dos documentos (RG ou CNH, comprovante de endereço e de renda). Pode mandar por aqui ou trazer na loja?"}`)}`} target="_blank" rel="noreferrer">Chamar no WhatsApp</a>}
          {canSell && !relatedUnavailable && !converted && row.status !== "discarded" && <details><summary className="button-secondary cursor-pointer">Descartar</summary><form action={setPreApplicationStatus} className="mt-2"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="status" value="discarded" /><button className="button-secondary" type="submit">Confirmar: descartar a ficha de {row.full_name.split(" ")[0]}</button></form></details>}
          {canSell && !relatedUnavailable && !converted && row.status === "discarded" && <form action={restorePreApplication}><input type="hidden" name="id" value={row.id} /><button className="button-secondary" type="submit">Restaurar</button></form>}</ActionMenu>}
        </div></td>
      </tr>;
    })}</tbody></table></div>}
    <ListPagination page={page} count={count ?? 0} pageSize={PAGE} href={pageLink} label="Páginas das fichas" />
  </div>;
}
