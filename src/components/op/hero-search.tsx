"use client";

import { useSyncExternalStore } from "react";
import { submitSearch } from "@/app/actions/search";
import { hasPreviewBrowserMarker } from "@/lib/preview/policy.mjs";
import { Icon } from "./icon";

/** Big search of the prototype home: same search as the top bar (clients, CPF, protocols and stores). */
export function HeroSearch() {
  const demo = useSyncExternalStore(() => () => undefined, () => hasPreviewBrowserMarker(document.cookie), () => false);
  return <form className="hero-search" role="search" {...(demo ? { action: "/operador/busca", method: "get" as const } : { action: submitSearch })}>
    {!demo && <input type="hidden" name="to" value="/operador/busca" />}
    <Icon name="search" size={21} />
    <label className="screen-reader-only" htmlFor="home-search">Buscar cliente, CPF, loja ou protocolo</label>
    <input className="big-input" id="home-search" name="q" type="search" autoComplete="off" minLength={2} maxLength={100} placeholder="Buscar cliente, CPF, loja, protocolo, tela ou ação…" />
    <span className="kbd-hint"><span className="kbd">Ctrl</span><span className="kbd">K</span></span>
  </form>;
}
