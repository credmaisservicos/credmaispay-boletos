import Link from "next/link";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { selectByIds } from "@/lib/queries/batch";
import { AUDIT_EVENT_LABELS, formatDateTime } from "@/lib/ui/labels";

const PAGE = 50;

/** Store activity log (the store's own audit events): changes, payments, payouts, team. */
// Subject filters by event type prefix (PostgREST "like" with * wildcard).
const SUBJECTS: Record<string, { label: string; prefixes: string[] }> = {
  pedidos: { label: "Solicitações", prefixes: ["application", "document", "pre_application"] },
  vendas: { label: "Vendas e contratos", prefixes: ["sale", "contract", "agreement", "delivery"] },
  dinheiro: { label: "Pagamentos e repasses", prefixes: ["installment", "payout", "fee", "entry", "payment"] },
  loja: { label: "Loja e equipe", prefixes: ["store", "staff", "member", "sessions"] },
};

export default async function StoreHistoryPage({ searchParams }: { searchParams: Promise<{ pagina?: string; assunto?: string }> }) {
  const { client, storeId } = await requireStore();
  const params = await searchParams;
  const page = Math.max(1, Math.min(200, Number(params.pagina) || 1));
  const subject = params.assunto && SUBJECTS[params.assunto] ? params.assunto : "";
  const { data, error, count } = await client.from("audit_events").select("id, application_id, event_type, created_at", { count: "exact" })
    .eq("store_id", storeId).neq("event_type", "document.accessed")
    .or(subject ? SUBJECTS[subject].prefixes.map((prefix) => `event_type.like.${prefix}.*`).join(",") : "event_type.neq.__none__")
    .order("created_at", { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1);
  const { data: apps } = await selectByIds<{ id: string; protocol: string }>(client, "applications", "id, protocol", (data ?? []).flatMap((row) => row.application_id ? [row.application_id] : []));
  const protocol = new Map(apps.map((row) => [row.id, row.protocol]));
  const pages = Math.max(1, Math.ceil((count ?? 0) / PAGE));
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Histórico da loja</h1><p>Tudo o que aconteceu na loja: solicitações, vendas, pagamentos, repasses, dados e equipe.</p></div></div>
    <FilterChips active={subject || "todos"} items={[{ key: "todos", label: "Tudo", href: "/loja/historico" }, ...Object.entries(SUBJECTS).map(([key, item]) => ({ key, label: item.label, href: `/loja/historico?assunto=${key}` }))]} />
    <section className="panel">
      <div className="panel-header"><div><h2>Atividade</h2><p>{count ?? 0} evento(s) · mais recentes primeiro</p></div></div>
      {error && <ErrorNote>Não foi possível carregar o histórico.</ErrorNote>}
      {!error && (data ?? []).length === 0 && <p className="empty-state">Nenhum evento ainda.</p>}
      <ol className="timeline px-4 pb-4">{(data ?? []).map((event) => <li key={event.id}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><small>{formatDateTime(event.created_at)}</small>{event.application_id && <span><Link className="table-link" href={`/loja/solicitacoes/${event.application_id}`}>{protocol.get(event.application_id) ?? "Solicitação"}</Link></span>}</li>)}</ol>
      {pages > 1 && <nav className="audit-pager" aria-label="Páginas">{page > 1 ? <Link className="button-secondary" href={`/loja/historico?pagina=${page - 1}${subject ? `&assunto=${subject}` : ""}`}>Anterior</Link> : <span />}<span>Página {page} de {pages}</span>{page < pages ? <Link className="button-secondary" href={`/loja/historico?pagina=${page + 1}${subject ? `&assunto=${subject}` : ""}`}>Próxima</Link> : <span />}</nav>}
    </section>
  </div>;
}
