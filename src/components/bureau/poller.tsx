"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { refreshBureauConsultation } from "@/app/actions/bureau";

/** While a consultation is processing, asks the server every 4 s and re-renders the page when it finishes. */
export function BureauPoller({ ids }: { ids: string[] }) {
  const router = useRouter();
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      const statuses = await Promise.all(key.split(",").map((id) => refreshBureauConsultation(id).catch(() => "processando")));
      if (!stopped && statuses.some((status) => status !== "processando")) router.refresh();
    }, 4000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [key, router]);
  return null;
}
