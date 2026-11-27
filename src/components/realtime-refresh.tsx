"use client";

import { useEffect, useState } from "react";
import { Bell, CheckCheck, Radio, X } from "lucide-react";
import Link from "next/link";
import { notificationHref, notificationText, type NotificationItem } from "@/lib/ui/notifications";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";
import { useRouteRefresh } from "@/components/use-route-refresh";

type InboxItem = NotificationItem;
type BrowserClient = NonNullable<ReturnType<typeof import("@/lib/supabase/client").createSupabaseBrowserClient>>;
const notificationCopy = (item: InboxItem, area: "operator" | "store") => notificationText(item, area);

/** Beep (Web Audio, no file) and "(nova) ..." in the tab title until the operator looks at the tab. */
/** Alerts silenced by the user until a moment (topbar "silenciar"). */
function muted() { try { return Number(window.localStorage.getItem("cmp-mute-until") ?? 0) > Date.now(); } catch { return false; } }

function alertNewRequest() {
  try {
    const AudioContextClass = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      const audio = new AudioContextClass();
      const tone = audio.createOscillator(), gain = audio.createGain();
      tone.frequency.value = 880; gain.gain.value = 0.08;
      tone.connect(gain); gain.connect(audio.destination);
      tone.start(); tone.stop(audio.currentTime + 0.25);
      tone.onended = () => void audio.close();
    }
  } catch { /* audio blocked until the user interacts with the page */ }
  if (document.hasFocus()) return;
  const original = document.title.replace(/^\(nova\) /, "");
  let on = false;
  const timer = window.setInterval(() => { on = !on; document.title = on ? `(nova) ${original}` : original; }, 1000);
  const stop = () => { window.clearInterval(timer); document.title = original; window.removeEventListener("focus", stop); };
  window.addEventListener("focus", stop);
}

