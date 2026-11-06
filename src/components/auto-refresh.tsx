"use client";

import { useEffect } from "react";
import { useRouteRefresh } from "@/components/use-route-refresh";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";

/** Re-renders the page from the server every `seconds` (wall displays). */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const { refresh } = useRouteRefresh();
  useEffect(() => {
    const polling = createVisibleTask(refresh, { everyMs: seconds * 1000 });
    return polling.stop;
  }, [refresh, seconds]);
  return null;
}
