"use client";

import { useEffect, useState } from "react";
import { AutoRefresh } from "@/components/auto-refresh";
import { AdminBadge } from "@/components/operator/admin-ui";

const SEEN_KEY = "credmais.inbox.seen";

/**
 * Inbox helpers: refreshes every minute, counts items newer than the last visit and adds keyboard
 * navigation (J/K move between items, Enter opens, / searches). Typing in a field is never intercepted.
 */
export function InboxLive({ newest, arrivals }: { newest: number; arrivals: number[] }) {
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    let seen = 0;
    try { seen = Number(sessionStorage.getItem(SEEN_KEY)) || 0; } catch { /* private mode */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser-only last visit once per render of the list
    setFresh(seen ? arrivals.filter((at) => at > seen).length : 0);
    try { if (newest) sessionStorage.setItem(SEEN_KEY, String(Math.max(seen, newest))); } catch { /* private mode */ }
  }, [arrivals, newest]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.ctrlKey || event.metaKey || event.altKey || target?.closest("input, textarea, select, [contenteditable]")) return;
      if (event.key === "/") {
        event.preventDefault();
        document.getElementById("inbox-search")?.focus();
        return;
      }
      if (event.key !== "j" && event.key !== "k") return;
      const rows = [...document.querySelectorAll<HTMLAnchorElement>("a.inbox-row")];
      if (!rows.length) return;
      event.preventDefault();
      const index = rows.indexOf(document.activeElement as HTMLAnchorElement);
      const next = event.key === "j" ? Math.min(rows.length - 1, index + 1) : Math.max(0, index < 0 ? 0 : index - 1);
      rows[next].focus();
      rows[next].scrollIntoView({ block: "nearest" });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return <>
    <AutoRefresh seconds={60} />
    {fresh > 0 && <span role="status" aria-live="polite"><AdminBadge tone="info">{fresh} novo(s) desde a última visita</AdminBadge></span>}
  </>;
}
