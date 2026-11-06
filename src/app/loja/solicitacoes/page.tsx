import { ApplicationManagementMenu } from "@/components/application-management-menu";
import Link from "next/link";
import { IntentLink } from "@/components/intent-link";
import { Download, FilePlus2, Search } from "lucide-react";
import { selectByIds } from "@/lib/queries/batch";
import { ApplicationStatus, ErrorNote, FilterChips } from "@/components/ui";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";
import { loadApplicationRows, loadApprovalValidity } from "@/lib/queries/applications";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { APPLICATION_STATUS_LABELS, formatCents, formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";
import { addDays } from "@/lib/ui/dates";
import { WaitTimer } from "@/components/wait-timer";

const GROUPS: { key: string; label: string; statuses: string[] | null }[] = [
  { key: "todas", label: "Todas", statuses: null },
  { key: "acao", label: "Sua vez", statuses: ["needs_information", "approved"] },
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
/** Groups shown as chips; the others stay in the "Mais filtros" select (same `status` param). */
const CHIPS = ["todas", "acao", "andamento", "vendidas"];

export default async function StoreApplicationsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; de?: string; ate?: string; min?: string; max?: string; pagina?: string; quem?: string; ordem?: string; loja?: string }> }) {
  const { client, storeId, user, membership } = await requireStore();
  const params = await searchParams;
  const rawQuery = (params.q ?? "").trim().slice(0, 100);
  const q = rawQuery.toLocaleLowerCase("pt-BR");
  const digits = q.replace(/\D/g, "");
  const group = GROUPS.find((item) => item.key === params.status)
    ?? (params.status && APPLICATION_STATUS_LABELS[params.status] ? { key: params.status, label: APPLICATION_STATUS_LABELS[params.status], statuses: [params.status] } : GROUPS[0]);

  const resultPromise = loadApplicationRows(client, { storeId, limit: 5000, managementState: group.key === "arquivadas" ? "archived" : group.key === "descartados" ? "discarded" : "active", ascending: false, search: digits.length >= 8 ? "" : rawQuery });
  const [result, { data: phoneMatches }, { data: members }, validUntil] = await Promise.all([
    resultPromise,
    // Phone search (8+ digits): customers whose phone contains the digits typed.
    digits.length >= 8 ? client.from("customers").select("id").like("phone", `%${digits.slice(-8)}%`).limit(200) : { data: [] as { id: string }[] },
    membership.role === "store_admin" ? client.rpc("store_member_emails", { p_store_id: storeId }) : { data: [] },
    resultPromise.then((result) => loadApprovalValidity(client, result.rows.filter((row) => row.status === "approved").map((row) => row.id))),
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
  const day = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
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
    const { data: saleRows } = await selectByIds<{ id: string; application_id: string; entry_cents: number; entry_status: string }>(client, "sales", "id, application_id, entry_cents, entry_status", applications.filter((row) => row.status === "sale_completed").map((row) => row.id), "application_id");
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
  const page = Math.min(pages, Math.max(1, Number(params.pagina) || 1));
  const rows = allRows.slice((page - 1) * PAGE, page * PAGE);
  const { entryByApp, contractOf } = contractDetails ?? await loadSaleDetails(rows);
  const daysLeft = (id: string) => { const until = validUntil.get(id); return until ? Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000) : null; };
  const hrefFor = (key: string, withQuery = true) => {
    const search = new URLSearchParams();
    if (key !== "todas") search.set("status", key);
    if (rawQuery && withQuery) search.set("q", rawQuery);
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

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Área da loja</p><h1>Solicitações</h1><p>Pesquise por nome, CPF ou protocolo. Os dados são limitados à sua loja.</p></div>
      <div className="inline-actions">{storeCan(membership, "vender") && <a className="button-secondary" href={`/loja/solicitacoes/exportar?${hrefFor(group.key).split("?")[1] ?? ""}`}><Download size={14} /> Exportar CSV</a>}<Link href="/loja/solicitacoes/nova" className="button-primary"><FilePlus2 size={15} /> Nova solicitação</Link></div>
    </div>
    <section className="panel">
      <div className="panel-header"><div><h2>Histórico de solicitações</h2><p>Até 5.000 solicitações mais recentes</p></div><span className="count-pill">{allRows.length}</span></div>
      <form method="get" className="search-form" role="search">
        <label className="screen-reader-only" htmlFor="store-search">Buscar por cliente, CPF ou protocolo</label>
        <input id="store-search" name="q" type="search" defaultValue={rawQuery} placeholder="Nome, CPF, telefone ou protocolo" />
        <button className="button-secondary" type="submit"><Search size={14} /> Buscar</button>
        {(rawQuery || from || to || params.min || params.max || params.quem || params.ordem || atStore) && <IntentLink className="button-secondary" href={hrefFor(group.key, false)}>Limpar</IntentLink>}
        <details className="!basis-full" open={Boolean(from || to || params.min || params.max || params.quem || params.ordem || !CHIPS.includes(group.key))}>
        <summary className="cursor-pointer text-[11px] font-semibold text-muted disclosure-button">Mais filtros</summary>
        <div className="search-form !px-0 !pb-0 mt-2">
        <label className="screen-reader-only" htmlFor="store-status">Situação</label>
        <select id="store-status" name="status" defaultValue={group.key}>{[...GROUPS, ...(GROUPS.includes(group) ? [] : [group])].map((item) => <option key={item.key} value={item.key}>{item.key === "todas" ? "Todas as situações" : item.label}</option>)}</select>
        <label className="date-field" title="Criadas a partir de"><span>De</span><input id="store-from" name="de" type="date" defaultValue={from} /></label>
        <label className="date-field" title="Criadas até"><span>Até</span><input id="store-to" name="ate" type="date" defaultValue={to} /></label>
        <label className="screen-reader-only" htmlFor="store-min">Valor mínimo</label><input id="store-min" name="min" inputMode="decimal" defaultValue={params.min ?? ""} placeholder="De R$" className="!max-w-[90px]" />
        <label className="screen-reader-only" htmlFor="store-max">Valor máximo</label><input id="store-max" name="max" inputMode="decimal" defaultValue={params.max ?? ""} placeholder="Até R$" className="!max-w-[90px]" />
        <label className="screen-reader-only" htmlFor="store-who">Quem cadastrou</label>
        <select id="store-who" name="quem" defaultValue={params.quem ?? ""}><option value="">Toda a equipe</option><option value="eu">Só as minhas</option>{memberList.filter((member) => member.user_id !== user.id).map((member) => <option key={member.user_id} value={member.user_id}>{member.email}</option>)}</select>
        <label className="screen-reader-only" htmlFor="store-order">Ordenar</label>
        <select id="store-order" name="ordem" defaultValue={order}><option value="recentes">Mais recentes</option><option value="antigas">Mais antigas</option><option value="valor">Maior valor</option><option value="cliente">Cliente (A–Z)</option></select>
        <button className="button-secondary" type="submit">Aplicar filtros</button>
        </div>
        </details>
      </form>
      <FilterChips active={group.key} items={GROUPS.filter((item) => CHIPS.includes(item.key)).map((item) => ({
        key: item.key, label: item.label, href: hrefFor(item.key),
        count: filtered.filter((row) => inGroup(item, row)).length,
      }))} />
      <nav className="chip-row !pt-0" aria-label="Atalhos de período">
        <IntentLink className="filter-chip" href={linkWith({ loja: atStore ? "" : "1" })} aria-current={atStore ? "true" : undefined}>Cliente na loja <span className="chip-count">{waitingCount}</span></IntentLink>
        {periods.map((period) => { const active = from === period.de && to === period.ate; return <IntentLink key={period.key} className="filter-chip" href={linkWith(active ? { de: "", ate: "" } : { de: period.de, ate: period.ate })} aria-current={active ? "true" : undefined}>{period.label}</IntentLink>; })}
      </nav>
      {result.error && <ErrorNote>Falha ao carregar solicitações. Atualize a página.</ErrorNote>}
      {!result.error && rows.length === 0 && <div className="empty-state"><p>{q ? "Nenhuma solicitação corresponde à busca. Confira o CPF ou procure pelo nome." : atStore ? "Nenhum cliente esperando na loja agora." : "Nenhuma solicitação neste filtro."}</p>{(q || atStore || from || to) && <IntentLink href={hrefFor(group.key, false)} className="button-secondary mt-3">Limpar filtros</IntentLink>}</div>}
      {rows.length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table store-cards min-w-[760px]">
        <thead><tr><th>Cliente / protocolo</th><th>Proposta</th><th>Status</th><th>Criada em</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{rows.map((row) => {
          const cpf = result.customerCpfs.get(row.customer_id);
          const status = statusOf(row);
          const action = status === "expired"
            ? { href: `/loja/solicitacoes/nova?cliente=${row.customer_id}`, label: "Nova solicitação" }
            : row.status === "rejected" || row.status === "cancelled"
            ? { href: `/loja/solicitacoes/nova?cliente=${row.customer_id}`, label: "Nova proposta" }
            : row.status === "needs_information"
            ? { href: `/loja/solicitacoes/${row.id}`, label: "Ver pedido" }
            : row.status === "draft"
              ? { href: `/loja/solicitacoes/nova?retomar=${row.id}`, label: "Continuar" }
              : { href: `/loja/solicitacoes/${row.id}`, label: row.status === "approved" ? "Concluir venda" : "Abrir" };
          return <tr key={row.id}>
            <td><IntentLink href={`/loja/solicitacoes/${row.id}`} className="row-title">{result.customers.get(row.customer_id) ?? "Cliente"}</IntentLink><small>{row.protocol}{cpf ? ` · CPF ${hideCpf(cpf)}` : ""}</small>{isWaiting(row) && <WaitTimer since={row.submitted_at ?? row.created_at} />}<IntentLink href={row.discarded_at ? `/loja/solicitacoes/${row.id}` : action.href} className="button-primary !min-h-8 !px-3 !mt-1.5 md:!hidden">{row.discarded_at ? "Ver rascunho" : action.label}</IntentLink></td>
            <td><strong className="block">{formatCents(row.proposed_sale_amount_cents)}</strong><small>{row.proposed_installment_count} × {formatCents(row.proposed_installment_cents)} · {PAYMENT_FREQUENCY_LABELS[row.proposed_payment_frequency]}</small></td>
            <td>{status === "expired" ? <span className="status-pill status-review">Aprovação expirada</span> : <ApplicationStatus status={row.status} store />}
              {status === "approved" && daysLeft(row.id) !== null && <small className={daysLeft(row.id)! <= 2 ? "!font-bold !text-[var(--bad)]" : ""}>{daysLeft(row.id) === 0 ? "aprovação vence hoje" : `aprovação vence em ${daysLeft(row.id)} dia(s)`}</small>}
              {row.status === "sale_completed" && Number(entryByApp.get(row.id)?.entry_cents ?? 0) > 0 && <small className={entryByApp.get(row.id)?.entry_status === "paid" ? "" : "!font-bold !text-[var(--warn)]"}>entrada {entryByApp.get(row.id)?.entry_status === "paid" ? "paga" : "pendente"}</small>}
              {row.status === "sale_completed" && contractOf(row.id) && contractOf(row.id) !== "cancelled" && <small className={contractOf(row.id) === "accepted" ? "" : "!font-bold !text-[var(--warn)]"}>contrato {contractOf(row.id) === "accepted" ? "aceito" : "aguardando aceite"}</small>}</td>
            <td className="text-muted">{formatDateTime(row.created_at)}</td>
            <td className="text-right"><div className="inline-actions"><IntentLink href={row.discarded_at ? `/loja/solicitacoes/${row.id}` : action.href} className={(row.status === "approved" && status !== "expired") || row.status === "needs_information" ? "button-primary !min-h-8 !px-3" : "table-link"}>{row.discarded_at ? "Ver rascunho" : action.label}</IntentLink>{storeCan(membership,"vender") && <ApplicationManagementMenu id={row.id} status={row.status} archived={Boolean(row.archived_at)} discarded={Boolean(row.discarded_at)}/>}</div></td>
          </tr>;
        })}</tbody>
      </table></div>}
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <IntentLink className="button-secondary" href={`${hrefFor(group.key)}${hrefFor(group.key).includes("?") ? "&" : "?"}pagina=${page - 1}`}>Anterior</IntentLink> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <IntentLink className="button-secondary" href={`${hrefFor(group.key)}${hrefFor(group.key).includes("?") ? "&" : "?"}pagina=${page + 1}`}>Próxima</IntentLink> : <span />}</nav>}
    </section>
  </div>;
}
