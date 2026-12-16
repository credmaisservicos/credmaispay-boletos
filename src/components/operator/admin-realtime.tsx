"use client";

import { useEffect, useState } from "react";
import { Bell, Radio } from "lucide-react";
import { useRouter } from "next/navigation";
import { notificationHref, notificationText, type NotificationItem } from "@/lib/ui/notifications";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";
import { useRouteRefresh } from "@/components/use-route-refresh";

type BrowserClient = NonNullable<ReturnType<typeof import("@/lib/supabase/client").createSupabaseBrowserClient>>;

export function AdminRealtime() {
  const router = useRouter();
  const { refresh } = useRouteRefresh();
  const [connected, setConnected] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<NotificationItem | null>(null);

  useEffect(() => {
    let active = true;
    let client: BrowserClient | null = null;
    let channel: ReturnType<BrowserClient["channel"]> | null = null;
    let toastTimer: number | null = null;
    const pageRefresh = createVisibleTask(refresh, { delayMs: 120 });
    const readInbox = async (supabase: BrowserClient) => {
      const [{ data }, { count }] = await Promise.all([
        supabase.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at").is("archived_at", null).order("created_at", { ascending: false }).limit(8),
        supabase.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null).is("archived_at", null),
      ]);
      if (!active) return;
      setItems((data ?? []) as NotificationItem[]);
      setUnreadCount(count ?? 0);
    };

    async function connect() {
      const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
      if (!active) return;
      client = createSupabaseBrowserClient();
      if (!client) return;
      const { data: { user } } = await client.auth.getUser();
      if (!active || !user) return;
      await readInbox(client);
      channel = client.channel(`admin-events-${user.id}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${user.id}` }, (payload) => {
          const entry = payload.new as NotificationItem;
          if (entry?.id && active) {
            setItems((current) => [entry, ...current.filter((row) => row.id !== entry.id)].slice(0, 8));
            if (!entry.read_at) setUnreadCount((count) => count + 1);
            setToast(entry);
            if (toastTimer) window.clearTimeout(toastTimer);
            toastTimer = window.setTimeout(() => setToast((current) => current?.id === entry.id ? null : current), 8000);
          }
          pageRefresh.request();
        })
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "user_notifications", filter: `user_id=eq.${user.id}` }, () => { void readInbox(client!); pageRefresh.request(); })
        .on("postgres_changes", { event: "*", schema: "public", table: "applications" }, () => pageRefresh.request())
        .subscribe((status) => { if (active) setConnected(status === "SUBSCRIBED"); });
    }

    void connect().catch(() => { if (active) setConnected(false); });
    return () => {
      active = false;
      pageRefresh.stop();
      if (toastTimer) window.clearTimeout(toastTimer);
      if (channel) void client?.removeChannel(channel);
    };
  }, [refresh]);

  async function openItem(item: NotificationItem) {
    const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
    const client = createSupabaseBrowserClient();
    if (client && !item.read_at) {
      const readAt = new Date().toISOString();
      await client.from("user_notifications").update({ read_at: readAt }).eq("id", item.id).is("read_at", null);
      setItems((current) => current.map((row) => row.id === item.id ? { ...row, read_at: readAt } : row));
      setUnreadCount((count) => Math.max(0, count - 1));
    }
    setOpen(false);
    setToast(null);
    router.push(notificationHref(item, "operator"));
  }

  const unread = unreadCount;
  return <div className="a2-live-tools">
    <span className={`a2-live-state${connected ? " is-connected" : ""}`} title={connected ? "Atualização em tempo real ativa" : "Atualização em tempo real indisponível"}>
      <Radio size={14} aria-hidden="true" /><span>{connected ? "Ao vivo" : "Offline"}</span>
    </span>
    <div className="a2-notifications">
      <button type="button" className="a2-icon-button" aria-label={`Notificações${unread ? `, ${unread} não lidas` : ""}`} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <Bell size={17} aria-hidden="true" />{unread > 0 && <span>{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && <section className="a2-notification-panel" aria-label="Notificações recentes">
        <header><strong>Notificações</strong><span>{unread ? `${unread} não lidas` : "Em dia"}</span></header>
        {items.length ? items.map((item) => <button type="button" key={item.id} className={`a2-notification-item${item.read_at ? " is-read" : ""}`} onClick={() => void openItem(item)}>
          <span><strong>{notificationText(item, "operator")}</strong><small>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.created_at))}</small></span>
        </button>) : <p className="a2-notification-empty">Nenhuma notificação recente.</p>}
        <a href="/operador/notificacoes" onClick={() => setOpen(false)}>Ver todas</a>
      </section>}
    </div>
    {toast && <div className="a2-live-toast" role="status"><button type="button" onClick={() => void openItem(toast)}><span>{notificationText(toast, "operator")}</span><small>Abrir</small></button><button type="button" aria-label="Fechar aviso" onClick={() => setToast(null)}>×</button></div>}
  </div>;
}
