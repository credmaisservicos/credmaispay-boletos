"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ACTIVE_UNIT_COOKIE, STORE_DOWNLOAD_PARAM, TAB_UNIT_KEY, isStoreDownload, parseUnitId, withUnitHeader } from "@/lib/store/active-unit.mjs";

// Unit of the page this tab is showing. Every same-origin request (navigation data, Server Actions) names it, and
// the server and the database check it again, so a request never uses the unit another tab picked later.
let rendered: string | null = null;
let patched = false;

function patchFetch() {
  if (patched) return;
  patched = true;
  const original = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const unit = rendered;
    if (!unit) return original(input, init);
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (url.origin !== window.location.origin) return original(input, init);
    if (input instanceof Request) return original(new Request(input, { headers: withUnitHeader(input.headers, unit) }), init);
    return original(input, { ...init, headers: withUnitHeader(init?.headers, unit) });
  };
}

const readCookie = () => parseUnitId(document.cookie.split("; ").find((row) => row.startsWith(`${ACTIVE_UNIT_COOKIE}=`))?.split("=")[1]);
const writeCookie = (unit: string) => { document.cookie = `${ACTIVE_UNIT_COOKIE}=${unit}; path=/; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`; };
const tabUnit = () => { try { return parseUnitId(window.sessionStorage.getItem(TAB_UNIT_KEY)); } catch { return null; } };
const rememberTab = (unit: string) => { try { window.sessionStorage.setItem(TAB_UNIT_KEY, unit); } catch { /* storage blocked: the header still protects this page */ } };

/**
 * Keeps this tab on its own unit. The cookie only decides what a fresh page load opens, so the tab that has the
 * focus always puts its own unit there; a page loaded with another tab's unit goes back to this tab's unit first.
 * That page stays blocked (modal, nothing behind it reachable) until the rendered unit is this tab's unit: a slow
 * or failed refresh never releases it, it offers to retry or to choose a unit.
 */
export function UnitGuard({ unitId }: { unitId: string }) {
  const router = useRouter();
  const [blocked, setBlocked] = useState<"returning" | "stuck" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    patchFetch();
    const own = tabUnit();
    if (own && own !== unitId) {
      // Rendered for the unit another tab left in the cookie: ask again for this tab's unit (never adopt the other tab's).
      rendered = own;
      writeCookie(own);
      // Timers (not direct setState) keep the effect free of synchronous renders.
      const timers = [setTimeout(() => setBlocked("returning"), 0), setTimeout(() => setBlocked("stuck"), 5000)];
      router.refresh();
      return () => timers.forEach(clearTimeout);
    }
    rendered = unitId; rememberTab(unitId); if (readCookie() !== unitId) writeCookie(unitId);
    const release = setTimeout(() => setBlocked(null), 0);
    const sync = () => { if (document.visibilityState === "visible" && rendered && readCookie() !== rendered) writeCookie(rendered); };
    const downloadUrl = (href: string) => {
      const url = new URL(href, window.location.href);
      return url.origin === window.location.origin && isStoreDownload(url.pathname) ? url : null;
    };
    const scopeLink = (event: Event) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      const url = link && downloadUrl(link.href);
      if (!link || !url) return;
      url.searchParams.set(STORE_DOWNLOAD_PARAM, unitId);
      link.href = url.href;
    };
    const scopeForm = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.method !== "get" || !downloadUrl(form.action)) return;
      const input = form.querySelector<HTMLInputElement>(`input[name="${STORE_DOWNLOAD_PARAM}"]`) ?? document.createElement("input");
      input.type = "hidden";
      input.name = STORE_DOWNLOAD_PARAM;
      input.value = unitId;
      if (!input.isConnected) form.append(input);
    };
    const linkEvents = ["click", "auxclick", "contextmenu"];
    for (const type of linkEvents) document.addEventListener(type, scopeLink, true);
    document.addEventListener("submit", scopeForm, true);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      clearTimeout(release);
      for (const type of linkEvents) document.removeEventListener(type, scopeLink, true);
      document.removeEventListener("submit", scopeForm, true);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [unitId, router, attempt]);

  if (!blocked) return null;
  return <dialog className="unit-return" aria-labelledby="unit-return-title" ref={(element) => { if (element && !element.open) element.showModal(); }} onCancel={(event) => event.preventDefault()} onClose={(event) => { if (!event.currentTarget.open) event.currentTarget.showModal(); }}>
    {blocked === "returning"
      ? <p id="unit-return-title" role="status" aria-live="polite">Voltando para a unidade desta aba…</p>
      : <div role="alert"><p id="unit-return-title">Não foi possível confirmar a unidade desta aba.</p><p>Por segurança, esta tela continua bloqueada para não mostrar dados de outra unidade.</p>
        <div className="unit-return-actions"><button type="button" className="button-primary" autoFocus onClick={() => setAttempt((value) => value + 1)}>Tentar novamente</button><a className="button-secondary" href="/unidades">Escolher unidade</a></div></div>}
  </dialog>;
}
