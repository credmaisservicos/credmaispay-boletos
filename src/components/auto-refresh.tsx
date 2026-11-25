"use client";

import { useEffect, useRef } from "react";
import { useRouteRefresh } from "@/components/use-route-refresh";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";

/** Re-renders the page from the server every `seconds` (wall displays). */
export function AutoRefresh({ seconds = 60, forSeconds }: { seconds?: number; forSeconds?: number }) {
  const { refresh } = useRouteRefresh();
  const deadline = useRef<number | null>(null);
  useEffect(() => {
    if (forSeconds && deadline.current === null) deadline.current = Date.now() + forSeconds * 1000;
    const polling = createVisibleTask(refresh, { everyMs: seconds * 1000, expiresAt: forSeconds ? (deadline.current ?? Infinity) : Infinity });
    return polling.stop;
  }, [forSeconds, refresh, seconds]);
  return null;
}
