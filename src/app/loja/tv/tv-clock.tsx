"use client";

import { useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => { const timer = setInterval(notify, 15000); return () => clearInterval(timer); };
const snapshot = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

/** Wall clock for the TV panel; the server snapshot is a placeholder to avoid a hydration mismatch. */
export function TvClock() {
  const time = useSyncExternalStore(subscribe, snapshot, () => "--:--");
  return <time className="ls-tv-clock">{time}</time>;
}
