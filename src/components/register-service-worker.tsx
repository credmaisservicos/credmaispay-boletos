"use client";

import { useEffect } from "react";

/** Keep offline/push support active even when no install suggestion is shown. */
export function RegisterServiceWorker({ area }: { area: "customer" | "panel" }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const customer = area === "customer";
    navigator.serviceWorker.register(customer ? "/cliente-sw.js" : "/painel-sw.js", { scope: customer ? "/cliente" : "/" }).catch(() => undefined);
  }, [area]);
  return null;
}
