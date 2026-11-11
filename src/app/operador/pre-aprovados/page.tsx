import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { revokePreapproval } from "@/app/actions/preapprovals";
import { ConfirmAction } from "@/components/confirm-action";
import { OpenCpfForm } from "@/components/operator/open-cpf-form";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

const PAGE_SIZE = 50;
const FILTERS = { active: "Em vigor", expiring: "Vencem em 7 dias", history: "Vencidas e revogadas" } as const;
type Filter = keyof typeof FILTERS;
type Row = { id: string; cpf: string; full_name: string | null; amount_cents: number; max_installments: number | null; valid_until: string; note: string | null; created_at: string; revoked_at: string | null; total_count: number };

/** Pre-approved offers per CPF. An offer shown to stores and customers; every purchase still goes to human analysis. */
export default async function PreapprovalsPage({ searchParams }: { searchParams: Promise<{ q?: string; filtro?: string; pagina?: string; preaprovado?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const q = queryText(params.q, 80);
  const filter: Filter = typeof params.filtro === "string" && Object.hasOwn(FILTERS, params.filtro) ? params.filtro as Filter : "active";
  const page = Math.max(1, Math.min(500, Number.parseInt(params.pagina ?? "1", 10) || 1));
  const { data, error } = await client.rpc("operator_preapproval_list", { p_query: q, p_filter: filter, p_page: page, p_page_size: PAGE_SIZE });
  const rows = (data ?? []) as Row[];
  const total = Number(rows[0]?.total_count ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const today = todayInBrazil();
  const href = (next: { filtro?: Filter; pagina?: number }) => {
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    const target = next.filtro ?? filter;
    if (target !== "active") search.set("filtro", target);
    if (next.pagina && next.pagina > 1) search.set("pagina", String(next.pagina));
    const text = search.toString();
    return `/operador/pre-aprovados${text ? `?${text}` : ""}`;
  };
  const self = href({ pagina: page });
  // Offers in force for the summary (any page or filter): small table, read whole.
  const { data: offerRows } = await client.from("cpf_preapprovals").select("amount_cents, valid_until").is("revoked_at", null).gte("valid_until", today).limit(5000);
  const activeOffers = (offerRows ?? []) as { amount_cents: number; valid_until: string }[];
  const weekLimit = new Date(Date.parse(`${today}T12:00:00-03:00`) + 7 * 86_400_000).toISOString().slice(0, 10);
  const expiringSoon = activeOffers.filter((row) => row.valid_until <= weekLimit).length;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Análise de crédito</p><h1>Crédito pré-aprovado</h1><p>Ofertas concedidas pela equipe de crédito. A loja e o app do cliente mostram o valor; nada é aprovado sozinho e cada compra passa pela análise normal. Para conceder, abra a ficha do CPF.</p></div></div>
    {params.preaprovado === "revogado" && <div className="info-banner" role="status">Pré-aprovação revogada.</div>}
    {params.erro === "preaprovado" && <div className="form-error" role="alert">Não foi possível revogar. Atualize a página.</div>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    <div className="money-hero">
      <div><small>Crédito oferecido em vigor</small><strong>{formatCents(activeOffers.reduce((sum, row) => sum + Number(row.amount_cents), 0))}</strong></div>
      <dl className="money-hero-facts"><div><dt>Ofertas em vigor</dt><dd>{activeOffers.length}</dd></div><div className={expiringSoon ? "is-hot" : undefined}><dt>Vencem em 7 dias</dt><dd>{expiringSoon}</dd></div><div><dt>Maior oferta</dt><dd>{formatCents(Math.max(0, ...activeOffers.map((row) => Number(row.amount_cents))))}</dd></div></dl>
      <div className="money-hero-action"><small>Conceder a um CPF</small><OpenCpfForm /></div>
    </div>
    <div className="offer-toolbar">
      <nav className="chip-row" aria-label="Filtros">{(Object.keys(FILTERS) as Filter[]).map((key) => <Link key={key} className="filter-chip" href={href({ filtro: key })} aria-current={key === filter ? "true" : undefined}>{FILTERS[key]}</Link>)}</nav>
      <form method="get" className="search-form" role="search">
        {filter !== "active" && <input type="hidden" name="filtro" value={filter} />}
        <label className="screen-reader-only" htmlFor="preapproval-search">Buscar por nome ou CPF</label>
        <input id="preapproval-search" name="q" defaultValue={q} placeholder="Buscar por nome ou CPF" />
        <button className="button-secondary" type="submit">Buscar</button>
      </form>
    </div>
    <p className="desk-count">{total} pré-aprovação(ões) · página {page} de {totalPages}</p>
    {!error && rows.length === 0 ? <div className="queue-empty"><strong>Nenhuma pré-aprovação{q ? " para esta busca" : " aqui"}</strong><span>Para oferecer crédito, informe o CPF no quadro acima, abra a ficha e conceda a oferta.</span></div>
      : <ul className="offer-grid">{rows.map((row) => {
        const active = !row.revoked_at && row.valid_until >= today;
        const span = Math.max(1, (Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(row.created_at)) / 86_400_000);
        const left = Math.max(0, Math.ceil((Date.parse(`${row.valid_until}T23:59:59-03:00`) - Date.parse(`${today}T12:00:00-03:00`)) / 86_400_000));
        return <li key={row.id} className={`offer-card${active ? "" : " is-off"}${active && left <= 7 ? " is-soon" : ""}`}>
          <div className="offer-card-top"><span className="offer-tag">{row.revoked_at ? "Revogada" : active ? (left <= 7 ? `Vence em ${left} dia(s)` : "Em vigor") : "Vencida"}</span><small>desde {formatDay(row.created_at.slice(0, 10))}</small></div>
          <strong className="offer-amount">{formatCents(Number(row.amount_cents))}</strong>
          <span className="offer-terms">{row.max_installments ? `em até ${row.max_installments}x` : "parcelas pela regra da loja"}</span>
          <Link className="row-title" href={`/operador/cpf/${row.cpf}#pre-aprovado`}>{row.full_name ?? "CPF sem cadastro"}</Link>
          <small className="text-muted">CPF {formatCpf(row.cpf)}{row.note ? ` · ${row.note}` : ""}</small>
          <span className="offer-validity" role="img" aria-label={active ? `${left} dia(s) de validade` : "Fora da validade"}><i style={{ width: `${active ? Math.min(100, left / span * 100) : 0}%` }} /></span>
          <small className="text-muted">{row.revoked_at ? `Revogada em ${formatDateTime(row.revoked_at)}` : `Válida até ${formatDay(row.valid_until)}`}</small>
          {canCredit && active && <ConfirmAction action={revokePreapproval} hidden={{ id: row.id, return_to: self }} label="Revogar" warning="A loja e o cliente deixam de ver a oferta." confirmLabel="Confirmo a revogação" />}
        </li>;
      })}</ul>}
    <ListPagination page={page} count={total} pageSize={PAGE_SIZE} href={(n) => href({ pagina: n })} label="Paginação" />
  </div>;
}
