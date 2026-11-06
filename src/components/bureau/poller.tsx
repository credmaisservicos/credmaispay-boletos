"use client";

import { useEffect } from "react";
import { refreshBureauConsultation } from "@/app/actions/bureau";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";
import { useRouteRefresh } from "@/components/use-route-refresh";

/** While a consultation is processing, asks the server every 4 s and re-renders the page when it finishes. */
export function BureauPoller({ ids }: { ids: string[] }) {
  const { refresh } = useRouteRefresh();
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    let stopped = false;
    const polling = createVisibleTask(async () => {
      let changed = false;
      // A slow provider must not build a queue of overlapping Server Actions.
      for (const id of key.split(",")) {
        if (stopped || document.visibilityState !== "visible" || !navigator.onLine) break;
        const status = await refreshBureauConsultation(id).catch(() => "processando");
        changed ||= status !== "processando";
      }
      if (!stopped && changed) await refresh();
    }, { everyMs: 4000 });
    return () => { stopped = true; polling.stop(); };
  }, [key, refresh]);
  return null;
}
