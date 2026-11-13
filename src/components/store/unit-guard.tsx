"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ACTIVE_UNIT_COOKIE, TAB_UNIT_KEY, parseUnitId, withUnitHeader } from "@/lib/store/active-unit.mjs";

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
 */
export function UnitGuard({ unitId }: { unitId: string }) {
  const router = useRouter();
  const [returning, setReturning] = useState(false);
  const tried = useRef(false);

  useEffect(() => {
    patchFetch();
    const own = tabUnit();
    const accept = () => { rendered = unitId; rememberTab(unitId); if (readCookie() !== unitId) writeCookie(unitId); setReturning(false); };
    if (own && own !== unitId && !tried.current) {
      // Rendered for the unit another tab left in the cookie: ask again for this tab's unit; give up (and follow the
      // server) if it does not come back, e.g. the access was removed.
      tried.current = true;
      rendered = own;
      writeCookie(own);
      setReturning(true);
      // Slow answer: stop blocking the page but keep this tab's own unit (never adopt the other tab's).
      const timer = setTimeout(() => setReturning(false), 5000);
      router.refresh();
      return () => clearTimeout(timer);
    }
    accept();
    const sync = () => { if (document.visibilityState === "visible" && rendered && readCookie() !== rendered) writeCookie(rendered); };
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [unitId, router]);

  return returning ? <div className="unit-return" role="status" aria-live="polite"><p>Voltando para a unidade desta aba…</p></div> : null;
}