export function RealtimeRefresh({ area, storeId }: { area: "operator" | "store"; storeId?: string }) {
  const { router, refresh } = useRouteRefresh();
  const [connected, setConnected] = useState(false);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InboxItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  // Stack of live pop-ups (newest on top, up to 3); each closes by itself after 8 s.
  const [toasts, setToasts] = useState<InboxItem[]>([]);
  const [browserPermission, setBrowserPermission] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    let client: BrowserClient | null = null;
    let channel: ReturnType<BrowserClient["channel"]> | null = null;
    let active = true;
    const toastTimers = new Set<ReturnType<typeof setTimeout>>();
    const updates = createVisibleTask(refresh, { delayMs: 100 });
    async function readInbox(supabase: BrowserClient) {
      const [{ data, error }, { count, error: countError }] = await Promise.all([
        supabase.from("user_notifications").select("id, event_type, application_id, href, details, read_at, created_at").is("archived_at", null).order("created_at", { ascending: false }).limit(12),
        supabase.from("user_notifications").select("id", { count: "exact", head: true }).is("read_at", null).is("archived_at", null),
      ]);
      if (!active || error || countError) return;
      const latest = (data ?? []) as InboxItem[];
      setItems(latest);
      setUnreadCount(count ?? 0);
      setToasts((current) => current.filter((item) => latest.some((row) => row.id === item.id)));
    }
    const inboxUpdates = createVisibleTask(async () => { if (client) await readInbox(client); }, { delayMs: 150 });

    async function connect() {
      // Keep the live SDK out of the JavaScript required to hydrate the shell.
      const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
      if (!active) return;
      const supabase = createSupabaseBrowserClient();
      if (!supabase) return;
      client = supabase;
      const { data: { user } } = await supabase.auth.getUser();
      if (!active || !user) return;
      await readInbox(supabase);
      if (!active) return;

      channel = supabase.channel(`user-events-${user.id}${storeId ? `-${storeId}` : ""}`)
        .on("postgres_changes", {
          event: "INSERT", schema: "public", table: "user_notifications", filter: `user_id=eq.${user.id}`,
        }, (payload) => {
          const entry = payload.new as InboxItem;
          if (entry?.id) {
            setItems((current) => [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, 12));
            if (!entry.read_at) setUnreadCount((count) => count + 1);
            if (muted()) { updates.request(); return; }
            setToasts((current) => [entry, ...current.filter((item) => item.id !== entry.id)].slice(0, 3));
            const timer = setTimeout(() => {
              toastTimers.delete(timer);
              setToasts((current) => current.filter((item) => item.id !== entry.id));
            }, 8000);
            toastTimers.add(timer);
            // New request for the operator: short beep and a flashing tab title until the tab is focused.
            if ((area === "operator" && entry.event_type === "application.submitted") || (area === "store" && ["application.approved", "application.rejected", "application.needs_information"].includes(entry.event_type))) alertNewRequest();
            if ("Notification" in window && Notification.permission === "granted") {
              const desktopNotice = new Notification("CredMaisPay Boletos", {
                body: notificationCopy(entry, area),
                tag: entry.id,
              });
              desktopNotice.onclick = () => {
                window.focus();
                void supabase.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("id", entry.id).is("read_at", null);
                router.push(notificationHref(entry, area));
              };
            }
          }
          updates.request();
        })
        .on("postgres_changes", {
          event: "UPDATE", schema: "public", table: "user_notifications", filter: `user_id=eq.${user.id}`,
        }, () => inboxUpdates.request());
      if (area === "operator") {
        channel.on("postgres_changes", {
          event: "*", schema: "public", table: "applications",
        }, () => updates.request());
      } else if (storeId) {
        const changes = { schema: "public", table: "store_application_refresh", filter: `store_id=eq.${storeId}` };
        channel.on("postgres_changes", { ...changes, event: "INSERT" }, () => updates.request());
        channel.on("postgres_changes", { ...changes, event: "UPDATE" }, () => updates.request());
      }
      let subscribed = false;
      channel.subscribe((status) => {
        if (!active) return;
        setConnected(status === "SUBSCRIBED");
        if (status === "SUBSCRIBED") {
          if (subscribed && storeId) updates.request();
          subscribed = true;
        }
      });
    }

    void connect().catch(() => { if (active) setConnected(false); });
    return () => {
      active = false;
      updates.stop();
      inboxUpdates.stop();
      for (const timer of toastTimers) clearTimeout(timer);
      if (channel) void client?.removeChannel(channel);
    };
  }, [area, storeId, router, refresh]);

  const unread = unreadCount;

  async function openNotification(item: InboxItem) {
    const { createSupabaseBrowserClient } = await import("@/lib/supabase/client");
    const client = createSupabaseBrowserClient();
    if (client && !item.read_at) {
      await client.from("user_notifications").update({ read_at: new Date().toISOString() }).eq("id", item.id).is("read_at", null);
      setItems((current) => current.map((candidate) => candidate.id === item.id ? { ...candidate, read_at: new Date().toISOString() } : candidate));
      setUnreadCount((count) => Math.max(0, count - 1));
    }
    setOpen(false);
    setToasts((current) => current.filter((candidate) => candidate.id !== item.id));
    router.push(notificationHref(item, area));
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
            <span><strong>{notificationCopy(item, area)}</strong><small>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.created_at))}</small></span>
          </button>)}
          {items.length === 0 && <p className="notification-empty"><CheckCheck size={17} /> Nenhuma notificação por enquanto.</p>}
        </div>
        <Link className="notification-enable action-control" href={area === "operator" ? "/operador/notificacoes" : "/loja/notificacoes"} onClick={() => setOpen(false)}>Ver todas as notificações</Link>
        {area === "store" && <button className="notification-enable" type="button" onClick={() => { setOpen(false); void refresh(); }}>Atualizar painel</button>}
        {browserPermission === "default" && "Notification" in window && <button className="notification-enable" type="button" onClick={() => void enableBrowserNotifications()}>Ativar alertas do navegador</button>}
        {browserPermission === "denied" && <p className="notification-permission-note">Alertas do navegador bloqueados. As notificações continuam guardadas aqui.</p>}
      </section>}
    </div>
    <span className={`live-indicator ${connected ? "is-live" : ""}`} title={connected ? "Atualização em tempo real ativa" : "Atualização em tempo real indisponível"}>
      <Radio size={13} /> {connected ? "Ao vivo" : "Conectando"}
    </span>
    {toasts.length > 0 && <div className="live-toasts" role="status" aria-live="polite">{toasts.map((toast) => <div key={toast.id} className="live-toast">
      <span className="live-toast-dot" />
      <button type="button" className="live-toast-body" onClick={() => void openNotification(toast)}><span>{notificationCopy(toast, area)}</span><small>Abrir</small></button>
      <button type="button" className="live-toast-close" aria-label="Fechar aviso" onClick={() => setToasts((current) => current.filter((item) => item.id !== toast.id))}><X size={14} /></button>
    </div>)}</div>}
  </>;
}
