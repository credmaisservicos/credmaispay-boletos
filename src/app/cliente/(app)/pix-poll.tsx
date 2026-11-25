"use client";

import { useEffect, useRef, useState } from "react";
import { useRouteRefresh } from "@/components/use-route-refresh";
import { subscribePixPoll } from "@/lib/ui/pix-poll-group.mjs";

/** Reads payment state only; returning from the bank starts another bounded polling window. */
export function PixPoll({ automatic = true, issuing = false }: { automatic?: boolean; issuing?: boolean }) {
  const { router, refresh } = useRouteRefresh();
  const [{ pending, status }, setState] = useState<{ pending: boolean; status: "active" | "paused" | "offline" }>({ pending: false, status: automatic ? "active" : "paused" });
  const verify = useRef<() => void>(() => {});
  useEffect(() => {
    // Next creates a contextual router wrapper per hook; its refresh function is shared.
    const polling = subscribePixPoll(router.refresh, {
      read: refresh, automatic,
      onStatus: (next: { pending: boolean; status: "active" | "paused" | "offline" }) => setState((previous) => previous.pending === next.pending && previous.status === next.status ? previous : next),
    });
    verify.current = polling.verify;
    return () => {
      polling.stop();
      verify.current = () => {};
    };
  }, [automatic, router, refresh]);
  return <div className="capp-pix-status">
    <p className="capp-pay-hint" role="status">{issuing ? pending ? "Consultando a cobrança…" : status === "offline" ? "Sem conexão. Reconecte para atualizar." : null
      : pending ? "Consultando o pagamento…" : status === "offline"
      ? "Sem conexão. O recebimento ainda não foi confirmado. Reconecte para verificar."
      : status === "active" ? "Aguardando confirmação. Consultamos por até 15 minutos e retomamos quando você volta ao app."
        : "Consulta automática pausada. Verifique se o pagamento já foi recebido."}</p>
    <button type="button" className="capp-button is-secondary" onClick={() => verify.current()} disabled={pending}>{issuing ? "Atualizar cobrança" : "Verificar pagamento"}</button>
  </div>;
}
