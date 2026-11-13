"use client";

import { useEffect, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";

const isFuture = (instant: number) => instant > Date.now();

/** Silences the pop-up alerts and the queue arrival sound for one hour (notifications keep arriving in the bell; the permanent queue sound switch is kept). */
export function MuteAlerts() {
  const [until, setUntil] = useState(0);
  useEffect(() => {
    let saved = 0;
    try { saved = Number(window.localStorage.getItem("cmp-mute-until") ?? 0); } catch { /* storage blocked */ }
    const timer = window.setTimeout(() => setUntil(saved), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const active = isFuture(until);
  const toggle = () => {
    const next = active ? 0 : Date.now() + 3600_000;
    setUntil(next);
    try { window.localStorage.setItem("cmp-mute-until", String(next)); } catch { /* storage blocked */ }
  };
  return <button type="button" className="button-secondary" onClick={toggle} aria-pressed={active} title={active ? "Alertas e som da fila silenciados por 1 hora. Toque para reativar." : "Silenciar alertas e som da fila por 1 hora"} aria-label={active ? "Reativar alertas e som da fila" : "Silenciar alertas e som da fila por 1 hora"}>{active ? <VolumeX size={16} /> : <Volume2 size={16} />}</button>;
}
