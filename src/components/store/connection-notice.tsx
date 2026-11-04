"use client";

import { useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
};

/** Banner while the browser reports no connection (forms sent now would fail). */
export function ConnectionNotice({ message = "Sem conexão com a internet. Não envie fichas nem conclua vendas agora: espere a conexão voltar.", className = "form-error mb-4" }: { message?: string; className?: string }) {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return <div className={className} role="alert">{message}</div>;
}
