"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

/**
 * Immediate feedback for every click that waits on the server: a progress bar at the top while a
 * link navigation or form submission is in flight, and the clicked submit button marked busy.
 * Event delegation covers all links and forms without touching each one. The bar ends when the
 * URL changes (navigations and actions that redirect with ?salvo=/?erro=) or after a fallback timeout.
 */
function Feedback() {
  const pathname = usePathname();
  const url = `${pathname}?${useSearchParams().toString()}`;
  // The URL the pending click started from; once the URL changes, whatever was pending has landed.
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const active = pendingFrom === url;

  useEffect(() => {
    document.querySelectorAll("[data-pending]").forEach((element) => element.removeAttribute("data-pending"));
  }, [url]);

  useEffect(() => {
    let fallback: ReturnType<typeof setTimeout> | undefined;
    let observer: MutationObserver | undefined;
    const stop = () => {
      observer?.disconnect();
      clearTimeout(fallback);
      setPendingFrom(null);
      document.querySelectorAll("[data-pending]").forEach((element) => element.removeAttribute("data-pending"));
    };
    const start = () => {
      setPendingFrom(`${location.pathname}?${new URLSearchParams(location.search).toString()}`);
      clearTimeout(fallback);
      fallback = setTimeout(stop, 12_000);
    };
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      if (url.origin !== location.origin || url.pathname.includes("/exportar") || /\.(csv|pdf)$/.test(url.pathname)) return;
      // Same page (only a #hash) does not wait on the server.
      if (url.pathname === location.pathname && url.search === location.search) return;
      start();
    };
    const onSubmit = (event: SubmitEvent) => {
      if (event.defaultPrevented) return;
      const form = event.target as HTMLFormElement;
      // GET forms to export routes download a file and never change the URL.
      if (form.method.toLowerCase() === "get" && form.action.includes("/exportar")) return;
      event.submitter?.setAttribute("data-pending", "");
      start();
      // Actions that only refresh the page (no new URL) end when the form's own content is re-rendered.
      observer?.disconnect();
      observer = new MutationObserver((records) => { if (records.some((record) => record.attributeName !== "data-pending")) stop(); });
      observer.observe(form, { subtree: true, childList: true, characterData: true, attributes: true });
    };
    document.addEventListener("click", onClick);
    document.addEventListener("submit", onSubmit);
    return () => {
      clearTimeout(fallback);
      observer?.disconnect();
      document.removeEventListener("click", onClick);
      document.removeEventListener("submit", onSubmit);
    };
  }, []);

  return <div className={`pending-bar${active ? " is-active" : ""}`} role="progressbar" aria-hidden={!active} aria-label="Carregando" />;
}

export function PendingFeedback() {
  return <Suspense fallback={null}><Feedback /></Suspense>;
}
