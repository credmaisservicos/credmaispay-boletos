"use client";

import { useEffect } from "react";

/** Keep offline/push support active even when no install suggestion is shown. */
export function CustomerServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/cliente-sw.js", { scope: "/cliente" }).catch(() => undefined);
  }, []);
  return null;
}
