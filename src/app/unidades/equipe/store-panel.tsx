import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { RetryButton } from "@/components/retry-button";
import { UnitSelectButton, type UnitDestination } from "@/components/store/unit-select-button";
import { networkPendingDetail, networkPendingKind } from "@/lib/store/network-pending.mjs";
import { AUDIT_EVENT_LABELS, formatCents, formatDateTime } from "@/lib/ui/labels";

export type MonthRow = { store_id: string; sales_cents: number; sales_count: number; applications_waiting: number; advances_open_cents: number };
type PendingItem = { store_id: string; kind: string; id: string; detail_id: string; reference: string | null; since: string | null; amount_cents: string | null; extra: number | null };
export type Pending = { today: string; counts: { store_id: string; kind: string; count: number; cents: string }[]; items: PendingItem[] };
type Activity = { id: string; event_type: string; created_at: string; actor_id: string | null; actor_name: string | null; protocol: string | null };

export function StoreNumbers({ month, pending }: { month: MonthRow | undefined; pending: number | null }) {
  return <dl className="nt-numbers">
    <div><dt>Vendas no mês</dt><dd>{month ? formatCents(Number(month.sales_cents)) : "—"}</dd><dd>{month ? `${Number(month.sales_count)} venda(s)` : "Indisponível"}</dd></div>
    <div><dt>Na análise</dt><dd>{month ? Number(month.applications_waiting) : "—"}</dd><dd>aguardando a CredMaisPay</dd></div>
    <div><dt>Pendências de hoje</dt><dd>{pending ?? "—"}</dd><dd>{pending === null ? "Indisponível" : pending ? "precisam de ação" : "tudo em dia"}</dd></div>
    <div><dt>Antecipação a receber</dt><dd>{month ? formatCents(Number(month.advances_open_cents)) : "—"}</dd><dd>em aberto</dd></div>
  </dl>;
}

/** What is stuck in the chosen store, each item with the action that opens it inside that store. */
export function StorePending({ pending, failed, storeId }: { pending: Pending | null; failed: boolean; storeId: string }) {
  const items = (pending?.items ?? []).filter((item) => item.store_id === storeId && networkPendingKind(item.kind));
  const total = (pending?.counts ?? []).filter((row) => row.store_id === storeId).reduce((sum, row) => sum + Number(row.count), 0);
  return <section className="units-panel" aria-labelledby="pending-title"><h2 id="pending-title">O que resolver nesta loja</h2>
    {failed || !pending ? <p className="panel-error" role="alert">Não foi possível carregar as pendências. <RetryButton /></p>
      : items.length === 0 ? <p>Nenhuma pendência agora.</p>
      : <ul className="units-list">{items.slice(0, 8).map((item) => {
        const meta = networkPendingKind(item.kind)!;
        return <li key={`${item.kind}:${item.id}`}>
          <div><strong>{meta.label}</strong><p>{[item.reference, Number(item.amount_cents) > 0 ? formatCents(Number(item.amount_cents)) : "", networkPendingDetail(item, pending.today)].filter(Boolean).join(" · ")}</p></div>
          <UnitSelectButton unitId={item.store_id} destination={meta.destination as UnitDestination} recordId={item.detail_id} className="button-secondary">{meta.action}</UnitSelectButton>
        </li>;
      })}</ul>}
    {total > 8 && <p><Link className="table-link" href={`/unidades/pendencias?unidade=${storeId}`}>Ver as {total} pendências</Link></p>}
  </section>;
}

/** Who did what in the chosen store. The database hides details and the opening of private documents. */
export async function StoreActivity({ client, storeId, person, page, href, limit = 30 }: {
  client: SupabaseClient; storeId: string; person?: { id: string; name: string } | null; page: number; href: (next: { page?: number; person?: string }) => string; limit?: number;
}) {
  const { data, error } = await client.rpc("network_activity", { p_store: storeId, p_user: person?.id ?? null, p_offset: (page - 1) * limit });
  const rows = (data ?? []) as Activity[], short = limit < 30;
  return <section className="units-panel" aria-labelledby="activity-title"><h2 id="activity-title">{short ? "Últimas atividades" : "Atividades desta loja"}</h2>
    {!short && <p>Quem fez o quê, do mais recente para o mais antigo.</p>}
    {person && <p>Mostrando só <strong>{person.name}</strong>. <Link className="table-link" href={href({ person: "" })}>Ver todas as pessoas</Link></p>}
    {error ? <p className="panel-error" role="alert">Não foi possível carregar as atividades. <RetryButton /></p>
      : rows.length === 0 ? <p>Nenhuma atividade {page > 1 ? "nesta página" : "registrada"}.</p>
      : <ul className="units-list">{rows.slice(0, limit).map((row) => <li key={row.id}>
        <div><strong>{AUDIT_EVENT_LABELS[row.event_type] ?? "Outra ação registrada"}</strong>
          <p>{row.actor_name ?? "Sistema"}{row.protocol ? ` · ${row.protocol}` : ""}</p></div>
        <time dateTime={row.created_at}>{formatDateTime(row.created_at)}</time>
      </li>)}</ul>}
    {short ? !error && rows.length > 0 && <p><Link className="table-link" href={href({})}>Ver todas as atividades</Link></p>
      : (page > 1 || rows.length > limit) && <nav className="audit-pager" aria-label="Páginas das atividades">
        <div>{page > 1 && <Link className="button-secondary" href={href({ page: page - 1 })}>Mais recentes</Link>}</div>
        <span>Página {page}</span>
        <div>{rows.length > limit && <Link className="button-secondary" href={href({ page: page + 1 })}>Mais antigas</Link>}</div>
      </nav>}
  </section>;
}
