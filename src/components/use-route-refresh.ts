"use client";

import { useCallback, useEffect, useRef, useTransition } from "react";
import { useRouter } from "next/navigation";

/** router.refresh has no Promise; wait for its transition before starting another read. */
export function useRouteRefresh() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const flight = useRef<{ promise: Promise<void>; finish: () => void } | null>(null);
  useEffect(() => {
    if (!pending) { flight.current?.finish(); flight.current = null; }
  }, [pending]);
  useEffect(() => () => { flight.current?.finish(); flight.current = null; }, []);
  const refresh = useCallback(() => {
    if (flight.current) return flight.current.promise;
    let finish!: () => void;
    const promise = new Promise<void>((resolve) => { finish = resolve; });
    flight.current = { promise, finish };
    try { startTransition(() => router.refresh()); }
    catch (error) { finish(); flight.current = null; throw error; }
    return promise;
  }, [router]);
  return { refresh, pending, router };
}
