"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { queueBulkImport } from "@/app/actions/bulk-import";
import type { ImportKind } from "@/lib/store/import-file";

export function ImportProgress({ unitId, kind, jobId, canQueue, running }: {
  unitId: string; kind: ImportKind; jobId: string; canQueue: boolean; running: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 8000);
    return () => window.clearInterval(timer);
  }, [router, running]);

  if (running) return <button className="chronicle-button" type="button" disabled={pending} onClick={() => start(() => router.refresh())}>
    {pending ? "Atualizando…" : "Atualizar progresso"}
  </button>;
  if (!canQueue) return null;
  return <div className="grid gap-2">
    <div><button className="chronicle-button" data-primary type="button" disabled={pending} onClick={() => start(async () => {
      setError("");
      try {
        const result = await queueBulkImport({ unitId, kind, jobId });
        if (result.error) setError(result.error);
        else router.refresh();
      } catch { setError("Não foi possível confirmar. Atualize a página antes de tentar novamente."); }
    })}>{pending ? "Confirmando…" : "Confirmar e iniciar importação"}</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}
