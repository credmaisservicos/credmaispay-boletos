"use client";

import { useEffect, useState } from "react";
import { useRouteRefresh } from "@/components/use-route-refresh";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";

export function PortalIdentityReview() {
  const { refresh, pending } = useRouteRefresh();
  const [paused, setPaused] = useState(false);
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    const task = createVisibleTask(refresh, {
      everyMs: 8_000,
      expiresAt: Date.now() + 240_000,
      onExpire: () => setPaused(true),
    });
    return task.stop;
  }, [refresh, cycle]);

  return <>
    <p className="info-banner" role="status">
      {paused ? "A atualização automática foi pausada. Consulte o resultado agora ou volte mais tarde."
        : "Recebemos suas fotos. Esta página consulta o resultado por até quatro minutos."}
      {" "}Use este mesmo link e navegador para concluir o aceite. A conferência pode levar até 72 horas.
    </p>
    <div className="inline-actions">
      <button type="button" className="button-secondary" disabled={pending} onClick={() => {
        setPaused(false);
        setCycle(n => n + 1);
        void refresh();
      }}>{pending ? "Atualizando…" : "Atualizar situação"}</button>
      <a className="button-secondary" href="#atendimento">Pedir ajuda</a>
    </div>
  </>;
}
