import Link from "next/link";
import { Check, CheckCheck } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markAllNotificationsRead } from "@/app/actions/notifications";
import { ErrorNote } from "@/components/ui";
import { PageHeader } from "@/components/chronicle/page-header";
import { formatDateTime, todayInBrazil } from "@/lib/ui/labels";
import { NOTIFICATION_TYPES, notificationTypeFilter, notificationHref, notificationText, type NotificationItem } from "@/lib/ui/notifications";
import { ActionMenu } from "@/components/action-menu";
import { NotificationSelection } from "@/components/notification-selection";
import { manageNotifications } from "@/app/actions/personal-organization";
import { ListPagination } from "@/components/list-pagination";
import { PendingSubmit } from "@/components/pending-submit";
import { storeListPage } from "@/lib/store/list-filters";

/** Full notifications page for either panel (the caller already checked the role). */
export async function NotificationList({ client, area, onlyUnread = false, archived = false, updated = false, failed = false, groupByDay = false, page: pageParam, type: typeParam }: { client: SupabaseClient; area: "operator" | "store"; onlyUnread?: boolean; archived?: boolean; updated?: boolean; failed?: boolean; groupByDay?: boolean; page?: string; type?: string }) {
  const pageSize = 50;
  const type = notificationTypeFilter(typeParam);
  let page = storeListPage(pageParam);
  const load = (at: number) => {
    let query = client.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at", { count: "exact" })
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (onlyUnread) query = query.is("read_at", null);
    if (type) query = query.in("event_type", [...type.events]);
    query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
    return query.range((at - 1) * pageSize, at * pageSize - 1);
  };
  const [initialResult, unreadResult] = await Promise.all([load(page), client.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null).is("archived_at", null)]);
  let result = initialResult;
  if (page > 1 && (result.error?.code === "PGRST103" || (!result.error && page > Math.max(1, Math.ceil((result.count ?? 0) / pageSize))))) {
    page = result.error ? 1 : Math.max(1, Math.ceil((result.count ?? 0) / pageSize));
    result = await load(page);
  }
  const { data, error, count } = result;
  const base = area === "operator" ? "/operador/notificacoes" : "/loja/notificacoes";
  const items = (data ?? []) as NotificationItem[];
  const unread = unreadResult.error ? null : unreadResult.count;
  const filter = archived ? "arquivadas" : onlyUnread ? "nao-lidas" : "";
  const batchId = "notifications-batch";
  const href = (nextPage: number, nextFilter = filter) => {
    const params = new URLSearchParams(nextFilter ? { filtro: nextFilter } : {});
    if (type) params.set("tipo", type.key);
    if (nextPage > 1) params.set("pagina", String(nextPage));
    return `${base}${params.size ? `?${params}` : ""}`;
  };
  // Optional day headings (store inbox); the operator list keeps its flat layout.
  const dayKey = (value: string) => new Date(value).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const dayLabel = (value: string) => {
    const key = dayKey(value);
    const today = todayInBrazil();
    if (key === today) return "Hoje";
    if (key === new Date(new Date(`${today}T12:00:00Z`).getTime() - 86400000).toISOString().slice(0, 10)) return "Ontem";
    return new Date(value).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: "America/Sao_Paulo" });
  };
  const folder = archived ? "Arquivadas" : onlyUnread ? "Não lidas" : "Ativas";
  const store = area === "store";
  const markAll = unread !== null && unread > 0 && <form action={markAllNotificationsRead} className={store ? "notifications-mark-all" : undefined}>
    <input type="hidden" name="filtro" value={filter} /><input type="hidden" name="tipo" value={type?.key ?? ""} /><input type="hidden" name="pagina" value={page} />
    <PendingSubmit className={store ? "chronicle-button" : "button-secondary"} pendingLabel="Marcando…"><CheckCheck size={14} aria-hidden="true" /> Ler todas as ativas ({unread})</PendingSubmit>
    <p className={store ? "screen-reader-only" : "form-microcopy"}>Inclui todos os tipos e páginas. Arquivadas não são alteradas.</p>
  </form>;
  return <div className={store ? "chronicle-page chronicle-queue notifications-page store-list-page store-notifications" : "page-content notifications-page"}>
    {store ? <PageHeader title="Notificações" description="Acompanhe os avisos da loja e organize o que já foi lido."
      actions={<><Link className="chronicle-button" href="/loja/notificacoes/preferencias">Preferências de aviso</Link>{markAll}</>} />
      : <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Notificações</h1><p>Avisos das movimentações, com as mais recentes primeiro. Até 50 por página.</p></div>{markAll}</div>}
    {error && <ErrorNote retry>Não foi possível carregar as notificações.</ErrorNote>}
    {unreadResult.error && <ErrorNote retry>A contagem de não lidas está indisponível.</ErrorNote>}
    {failed && <p className="record-action-feedback" role="alert">Selecione pelo menos uma notificação e tente novamente. Nenhuma alteração foi confirmada.</p>}
    {updated && <p className="record-action-feedback" role="status">Notificações atualizadas.</p>}
    <section className={store ? "chronicle-widget notifications-inbox" : "panel"}>
      <nav className={store ? "notifications-folders" : "chip-row pt-4"} aria-label="Pasta das notificações"><Link className="filter-chip" href={href(1, "")} aria-current={!onlyUnread && !archived ? "true" : undefined}>Ativas</Link><Link className="filter-chip" href={href(1, "nao-lidas")} aria-current={onlyUnread ? "true" : undefined}>Não lidas</Link><Link className="filter-chip" href={href(1, "arquivadas")} aria-current={archived ? "true" : undefined}>Arquivadas</Link></nav>
      <form method="get" className={store ? "notifications-filter" : "search-form"}>{filter && <input type="hidden" name="filtro" value={filter} />}<label className={store ? "store-filter-field" : undefined} htmlFor="notification-type">Tipo de aviso<select id="notification-type" name="tipo" defaultValue={type?.key ?? ""}><option value="">Todos os tipos</option>{NOTIFICATION_TYPES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label><button className={store ? "chronicle-button" : "button-secondary"} type="submit">Filtrar</button></form>
      {!error && <p className="store-result-summary">{count ? `${folder}: ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, count)} de ${count}${unread ? ` · ${unread} não lida(s) nas ativas` : ""}` : archived ? "Nenhuma notificação arquivada." : onlyUnread ? "Nenhuma notificação não lida nas ativas." : "Nenhuma notificação ativa."}</p>}
      {!error && items.length === 0 && filter && <p className="empty-state"><Link className="button-secondary" href={href(1, "")}>Ver notificações ativas</Link></p>}
      {!error && items.length > 0 && <div className="notification-batch"><NotificationSelection formId={batchId} /><ActionMenu label="Organizar seleção" title="Ações das notificações selecionadas"><form id={batchId} action={manageNotifications} className="decision-form"><input type="hidden" name="filtro" value={filter} /><input type="hidden" name="tipo" value={type?.key ?? ""} /><input type="hidden" name="pagina" value={page} /><PendingSubmit className="button-secondary" name="operation" value="read">Marcar seleção como lida</PendingSubmit><PendingSubmit className="button-secondary" name="operation" value="unread">Marcar seleção como não lida</PendingSubmit><PendingSubmit className="button-secondary" name="operation" value={archived ? "restore" : "archive"}>{archived ? "Restaurar seleção" : "Arquivar seleção"}</PendingSubmit><p className="form-microcopy">A seleção vale apenas nesta página e preserva o histórico financeiro.</p></form></ActionMenu></div>}
      <ul className={store ? "notification-entries" : "action-list"}>{items.flatMap((item, index) => [groupByDay && (index === 0 || dayKey(items[index - 1].created_at) !== dayKey(item.created_at)) ? <li key={`day-${item.id}`} className="notification-day" role="presentation"><h2>{dayLabel(item.created_at)}</h2></li> : null, <li key={item.id} className={store ? `notification-row${item.read_at ? "" : " is-unread"}` : `action-item ${item.read_at ? "is-expired" : "is-info"}`}>
        <label className="cancel-confirm"><input type="checkbox" name="ids" value={item.id} form={batchId} /><span className="screen-reader-only">Selecionar {notificationText(item, area)}</span></label>
        <div className="min-w-0 notification-copy"><Link href={notificationHref(item, area)} className="notification-title">{notificationText(item, area)}</Link><small>{formatDateTime(item.created_at)} · {item.read_at ? "Lida" : "Não lida"}</small></div>
        {area === "store" && !item.read_at && !archived && <form action={manageNotifications} className="notification-quick"><input type="hidden" name="ids" value={item.id} /><input type="hidden" name="filtro" value={filter} /><input type="hidden" name="tipo" value={type?.key ?? ""} /><input type="hidden" name="pagina" value={page} /><PendingSubmit className="button-secondary" name="operation" value="read" pendingLabel="…" aria-label={`Marcar como lida: ${notificationText(item, area)}`}><Check size={14} aria-hidden="true" /> Lida</PendingSubmit></form>}
        <ActionMenu title="Organizar notificação"><form action={manageNotifications} className="decision-form"><input type="hidden" name="ids" value={item.id} /><input type="hidden" name="filtro" value={filter} /><input type="hidden" name="tipo" value={type?.key ?? ""} /><input type="hidden" name="pagina" value={page} />{(area === "operator" || item.read_at || archived) && <PendingSubmit className="button-secondary" name="operation" value={item.read_at ? "unread" : "read"}>{item.read_at ? "Marcar como não lida" : "Marcar como lida"}</PendingSubmit>}<PendingSubmit className="button-secondary" name="operation" value={archived ? "restore" : "archive"}>{archived ? "Restaurar notificação" : "Arquivar notificação"}</PendingSubmit></form></ActionMenu>
      </li>])}</ul>
      {!error && <ListPagination page={page} count={count ?? 0} pageSize={pageSize} href={href} label="Páginas das notificações" />}
    </section>
  </div>;
}
