import Link from "next/link";
import { CheckCheck } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markAllNotificationsRead } from "@/app/actions/notifications";
import { ErrorNote } from "@/components/ui";
import { formatDateTime } from "@/lib/ui/labels";
import { notificationHref, notificationText, type NotificationItem } from "@/lib/ui/notifications";
import { ActionMenu } from "@/components/action-menu";
import { NotificationSelection } from "@/components/notification-selection";
import { manageNotifications } from "@/app/actions/personal-organization";

/** Full notifications page for either panel (the caller already checked the role). */
export async function NotificationList({ client, area, onlyUnread = false, archived = false, updated = false, failed = false }: { client: SupabaseClient; area: "operator" | "store"; onlyUnread?: boolean; archived?: boolean; updated?: boolean; failed?: boolean }) {
  let query = client.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at")
    .order("created_at", { ascending: false }).limit(200);
  if (onlyUnread) query = query.is("read_at", null);
  query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
  const { data, error } = await query;
  const base = area === "operator" ? "/operador/notificacoes" : "/loja/notificacoes";
  const items = (data ?? []) as NotificationItem[];
  const unread = items.filter((item) => !item.read_at).length;
  const filter = archived ? "arquivadas" : onlyUnread ? "nao-lidas" : "";
  const batchId = "notifications-batch";
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">{area === "operator" ? "Painel do operador" : "Área da loja"}</p><h1>Notificações</h1><p>Avisos das últimas movimentações. As mais recentes primeiro (até 200).</p></div>
      {unread > 0 && <form action={markAllNotificationsRead}><button className="button-secondary" type="submit"><CheckCheck size={14} /> Marcar todas como lidas</button></form>}</div>
    {error && <ErrorNote>Não foi possível carregar as notificações.</ErrorNote>}
    {failed && <p className="record-action-feedback" role="alert">Selecione pelo menos uma notificação e tente novamente. Nenhuma alteração foi confirmada.</p>}
    {updated && <p className="record-action-feedback" role="status">Notificações atualizadas.</p>}
    <section className="panel">
      <nav className="chip-row pt-4" aria-label="Filtro"><Link className="filter-chip" href={base} aria-current={!onlyUnread && !archived ? "true" : undefined}>Ativas</Link><Link className="filter-chip" href={`${base}?filtro=nao-lidas`} aria-current={onlyUnread ? "true" : undefined}>Não lidas</Link><Link className="filter-chip" href={`${base}?filtro=arquivadas`} aria-current={archived ? "true" : undefined}>Arquivadas</Link></nav>
      <div className="panel-header"><div><h2>Caixa de entrada</h2><p>{unread ? `${unread} não lida(s)` : "Tudo lido"}</p></div><span className="count-pill">{items.length}</span></div>
      {!error && items.length === 0 && <p className="empty-state">Nenhuma notificação por enquanto.</p>}
      {items.length > 0 && <div className="p-4 space-y-3"><NotificationSelection formId={batchId} /><form id={batchId} action={manageNotifications} className="inline-actions"><input type="hidden" name="filtro" value={filter} /><button className="button-secondary" type="submit" name="operation" value="read">Marcar seleção como lida</button><button className="button-secondary" type="submit" name="operation" value="unread">Marcar seleção como não lida</button><button className="button-secondary" type="submit" name="operation" value={archived ? "restore" : "archive"}>{archived ? "Restaurar seleção" : "Arquivar seleção"}</button></form><p className="form-microcopy">As ações afetam somente os avisos selecionados. O histórico financeiro permanece preservado.</p></div>}
      <ul className="action-list">{items.map((item) => <li key={item.id} className={`action-item ${item.read_at ? "is-expired" : "is-info"}`}>
        <label className="cancel-confirm"><input type="checkbox" name="ids" value={item.id} form={batchId} /><span className="screen-reader-only">Selecionar {notificationText(item, area)}</span></label>
        <div className="min-w-0"><strong>{notificationText(item, area)}</strong><small>{formatDateTime(item.created_at)}{item.read_at ? "" : " · não lida"}</small></div>
        <Link href={notificationHref(item, area)} className="button-secondary shrink-0">Abrir</Link>
        <ActionMenu title="Organizar notificação"><form action={manageNotifications} className="decision-form"><input type="hidden" name="ids" value={item.id} /><input type="hidden" name="filtro" value={filter} /><button className="button-secondary" type="submit" name="operation" value={item.read_at ? "unread" : "read"}>{item.read_at ? "Marcar como não lida" : "Marcar como lida"}</button><button className="button-secondary" type="submit" name="operation" value={archived ? "restore" : "archive"}>{archived ? "Restaurar notificação" : "Arquivar notificação"}</button></form></ActionMenu>
      </li>)}</ul>
    </section>
  </div>;
}
