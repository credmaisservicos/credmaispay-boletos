"use client";

import { useEffect, useState } from "react";
import { Clock3 } from "lucide-react";

/** Live "waiting for N min" counter while the customer is waiting in the store. */
export function WaitTimer({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / 60_000));
  const text = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  // Server and browser clocks can cross a minute between render and hydration.
  return <span className={`wait-time ${minutes >= 30 ? "urgent" : ""}`} aria-live="polite" suppressHydrationWarning><Clock3 size={12} /> cliente aguardando há {text}</span>;
}
