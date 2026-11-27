"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { createContext, use, useId, useState, type ReactNode } from "react";

const Tour = dynamic(() => import("@/components/store/store-tour").then(module => module.StoreTour), { ssr: false });
const TourContext = createContext<{ pathname: string; request: { number: number; openerId?: string }; restart: (openerId: string) => void } | null>(null);

export function StoreTourProvider({ children, unitKey, enabled }: { children: ReactNode; unitKey: string; enabled: boolean }) {
  const pathname = usePathname();
  const initial = { unitKey, pathname, number: 0 };
  const [request, setRequest] = useState<{ unitKey: string; pathname: string; number: number; openerId?: string }>(initial);
  const reset = request.unitKey !== unitKey || request.pathname !== pathname || (!enabled && request.number > 0);
  if (reset) setRequest(initial);
  const restart = (openerId: string) => setRequest(previous => ({ unitKey, pathname, number: previous.number + 1, openerId }));
  return <TourContext value={enabled ? { pathname, request: reset ? initial : request, restart } : null}>{children}</TourContext>;
}

export function StoreTourMount({ canSell, scope }: { canSell: boolean; scope?: string }) {
  const launch = use(TourContext);
  if (!launch) return null;
  const autoOpen = Boolean(scope) && launch.pathname === "/loja";
  if (!autoOpen && launch.request.number === 0) return null;
  return <Tour canSell={canSell} scope={scope} autoOpen={autoOpen} manualRequest={launch.request.number} manualOpenerId={launch.request.openerId} />;
}

export function RestartTourButton({ className = "ob-btn" }: { className?: string }) {
  const launch = use(TourContext);
  const openerId = useId();
  return launch && <button id={openerId} type="button" className={className} aria-haspopup="dialog" onClick={() => launch.restart(openerId)}>Fazer tour do painel</button>;
}
