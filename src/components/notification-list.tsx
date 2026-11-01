import Link from "next/link";
import { CheckCheck } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { markAllNotificationsRead } from "@/app/actions/notifications";
import { ErrorNote } from "@/components/ui";
import { formatDateTime } from "@/lib/ui/labels";
import { notificationHref, notificationText, type NotificationItem } from "@/lib/ui/notifications";

/** Full notifications page for either panel (the caller already checked the role). */
export async function NotificationList({ client, area, onlyUnread = false }: { client: SupabaseClient; area: "operator" | "store"; onlyUnread?: boolean }) {
  let query = client.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at")
    .order("created_at", { ascending: false }).limit(200);
  if (onlyUnread) query = query.is("read_at", null);
  const { data, error } = await query;
  const base = area === "operator" ? "/operador/notificacoes" : "/loja/notificacoes";
  const items = (data ?? []) as NotificationItem[];
  const unread = items.filter((item) => !item.read_at).length;
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">{area === "operator" ? "Painel do operador" : "Área da loja"}</p><h1>Notificações</h1><p>Avisos das últimas movimentações. As mais recentes primeiro (até 200).</p></div>
      {unread > 0 && <form action={markAllNotificationsRead}><button className="button-secondary" type="submit"><CheckCheck size={14} /> Marcar todas como lidas</button></form>}</div>
    {error && <ErrorNote>Não foi possível carregar as notificações.</ErrorNote>}
    <section className="panel">
      <nav className="chip-row pt-4" aria-label="Filtro"><Link className="filter-chip" href={base} aria-current={onlyUnread ? undefined : "true"}>Todas</Link><Link className="filter-chip" href={`${base}?filtro=nao-lidas`} aria-current={onlyUnread ? "true" : undefined}>Não lidas</Link></nav>
      <div className="panel-header"><div><h2>Caixa de entrada</h2><p>{unread ? `${unread} não lida(s)` : "Tudo lido"}</p></div><span className="count-pill">{items.length}</span></div>
      {!error && items.length === 0 && <p className="empty-state">Nenhuma notificação por enquanto.</p>}
      <ul className="action-list">{items.map((item) => <li key={item.id} className={`action-item ${item.read_at ? "is-expired" : "is-info"}`}>
        <div className="min-w-0"><strong>{notificationText(item, area)}</strong><small>{formatDateTime(item.created_at)}{item.read_at ? "" : " · não lida"}</small></div>
        <Link href={notificationHref(item, area)} className="button-secondary shrink-0">Abrir</Link>
      </li>)}</ul>
    </section>
  </div>;
}
