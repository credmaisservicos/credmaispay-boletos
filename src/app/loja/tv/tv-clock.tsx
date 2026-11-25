"use client";

import { useState, useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => { const timer = setInterval(notify, 15000); return () => clearInterval(timer); };
const snapshot = () => new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export function TvUpdateStatus({ observedAt }: { observedAt: string | null }) {
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState(observedAt);
  if (observedAt && observedAt !== lastSuccessfulAt) setLastSuccessfulAt(observedAt);

  const timestamp = observedAt ?? lastSuccessfulAt;
  return <p>{observedAt ? "Atualizado" : "Atualização parcial"}{timestamp && <> · última leitura completa às <time dateTime={timestamp}>{new Intl.DateTimeFormat("pt-BR", { timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(timestamp))}</time></>}</p>;
}

/** Wall clock for the TV panel; the server snapshot is a placeholder to avoid a hydration mismatch. */
export function TvClock() {
  const time = useSyncExternalStore(subscribe, snapshot, () => "--:--");
  return <time className="ls-tv-clock">{time}</time>;
}
