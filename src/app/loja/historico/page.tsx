import Link from "next/link";
import { ErrorNote } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";
import { requireStore } from "@/lib/store/context";
import { storeFilterDay, storeListPage } from "@/lib/store/list-filters";
import { selectByIds } from "@/lib/queries/batch";
import { AUDIT_EVENT_LABELS, formatDateTime } from "@/lib/ui/labels";

const PAGE = 50;
const SUBJECTS: Record<string, { label: string; prefixes: string[] }> = {
  pedidos: { label: "Solicitações", prefixes: ["application", "document", "pre_application"] },
  vendas: { label: "Vendas e contratos", prefixes: ["sale", "contract", "agreement", "delivery"] },
  dinheiro: { label: "Pagamentos e repasses", prefixes: ["installment", "payout", "fee", "entry", "payment"] },
  loja: { label: "Loja e equipe", prefixes: ["store", "staff", "member", "sessions"] },
};
type Params = { pagina?: string; assunto?: string; de?: string; ate?: string };
export default async function StoreHistoryPage({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, storeId, membership } = await requireStore();
  const params = await searchParams, subject = Object.hasOwn(SUBJECTS, params.assunto ?? "") ? params.assunto! : "";
  const from = storeFilterDay(params.de), to = storeFilterDay(params.ate), invalid = Boolean(from && to && from > to);
  const until = to ? new Date(new Date(`${to}T00:00:00-03:00`).getTime() + 86_400_000).toISOString() : "";
  let page = storeListPage(params.pagina);
  const load = (at: number) => {
    let query = client.from("audit_events").select("id, application_id, actor_id, event_type, created_at", { count: "exact" }).eq("store_id", storeId).neq("event_type", "document.accessed");
    if (subject) query = query.or(SUBJECTS[subject].prefixes.map(prefix => `event_type.like.${prefix}.*`).join(","));
    if (from) query = query.gte("created_at", `${from}T00:00:00-03:00`);
    if (until) query = query.lt("created_at", until);
    return query.order("created_at", { ascending: false }).order("id", { ascending: false }).range((at - 1) * PAGE, at * PAGE - 1);
  };
  let list = invalid ? { data: [], error: null, count: 0 } : await load(page);
  if (!invalid && page > 1 && (list.error?.code === "PGRST103" || (!list.error && page > Math.max(1, Math.ceil((list.count ?? 0) / PAGE))))) { page = list.error ? 1 : Math.max(1, Math.ceil((list.count ?? 0) / PAGE)); list = await load(page); }
  const { data: apps, error: appsError } = await selectByIds<{ id: string; protocol: string }>(client, "applications", "id, protocol", (list.data ?? []).flatMap(row => row.application_id ? [row.application_id] : []), "id", { store_id: storeId });
  // Same rule as the other store pages: only the store admin can list member e-mails.
  const { data: members } = membership.role === "store_admin" ? await client.rpc("store_member_emails", { p_store_id: storeId }) : { data: [] };
  const emailOf = new Map(((members ?? []) as { user_id: string; email: string }[]).map(row => [row.user_id, row.email]));
  const protocol = new Map(apps.map(row => [row.id, row.protocol]));
  const href = (next: number) => `/loja/historico?${new URLSearchParams({ assunto: subject, de: from, ate: to, pagina: String(next) })}`;
  return <div className="page-content store-list-page store-complete store-activity">
    <div className="page-heading"><div><p className="eyebrow">Mais</p><h1>Registro de atividades</h1><p>Atividades da sua loja, com datas no horário de Brasília. A abertura de documentos não aparece nesta lista.</p></div><Link className="button-secondary" href="/loja/suporte#novo">Pedir ajuda</Link></div>
    <section className="panel"><form method="get" className="store-filter-grid complete-filters"><label className="store-filter-field">Assunto<select name="assunto" defaultValue={subject}><option value="">Todos os assuntos</option>{Object.entries(SUBJECTS).map(([key, item]) => <option key={key} value={key}>{item.label}</option>)}</select></label><label className="store-filter-field">De<input type="date" name="de" defaultValue={from} /></label><label className="store-filter-field">Até<input type="date" name="ate" defaultValue={to} /></label><div className="inline-actions"><button className="button-secondary" type="submit">Aplicar filtros</button>{(subject || from || to) && <Link className="button-secondary" href="/loja/historico">Limpar filtros</Link>}</div></form>{!invalid && !list.error && <p className="store-result-summary" role="status">{list.count ?? 0} evento(s) neste filtro · mais recentes primeiro.</p>}</section>
    {invalid && <p className="form-error" role="alert">A data inicial está depois da final. Corrija o intervalo para consultar o histórico.</p>}
    {appsError && <ErrorNote retry>Alguns protocolos não puderam ser consultados. Os eventos continuam disponíveis.</ErrorNote>}
    <section className="panel"><div className="panel-header"><h2>Atividade</h2></div>{list.error ? <ErrorNote retry>Não foi possível carregar o histórico.</ErrorNote> : !invalid && <>{!(list.data ?? []).length && <p className="empty-state">{subject || from || to ? "Nenhum evento corresponde aos filtros." : "Nenhum evento registrado ainda."}</p>}<ol className="timeline complete-timeline">{(list.data ?? []).map(event => <li key={event.id}><strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong><time dateTime={event.created_at}>{formatDateTime(event.created_at)}</time>{event.actor_id && emailOf.get(event.actor_id) && <small>Por {emailOf.get(event.actor_id)}</small>}{event.application_id && <Link className="button-secondary" href={`/loja/solicitacoes/${event.application_id}`}>Abrir {protocol.get(event.application_id) ?? "solicitação"}</Link>}</li>)}</ol><ListPagination page={page} count={list.count ?? 0} pageSize={PAGE} href={href} label="Páginas de atividade" /></>}</section>
  </div>;
}
