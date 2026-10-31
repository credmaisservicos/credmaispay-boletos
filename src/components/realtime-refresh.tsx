"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck, Radio } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

type InboxItem = {
  id: string;
  event_type: string;
  application_id: string;
  read_at: string | null;
  created_at: string;
};

function notificationCopy(event: string, area: "operator" | "store") {
  if (event === "application.submitted" && area === "operator") return "Nova solicitação recebida. Abra para analisar os dados e documentos.";
  if (event === "application.approved") return "A proposta foi aprovada. Confira os termos para concluir a venda.";
  if (event === "application.rejected") return "A proposta foi recusada. Abra a solicitação para ver o motivo.";
  if (event === "application.needs_information") return "O operador pediu informações adicionais para esta solicitação.";
  return "A solicitação foi atualizada.";
}

export function RealtimeRefresh({ area }: { area: "operator" | "store" }) {
  const router = useRouter();
  const [connected, setConnected] = useState(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toast, setToast] = useState<InboxItem | null>(null);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    const configuredClient = createSupabaseBrowserClient();
    if (!configuredClient) return;
    const client = configuredClient;
    let channel: ReturnType<typeof client.channel> | null = null;
    let active = true;
    let toastTimer: ReturnType<typeof setTimeout> | undefined;

    async function connect() {
      const { data: { user } } = await client.auth.getUser();
      if (!active || !user) return;
      const [{ data }, { count }] = await Promise.all([
        client.from("user_notifications").select("id, event_type, application_id, read_at, created_at")
          .order("created_at", { ascending: false }).limit(12),
        client.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null),
      ]);
      if (!active) return;
      setItems((data ?? []) as InboxItem[]);
      setUnreadCount(count ?? 0);

      channel = client.channel(`user-events-${user.id}`)
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${user.id}`,
        }, (payload) => {
          const entry = payload.new as InboxItem;
          if (entry?.id) {
            setItems((current) => [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, 12));
            if (!entry.read_at) setUnreadCount((count) => count + 1);
            setToast(entry);
            if ("Notification" in window && Notification.permission === "granted") {
              const desktopNotice = new Notification("CredMaisPay Boletos", {
                body: notificationCopy(entry.event_type, area),
                tag: entry.id,
              });
              desktopNotice.onclick = () => {
                window.focus();
                void client.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("id", entry.id).is("read_at", null);
                router.push(`${area === "operator" ? "/operador" : "/loja"}/solicitacoes/${entry.application_id}`);
              };
            }
            if (toastTimer) clearTimeout(toastTimer);
            toastTimer = setTimeout(() => setToast(null), 7000);
          }
          router.refresh();
        })
        .on("postgres_changes", {
          event: "*", schema: "public", table: "applications",
        }, () => router.refresh())
        .subscribe((status) => setConnected(status === "SUBSCRIBED"));
    }

    void connect();
    return () => {
      active = false;
      if (toastTimer) clearTimeout(toastTimer);
      if (channel) void client.removeChannel(channel);
    };
  }, [area, router]);

  const unread = unreadCount;

  async function openNotification(item: InboxItem) {
    const client = createSupabaseBrowserClient();
    if (client && !item.read_at) {
      await client.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("id", item.id).is("read_at", null);
      setItems((current) => current.map((candidate) => candidate.id === item.id ? { ...candidate, read_at: new Date().toISOString() } : candidate));
      setUnreadCount((count) => Math.max(0, count - 1));
    }
    setOpen(false);
    setToast(null);
    router.push(`${area === "operator" ? "/operador" : "/loja"}/solicitacoes/${item.application_id}`);
  }

  async function enableBrowserNotifications() {
    if (!("Notification" in window)) return;
    setBrowserPermission(await Notification.requestPermission());
  }

  return <>
    <div className="notification-wrap">
      <button className="notification-button" type="button" aria-label={`Notificações${unread ? `, ${unread} não lidas` : ""}`} aria-expanded={open} onClick={() => {
        if ("Notification" in window) setBrowserPermission(Notification.permission);
        else setBrowserPermission("unsupported");
        setOpen((value) => !value);
      }}>
        <Bell size={15} />{unread > 0 && <span className="notification-count">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && <section className="notification-popover" aria-label="Central de notificações">
        <div className="notification-popover-heading"><strong>Notificações</strong><span>{unread ? `${unread} não lida${unread === 1 ? "" : "s"}` : "Tudo em dia"}</span></div>
        <div className="notification-items">
          {items.map((item) => <button key={item.id} className={`notification-item ${item.read_at ? "is-read" : ""}`} type="button" onClick={() => void openNotification(item)}>
            <span className="notification-item-dot" />
            <span><strong>{notificationCopy(item.event_type, area)}</strong><small>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.created_at))}</small></span>
          </button>)}
          {items.length === 0 && <p className="notification-empty"><CheckCheck size={17} /> Nenhuma notificação por enquanto.</p>}
        </div>
        {browserPermission === "default" && "Notification" in window && <button className="notification-enable" type="button" onClick={() => void enableBrowserNotifications()}>Ativar alertas do navegador</button>}
        {browserPermission === "denied" && <p className="notification-permission-note">Alertas do navegador bloqueados. As notificações continuam guardadas aqui.</p>}
      </section>}
    </div>
    <span className={`live-indicator ${connected ? "is-live" : ""}`} title={connected ? "Atualização em tempo real ativa" : "Atualização em tempo real indisponível"}>
      <Radio size={13} /> {connected ? "Ao vivo" : "Conectando"}
    </span>
    {toast && <button className="live-toast" type="button" onClick={() => void openNotification(toast)} role="status" aria-live="polite">
      <span className="live-toast-dot" /><span>{notificationCopy(toast.event_type, area)}</span><small>Abrir</small>
    </button>}
  </>;
}
