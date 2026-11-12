"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import "./store-extras.css";

const PULL = 72;

/** Pull down at the top of the page on a touch screen to reload the list from the server (router.refresh). Only starts when the page is already at the top. */
export function PullRefresh() {
  const router = useRouter();
  const [distance, setDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const start = useRef<number | null>(null);
  const pulled = useRef(0);
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const down = (event: TouchEvent) => { start.current = window.scrollY <= 0 && event.touches.length === 1 && !(event.target as HTMLElement).closest("dialog, input, textarea, select, [contenteditable]") ? event.touches[0].clientY : null; };
    const move = (event: TouchEvent) => {
      if (start.current === null) return;
      const delta = event.touches[0].clientY - start.current;
      if (delta <= 0 || window.scrollY > 0) { start.current = null; pulled.current = 0; setDistance(0); return; }
      pulled.current = Math.min(PULL * 1.5, delta * 0.5);
      setDistance(pulled.current);
    };
    const up = () => {
      if (start.current !== null && pulled.current >= PULL) {
        setRefreshing(true);
        router.refresh();
        window.setTimeout(() => setRefreshing(false), 900);
      }
      start.current = null; pulled.current = 0; setDistance(0);
    };
    window.addEventListener("touchstart", down, { passive: true });
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", up);
    window.addEventListener("touchcancel", up);
    return () => { window.removeEventListener("touchstart", down); window.removeEventListener("touchmove", move); window.removeEventListener("touchend", up); window.removeEventListener("touchcancel", up); };
  }, [router]);
  if (!distance && !refreshing) return null;
  const ready = refreshing || distance >= PULL;
  return <div className={`pr-hint${ready ? " is-ready" : ""}`} style={{ "--pr-y": `${refreshing ? 8 : Math.round(distance / 3)}px` } as CSSProperties} role="status" aria-live="polite">
    <RefreshCw size={14} aria-hidden className={refreshing ? "motion-safe:animate-spin" : undefined} style={refreshing ? undefined : { transform: `rotate(${Math.round(distance * 3)}deg)` }} />
    {refreshing ? "Atualizando…" : ready ? "Solte para atualizar" : "Puxe para atualizar"}
  </div>;
}
