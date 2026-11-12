import Link from "next/link";
import { Archive, CheckCheck, MailOpen, Undo2 } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markAllNotificationsRead } from "@/app/actions/notifications";
import { manageNotifications } from "@/app/actions/personal-organization";
import { ListPagination } from "@/components/list-pagination";
import { CountUp } from "@/components/operator/count-up";
import { NotificationSelection } from "@/components/notification-selection";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { groupByDay } from "@/lib/operator/system-module";
import { storeListPage } from "@/lib/store/list-filters";
import { formatDay } from "@/lib/ui/labels";
import { NOTIFICATION_TYPES, notificationHref, notificationText, notificationTypeFilter, type NotificationItem } from "@/lib/ui/notifications";

const PAGE_SIZE = 50;
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Operator notification inbox: grouped by day, with batch read, unread and archive. The caller already checked the role. */
export async function OperatorNotificationInbox({ client, onlyUnread, archived, updated, failed, page: pageParam, type: typeParam }: { client: SupabaseClient; onlyUnread: boolean; archived: boolean; updated: boolean; failed: boolean; page?: string; type?: string }) {
  const type = notificationTypeFilter(typeParam);
  let page = storeListPage(pageParam);
  const load = (at: number) => {
    let query = client.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at", { count: "exact" })
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (onlyUnread) query = query.is("read_at", null);
    if (type) query = query.in("event_type", [...type.events]);
    query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
    return query.range((at - 1) * PAGE_SIZE, at * PAGE_SIZE - 1);
  };
  const [initialResult, unreadResult] = await Promise.all([load(page), client.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null).is("archived_at", null)]);
  let result = initialResult;
  if (page > 1 && (result.error?.code === "PGRST103" || (!result.error && page > Math.max(1, Math.ceil((result.count ?? 0) / PAGE_SIZE))))) {
    page = result.error ? 1 : Math.max(1, Math.ceil((result.count ?? 0) / PAGE_SIZE));
    result = await load(page);
  }
  const { data, error, count } = result;
  const items = (data ?? []) as NotificationItem[];
  const unread = unreadResult.error ? null : unreadResult.count ?? 0;
  const filter = archived ? "arquivadas" : onlyUnread ? "nao-lidas" : "";
  const batchId = "notifications-batch";
  const href = (nextPage: number, nextFilter = filter) => {
    const params = new URLSearchParams(nextFilter ? { filtro: nextFilter } : {});
    if (type) params.set("tipo", type.key);
    if (nextPage > 1) params.set("pagina", String(nextPage));
    return `/operador/notificacoes${params.size ? `?${params}` : ""}`;
  };
  const hidden = <><input type="hidden" name="filtro" value={filter} /><input type="hidden" name="tipo" value={type?.key ?? ""} /><input type="hidden" name="pagina" value={page} /></>;
  const days = groupByDay(items, (item) => item.created_at);

  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Painel do operador</p><h1>Notificações</h1></div>
      <div className="ob-acts">
        <div className="nt-unread"><strong className="ob-big"><CountUp value={unread ?? 0} /></strong><span className="ob-label">não lida(s)</span></div>
        {unread !== null && unread > 0 && <form action={markAllNotificationsRead}>{hidden}<PendingSubmit className="ob-btn is-dark" pendingLabel="Marcando…"><span className="ob-btn-icon"><CheckCheck size={14} aria-hidden="true" /></span>Marcar todas como lidas</PendingSubmit></form>}
      </div></header>
    <p className="ob-quiet">Avisos das movimentações, com as mais recentes primeiro. Até 50 por página. “Marcar todas” vale para todas as ativas, de todos os tipos e páginas; arquivadas não mudam.</p>
    {error && <ErrorNote retry>Não foi possível carregar as notificações.</ErrorNote>}
    {unreadResult.error && <ErrorNote retry>A contagem de não lidas está indisponível.</ErrorNote>}
    {failed && <p className="record-action-feedback" role="alert">Selecione pelo menos uma notificação e tente novamente. Nenhuma alteração foi confirmada.</p>}
    {updated && <p className="record-action-feedback" role="status">Notificações atualizadas.</p>}
    <section className="ob-card" aria-labelledby="nt-list">
      <div className="ob-head nt-head"><h2 id="nt-list">{archived ? "Arquivadas" : onlyUnread ? "Não lidas" : "Ativas"}</h2>
        <nav className="ob-chips" aria-label="Pasta das notificações">
          <Link className="ob-chip" href={href(1, "")} aria-current={!onlyUnread && !archived ? "true" : undefined}>Ativas</Link>
          <Link className="ob-chip" href={href(1, "nao-lidas")} aria-current={onlyUnread ? "true" : undefined}>Não lidas</Link>
          <Link className="ob-chip" href={href(1, "arquivadas")} aria-current={archived ? "true" : undefined}>Arquivadas</Link>
        </nav></div>
      <form method="get" className="nt-type">{filter && <input type="hidden" name="filtro" value={filter} />}
        <label htmlFor="notification-type">Tipo de aviso<select id="notification-type" name="tipo" defaultValue={type?.key ?? ""}><option value="">Todos os tipos</option>{NOTIFICATION_TYPES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <button className="button-secondary" type="submit">Filtrar</button></form>
      {!error && <p className="ob-quiet" role="status">{count ? `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, count)} de ${count}` : archived ? "Nenhuma notificação arquivada." : onlyUnread ? "Nenhuma notificação não lida. Você está em dia." : "Nenhuma notificação ativa. Os avisos de solicitações, pagamentos e repasses chegam aqui."}</p>}
      {!error && items.length === 0 && filter && <Link className="button-secondary nt-back" href={href(1, "")}>Ver notificações ativas</Link>}
      {!error && items.length > 0 && <form id={batchId} action={manageNotifications} className="nt-batch" aria-label="Ações em lote">
        {hidden}
        <NotificationSelection formId={batchId} />
        <div className="inline-actions">
          <PendingSubmit className="button-secondary" name="operation" value="read"><MailOpen size={14} aria-hidden="true" /> Marcar como lidas</PendingSubmit>
          <PendingSubmit className="button-secondary" name="operation" value="unread">Marcar como não lidas</PendingSubmit>
          <PendingSubmit className="button-secondary" name="operation" value={archived ? "restore" : "archive"}>{archived ? <><Undo2 size={14} aria-hidden="true" /> Restaurar</> : <><Archive size={14} aria-hidden="true" /> Arquivar</>}</PendingSubmit>
        </div>
        <p className="form-microcopy !m-0">A seleção vale só para esta página e preserva o histórico financeiro.</p>
      </form>}
      {days.map((day) => <div key={day.day} className="nt-day">
        <h3>{formatDay(day.day)}</h3>
        <ul className="ob-list">{day.rows.map((item) => <li key={item.id}><div className={`nt-row${item.read_at ? "" : " is-unread"}`}>
          <label className="nt-check"><input type="checkbox" name="ids" value={item.id} form={batchId} /><span className="screen-reader-only">Selecionar {notificationText(item, "operator")}</span></label>
          <span className="nt-dot" aria-hidden="true" />
          <span className="ob-txt"><Link href={notificationHref(item, "operator")} className="nt-title">{notificationText(item, "operator")}</Link><small>{timeFormat.format(new Date(item.created_at))} · {item.read_at ? "Lida" : "Não lida"}</small></span>
          <form action={manageNotifications}><input type="hidden" name="ids" value={item.id} />{hidden}<PendingSubmit className="ob-chip" name="operation" value={item.read_at ? "unread" : "read"} aria-label={item.read_at ? "Marcar como não lida" : "Marcar como lida"}>{item.read_at ? "Não lida" : "Lida"}</PendingSubmit></form>
        </div></li>)}</ul>
      </div>)}
      {!error && <ListPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={href} label="Páginas das notificações" />}
    </section>
  </div>;
}
