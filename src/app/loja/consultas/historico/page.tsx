import Link from "next/link";
import { redirect } from "next/navigation";
import { BureauHistory } from "@/components/bureau/history";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { bureauHistoryHref, CREDIT_LEDGER_KINDS, readBureauHistoryFilters } from "@/lib/bureau/store-filters";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { filterBureauHistory } from "@/app/actions/store-tools";

type Params = { filtro?: string; documento?: string; tipo?: string; de?: string; ate?: string; pagina?: string; extrato?: string; cpf?: string; busca?: string };
const PERIODS = [{ days: 7, label: "Últimos 7 dias" }, { days: 30, label: "Últimos 30 dias" }, { days: 90, label: "Últimos 90 dias" }];
/** A calendar day in Brasília, `days` before today (YYYY-MM-DD, the format of the date filters). */
const brasiliaDay = (days: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(Date.now() - days * 86_400_000);

/** Independent, server-paged consultation history and balance ledger, scoped to the signed-in store. */
export default async function StoreBureauHistoryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeId, membership } = await requireStore();
  if (!storeCan(membership, "vender") && !storeCan(membership, "financeiro")) redirect("/loja?permissao=1");
  const params = await searchParams, filters = readBureauHistoryFilters(params), pageSize = 50;
  // Old links carried the searched CPF/CNPJ in the URL: move them to the opaque reference.
  if (params.cpf) redirect(bureauHistoryHref(filters));
  const until = filters.to ? new Date(new Date(`${filters.to}T00:00:00-03:00`).getTime() + 86_400_000).toISOString() : "";
  const loadConsultations = (page: number) => {
    let query = client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, created_at", { count: "exact" }).eq("store_id", storeId);
    if (filters.status) query = query.eq("status", filters.status);
    if (filters.document) query = query.eq("document_type", filters.document);
    if (filters.search) query = query.like("document", `%${filters.search}%`);
    if (filters.from) query = query.gte("created_at", `${filters.from}T00:00:00-03:00`);
    if (until) query = query.lt("created_at", until);
    return query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  };
  const loadLedger = (page: number) => {
    let query = client.from("store_credit_ledger").select("id, kind, amount_cents, balance_after_cents, reason, created_at", { count: "exact" }).eq("store_id", storeId);
    if (filters.kind) query = query.eq("kind", filters.kind);
    if (filters.from) query = query.gte("created_at", `${filters.from}T00:00:00-03:00`);
    if (until) query = query.lt("created_at", until);
    return query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((page - 1) * pageSize, page * pageSize - 1);
  };
  let [consultations, ledger] = filters.invalidRange ? [{ data: [], error: null, count: 0 }, { data: [], error: null, count: 0 }] : await Promise.all([loadConsultations(filters.page), loadLedger(filters.ledgerPage)]);
  let page = filters.page, ledgerPage = filters.ledgerPage;
  if (!filters.invalidRange && page > 1 && (consultations.error?.code === "PGRST103" || (!consultations.error && page > Math.max(1, Math.ceil((consultations.count ?? 0) / pageSize))))) {
    page = consultations.error ? 1 : Math.max(1, Math.ceil((consultations.count ?? 0) / pageSize));
    consultations = await loadConsultations(page);
  }
  if (!filters.invalidRange && ledgerPage > 1 && (ledger.error?.code === "PGRST103" || (!ledger.error && ledgerPage > Math.max(1, Math.ceil((ledger.count ?? 0) / pageSize))))) {
    ledgerPage = ledger.error ? 1 : Math.max(1, Math.ceil((ledger.count ?? 0) / pageSize));
    ledger = await loadLedger(ledgerPage);
  }
  const current = { ...filters, page, ledgerPage };
  const hasFilters = Boolean(filters.status || filters.document || filters.kind || filters.from || filters.to || filters.search);
  const today = brasiliaDay(0);
  const summary = (at: number, count: number) => count ? `${(at - 1) * pageSize + 1}–${Math.min(at * pageSize, count)} de ${count} registro(s) neste filtro` : "Nenhum registro neste filtro.";

  return <div className="page-content store-list-page store-bureau store-bureau-history ob-page lv-page">
    <div className="ob-hello"><div><p>Consultas de crédito · {consultations.error ? "consultas indisponíveis" : `${consultations.count ?? 0} consulta(s)`} · {ledger.error ? "extrato indisponível" : `${ledger.count ?? 0} movimento(s) no saldo`}</p><h1>Histórico e extrato</h1></div><div className="ob-acts">{storeCan(membership, "vender") && storeCan(membership, "consultas") && <Link className="ob-btn is-dark" href="/loja/consultas">Nova consulta</Link>}{storeCan(membership, "financeiro") && storeCan(membership, "consultas") && <Link className="ob-btn" href="/loja/consultas/recarga">Recarregar saldo</Link>}<Link className="ob-btn" href="/loja/consultas/precos">Ver preços</Link></div></div>
    <p className="ob-quiet">Consultas da loja e movimentações do saldo, com filtros e páginas independentes. As datas seguem o horário de Brasília.</p>
    <section className="panel"><div className="panel-header"><div><h2>Filtros</h2><p>Datas valem para as duas listas. Situação e documento filtram consultas; movimento filtra o extrato.</p></div></div>
      <form action={filterBureauHistory} className="store-filter-grid bureau-history-filters">
        <label className="store-filter-field" htmlFor="bureau-status">Situação da consulta<select id="bureau-status" name="filtro" defaultValue={filters.status}><option value="">Todas</option>{Object.entries(BUREAU_STATUS).map(([value, [label]]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="bureau-type">Documento<select id="bureau-type" name="documento" defaultValue={filters.document}><option value="">CPF e CNPJ</option><option value="cpf">CPF</option><option value="cnpj">CNPJ</option></select></label>
        <label className="store-filter-field" htmlFor="ledger-kind">Movimento do extrato<select id="ledger-kind" name="tipo" defaultValue={filters.kind}><option value="">Todos</option>{Object.entries(CREDIT_LEDGER_KINDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label className="store-filter-field" htmlFor="bureau-cpf">CPF ou CNPJ consultado<input id="bureau-cpf" name="cpf" inputMode="numeric" autoComplete="off" maxLength={18} placeholder="Completo ou parte dos números" defaultValue={filters.search} /></label>
        <label className="store-filter-field" htmlFor="bureau-from">De<input id="bureau-from" name="de" type="date" defaultValue={filters.from} /></label>
        <label className="store-filter-field" htmlFor="bureau-to">Até<input id="bureau-to" name="ate" type="date" defaultValue={filters.to} /></label>
        <div className="inline-actions"><button className="button-secondary" type="submit">Aplicar filtros</button>{hasFilters && <Link className="button-secondary" href="/loja/consultas/historico">Limpar filtros</Link>}</div>
      </form>
      <nav className="ob-chips" aria-label="Período">{PERIODS.map(({ days, label }) => { const from = brasiliaDay(days - 1); const on = filters.from === from && (!filters.to || filters.to === today); return <Link key={days} className="ob-chip" aria-current={on ? "true" : undefined} href={bureauHistoryHref({ ...filters, from, to: "", page: 1, ledgerPage: 1 })}>{label}</Link>; })}</nav>
      {filters.search && <p className="ob-quiet">Busca por CPF ou CNPJ ativa. Na lista, o documento aparece mascarado.</p>}
    </section>
    {filters.invalidRange && <p className="form-error" role="alert">A data inicial está depois da final. Corrija o intervalo para consultar o histórico e o extrato.</p>}
    <nav className="ob-chips" aria-label="Seções do histórico"><Link className="ob-chip" href="#consultas">Consultas</Link><Link className="ob-chip" href="#extrato">Extrato do saldo</Link></nav>
    <section className="panel" id="consultas"><div className="panel-header"><div><h2>Consultas</h2><p>{filters.invalidRange ? "Corrija o intervalo acima." : consultations.error ? "Histórico indisponível" : summary(page, consultations.count ?? 0)}</p></div></div>
      {consultations.error ? <ErrorNote retry>Não foi possível carregar as consultas.</ErrorNote> : !filters.invalidRange && <>{(consultations.data ?? []).length ? <BureauHistory rows={consultations.data ?? []} /> : <p className="empty-state">{hasFilters ? "Nenhuma consulta corresponde aos filtros escolhidos." : "Nenhuma consulta feita pela loja até agora."}</p>}<ListPagination page={page} count={consultations.count ?? 0} pageSize={pageSize} href={next => `${bureauHistoryHref({ ...current, page: next })}#consultas`} label="Páginas das consultas" /></>}
    </section>
    <section className="panel" id="extrato"><div className="panel-header"><div><h2>Extrato do saldo</h2><p>{filters.invalidRange ? "Corrija o intervalo acima." : ledger.error ? "Extrato indisponível" : summary(ledgerPage, ledger.count ?? 0)}</p></div></div>
      {ledger.error ? <ErrorNote retry>Não foi possível carregar as movimentações.</ErrorNote> : !filters.invalidRange && <>{(ledger.data ?? []).length === 0 ? <div className="empty-state"><p>{hasFilters ? "Nenhum movimento corresponde aos filtros escolhidos." : "Nenhum movimento ainda. Recargas confirmadas adicionam saldo, consultas consomem saldo e estornos devolvem valores."}</p><Link className="button-secondary" href="/loja/consultas/precos">Ver preços das consultas</Link></div> : <div className="overflow-x-auto"><table className="data-table store-cards"><thead><tr><th>Data</th><th>Movimento</th><th>Valor</th><th>Saldo depois</th></tr></thead><tbody>{(ledger.data ?? []).map(row => <tr key={row.id}><td data-label="Data">{formatDateTime(row.created_at)}</td><td data-label="Movimento">{CREDIT_LEDGER_KINDS[row.kind] ?? row.kind}{row.reason && <small>{row.reason}</small>}</td><td data-label="Valor" className="font-bold">{formatCents(Number(row.amount_cents))}</td><td data-label="Saldo depois">{formatCents(Number(row.balance_after_cents))}</td></tr>)}</tbody></table></div>}<ListPagination page={ledgerPage} count={ledger.count ?? 0} pageSize={pageSize} href={next => `${bureauHistoryHref({ ...current, ledgerPage: next })}#extrato`} label="Páginas do extrato" /></>}
    </section>
  </div>;
}
