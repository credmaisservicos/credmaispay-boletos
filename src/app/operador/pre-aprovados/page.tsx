import { queryText } from "@/lib/ui/search-params.mjs";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { revokePreapproval } from "@/app/actions/preapprovals";
import { ConfirmAction } from "@/components/confirm-action";
import { OpenCpfForm } from "@/components/operator/open-cpf-form";
import { ErrorNote } from "@/components/ui";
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

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Análise de crédito</p><h1>Crédito pré-aprovado</h1><p>Ofertas concedidas pela equipe de crédito. A loja e o app do cliente mostram o valor; nada é aprovado sozinho e cada compra passa pela análise normal. Para conceder, abra a ficha do CPF.</p></div></div>
    {params.preaprovado === "revogado" && <div className="info-banner" role="status">Pré-aprovação revogada.</div>}
    {params.erro === "preaprovado" && <div className="form-error" role="alert">Não foi possível revogar. Atualize a página.</div>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}
    <section className="panel">
      <div className="panel-header"><div><h2>Conceder a um CPF</h2><p>Informe o CPF para abrir a ficha e conceder a oferta.</p></div></div>
      <OpenCpfForm />
    </section>
    <section className="panel">
      <div className="panel-header"><div><h2>{FILTERS[filter]}</h2><p>{total} pré-aprovação(ões) · página {page} de {totalPages}</p></div></div>
      <form method="get" className="search-form pt-4" role="search">
        {filter !== "active" && <input type="hidden" name="filtro" value={filter} />}
        <label className="screen-reader-only" htmlFor="preapproval-search">Buscar por nome ou CPF</label>
        <input id="preapproval-search" name="q" defaultValue={q} placeholder="Buscar por nome ou CPF" />
        <button className="button-secondary" type="submit">Buscar</button>
      </form>
      <nav className="chip-row" aria-label="Filtros">{(Object.keys(FILTERS) as Filter[]).map((key) => <Link key={key} className="filter-chip" href={href({ filtro: key })} aria-current={key === filter ? "true" : undefined}>{FILTERS[key]}</Link>)}</nav>
      {!error && rows.length === 0 && <p className="empty-state">Nenhuma pré-aprovação{q ? " para esta busca" : ""}.</p>}
      <ul className="action-list">{rows.map((row) => {
        const active = !row.revoked_at && row.valid_until >= today;
        return <li key={row.id} className="action-item">
          <div className="min-w-0">
            <Link className="row-title" href={`/operador/cpf/${row.cpf}#pre-aprovado`}>{row.full_name ?? "CPF sem cadastro"} · {formatCpf(row.cpf)}</Link>
            <small>Até {formatCents(Number(row.amount_cents))}{row.max_installments ? ` em até ${row.max_installments}x` : ""} · {row.revoked_at ? `revogada em ${formatDateTime(row.revoked_at)}` : `válida até ${formatDay(row.valid_until)}`}{row.note ? ` · ${row.note}` : ""}</small>
            <small>Concedida em {formatDateTime(row.created_at)}</small>
          </div>
          {canCredit && active && <ConfirmAction action={revokePreapproval} hidden={{ id: row.id, return_to: self }} label="Revogar" warning="A loja e o cliente deixam de ver a oferta." confirmLabel="Confirmo a revogação" />}
        </li>;
      })}</ul>
      {totalPages > 1 && <nav className="audit-pager" aria-label="Paginação">
        {page > 1 ? <Link href={href({ pagina: page - 1 })} className="button-secondary"><ChevronLeft size={14} /> Anterior</Link> : <span />}
        <span className="text-muted">Página {page} de {totalPages}</span>
        {page < totalPages ? <Link href={href({ pagina: page + 1 })} className="button-secondary">Próxima <ChevronRight size={14} /></Link> : <span />}
      </nav>}
    </section>
  </div>;
}
