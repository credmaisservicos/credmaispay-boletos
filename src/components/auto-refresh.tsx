"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the page from the server every `seconds` (wall displays). */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => { const timer = window.setInterval(() => router.refresh(), seconds * 1000); return () => window.clearInterval(timer); }, [router, seconds]);
  return null;
}
