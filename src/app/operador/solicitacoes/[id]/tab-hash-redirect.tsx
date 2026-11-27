"use client";

import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { queueReturnHref } from "@/app/operador/queue-context";

const TAB_BY_HASH: Record<string, string> = {
  venda: "venda", acordo: "venda", contrato: "venda", entrada: "venda", cobranca: "cobranca", antecipacao: "antecipacao", conversa: "conversa",
  analise: "analise", documentos: "analise", pendencia: "analise", bureau: "analise", checklist: "analise", notas: "analise", historico: "historico",
};
const RETURN_KEY = "operator-detail-queue-return";
type FormReturn = { pathname: string; search: string; queueReturn: string; expires: number };

function recoverQueueReturn(pathname: string, search: string) {
  try {
    const stored = sessionStorage.getItem(RETURN_KEY);
    if (!stored) return null;
    const origin = JSON.parse(stored) as FormReturn;
    if (origin.pathname === pathname && origin.search === search && origin.expires > Date.now()) return null;
    sessionStorage.removeItem(RETURN_KEY);
    return origin.pathname === pathname && origin.expires > Date.now() ? queueReturnHref(origin.queueReturn) : null;
  } catch { return null; }
}

export function DetailNavigation({ current, available, queueReturn, children }: { current: string; available: string[]; queueReturn: string; children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const target = TAB_BY_HASH[hash];
    const openTab = target && target !== current && available.includes(target);
    const params = new URLSearchParams(search);
    const recovered = recoverQueueReturn(pathname, search);
    const restoreQueue = recovered && !params.has("queue_return");
    if (!openTab && !restoreQueue) return;

    if (openTab) params.set("aba", target);
    if (restoreQueue) params.set("queue_return", recovered);
    router.replace(`${pathname}?${params}${window.location.hash}`, { scroll: Boolean(openTab) });
  }, [current, available, pathname, router, search]);

  return <div className="page-content ob-page sd-page" onSubmitCapture={() => {
    if (queueReturn === "/operador/fila") return;
    // Some actions omit the query and remount the page when they redirect back.
    const origin: FormReturn = { pathname, search, queueReturn, expires: Date.now() + 5 * 60_000 };
    try { sessionStorage.setItem(RETURN_KEY, JSON.stringify(origin)); } catch { /* Storage is optional. */ }
  }}>{children}</div>;
}
