import Link from "next/link";
import { Archive, CheckCheck, MailOpen, Undo2 } from "lucide-react";
import { markAllNotificationsRead } from "@/app/actions/notifications";
import { manageNotifications } from "@/app/actions/personal-organization";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPagination, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { requireOperator } from "@/lib/operator/context";
import { groupByDay } from "@/lib/operator/system-module";
import { storeListPage } from "@/lib/store/list-filters";
import { formatDay } from "@/lib/ui/labels";
import { NOTIFICATION_TYPES, notificationHref, notificationText, notificationTypeFilter, type NotificationItem } from "@/lib/ui/notifications";

const PAGE_SIZE = 50;
const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export default async function OperatorNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tipo?: string; atualizadas?: string; erro?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const onlyUnread = params.filtro === "nao-lidas";
  const archived = params.filtro === "arquivadas";
  const type = notificationTypeFilter(params.tipo);
  let page = storeListPage(params.pagina);
  const load = (at: number) => {
    let query = client.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at", { count: "exact" })
      .order("created_at", { ascending: false }).order("id", { ascending: false });
    if (onlyUnread) query = query.is("read_at", null);
    if (type) query = query.in("event_type", [...type.events]);
    query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
    return query.range((at - 1) * PAGE_SIZE, at * PAGE_SIZE - 1);
  };
  const [firstResult, unreadResult] = await Promise.all([
    load(page),
    client.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null).is("archived_at", null),
  ]);
  let result = firstResult;
  if (page > 1 && (result.error?.code === "PGRST103" || (!result.error && page > Math.max(1, Math.ceil((result.count ?? 0) / PAGE_SIZE))))) {
    page = result.error ? 1 : Math.max(1, Math.ceil((result.count ?? 0) / PAGE_SIZE));
    result = await load(page);
  }
  const { data, error, count } = result;
  const items = (data ?? []) as NotificationItem[];
  const unread = unreadResult.error ? null : unreadResult.count ?? 0;
  const filter = archived ? "arquivadas" : onlyUnread ? "nao-lidas" : "";
  const href = (nextPage: number, nextFilter = filter) => {
    const search = new URLSearchParams(nextFilter ? { filtro: nextFilter } : {});
    if (type) search.set("tipo", type.key);
    if (nextPage > 1) search.set("pagina", String(nextPage));
    return `/operador/notificacoes${search.size ? `?${search}` : ""}`;
  };
  const hidden = <><input type="hidden" name="filtro" value={filter} /><input type="hidden" name="tipo" value={type?.key ?? ""} /><input type="hidden" name="pagina" value={page} /></>;
  const days = groupByDay(items, (item) => item.created_at);
  const listTitle = archived ? "Arquivadas" : onlyUnread ? "Não lidas" : "Ativas";

  return <AdminScreen>
    <AdminHeading title="Notificações" description="Avisos recentes de solicitações, pagamentos e repasses." actions={unread !== null && unread > 0 ? <form action={markAllNotificationsRead}>{hidden}<AdminSubmit pendingLabel="Marcando…"><CheckCheck size={15} /> Marcar todas como lidas</AdminSubmit></form> : undefined} />
    {error && <AdminAlert tone="danger">Não foi possível carregar as notificações. Atualize a página para tentar novamente.</AdminAlert>}
    {unreadResult.error && <AdminAlert tone="warning">A contagem de não lidas está indisponível.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">Selecione pelo menos uma notificação e tente novamente. Nenhuma alteração foi confirmada.</AdminAlert>}
    {params.atualizadas === "1" && <AdminAlert tone="success">Notificações atualizadas.</AdminAlert>}
    <AdminPanel title={`${listTitle}${count ? ` · ${count}` : ""}`}>
      <nav className="a2-filter-tabs" aria-label="Pasta das notificações">
        <Link href={href(1, "")} aria-current={!onlyUnread && !archived ? "page" : undefined}>Ativas</Link>
        <Link href={href(1, "nao-lidas")} aria-current={onlyUnread ? "page" : undefined}>Não lidas{unread ? ` · ${unread}` : ""}</Link>
        <Link href={href(1, "arquivadas")} aria-current={archived ? "page" : undefined}>Arquivadas</Link>
      </nav>
      <form method="get" className="a2-filter-form">
        {filter && <input type="hidden" name="filtro" value={filter} />}
        <label htmlFor="notification-type">Tipo<select id="notification-type" name="tipo" defaultValue={type?.key ?? ""}><option value="">Todos</option>{NOTIFICATION_TYPES.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select></label>
        <button className="a2-button is-secondary" type="submit">Filtrar</button>
      </form>
      {error ? null : items.length === 0 ? <AdminEmpty title={archived ? "Nenhuma notificação arquivada" : onlyUnread ? "Você está em dia" : "Nenhuma notificação ativa"} description={onlyUnread ? "Não há avisos não lidos com este filtro." : "Os avisos de solicitações, pagamentos e repasses aparecem aqui."} action={filter ? <Link href={href(1, "")}>Ver notificações ativas</Link> : undefined} /> : <>
        <form id="notifications-batch" action={manageNotifications} className="a2-batch-actions" aria-label="Ações em lote">
          {hidden}
          <strong>Ações para itens selecionados</strong>
          <AdminSubmit className="is-secondary" name="operation" value="read"><MailOpen size={14} /> Marcar como lidas</AdminSubmit>
          <AdminSubmit className="is-secondary" name="operation" value="unread">Marcar como não lidas</AdminSubmit>
          <AdminSubmit className="is-secondary" name="operation" value={archived ? "restore" : "archive"}>{archived ? <><Undo2 size={14} /> Restaurar</> : <><Archive size={14} /> Arquivar</>}</AdminSubmit>
          <small>A seleção vale para esta página. O histórico financeiro é preservado.</small>
        </form>
        <div className="a2-notification-days">{days.map((day) => <section key={day.day} aria-label={formatDay(day.day)}>
          <h3>{formatDay(day.day)}</h3>
          <ul>{day.rows.map((item) => <li key={item.id} className={`a2-notification-row${item.read_at ? " is-read" : ""}`}>
            <label><input type="checkbox" name="ids" value={item.id} form="notifications-batch" /><span className="screen-reader-only">Selecionar {notificationText(item, "operator")}</span></label>
            <span className="a2-notification-copy"><Link href={notificationHref(item, "operator")}>{notificationText(item, "operator")}</Link><small>{timeFormat.format(new Date(item.created_at))} · {item.read_at ? "Lida" : "Não lida"}</small></span>
            <AdminBadge tone={item.read_at ? "neutral" : "info"}>{item.read_at ? "Lida" : "Não lida"}</AdminBadge>
            <form action={manageNotifications}><input type="hidden" name="ids" value={item.id} />{hidden}<AdminSubmit className="is-quiet" name="operation" value={item.read_at ? "unread" : "read"} aria-label={item.read_at ? "Marcar como não lida" : "Marcar como lida"}>{item.read_at ? "Reabrir" : "Marcar lida"}</AdminSubmit></form>
          </li>)}</ul>
        </section>)}</div>
        <AdminPagination page={page} count={count ?? 0} pageSize={PAGE_SIZE} href={(nextPage) => href(nextPage)} label="Páginas das notificações" />
      </>}
    </AdminPanel>
  </AdminScreen>;
}
