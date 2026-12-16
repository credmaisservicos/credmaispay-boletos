"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createVisibleTask } from "@/lib/ui/visible-task.mjs";

export function AdminLiveRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const task = createVisibleTask(() => router.refresh(), { everyMs: seconds * 1000 });
    return task.stop;
  }, [router, seconds]);
  return null;
}
