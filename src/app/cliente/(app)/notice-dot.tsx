"use client";

import { useEffect, useSyncExternalStore } from "react";

/** When the customer last opened Avisos on this device (ISO time). Only a timestamp is kept. */
const SEEN_KEY = "cmp-avisos-seen";
const EVENT = "cmp-avisos-seen";

const subscribe = (notify: () => void) => {
  window.addEventListener("storage", notify);
  window.addEventListener(EVENT, notify);
  return () => { window.removeEventListener("storage", notify); window.removeEventListener(EVENT, notify); };
};
const readSeen = () => { try { return window.localStorage.getItem(SEEN_KEY) ?? ""; } catch { return null; } };

/** "Novo" dot when there is a notice or a reply newer than the last visit to Avisos. */
export function NoticeDot({ latest }: { latest: string | null }) {
  const seen = useSyncExternalStore(subscribe, readSeen, () => null);
  // null = not known yet (server render) or storage blocked: no dot rather than a dot that never goes away.
  if (!latest || seen === null || (seen && seen >= latest)) return null;
  return <span className="capp-new-dot"><span className="sr-only">Novo</span></span>;
}

/** Marks Avisos as seen on this device (rendered on the Avisos page). */
export function MarkNoticesSeen() {
  useEffect(() => {
    try { window.localStorage.setItem(SEEN_KEY, new Date().toISOString()); } catch { /* storage blocked */ }
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return null;
}
