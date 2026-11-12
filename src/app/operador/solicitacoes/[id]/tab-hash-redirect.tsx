"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";

/** Links from other screens end in #acordo, #bureau...: open the tab that holds that block. */
export function TabHashRedirect({ current, available, targets }: { current: string; available: string[]; targets: Record<string, string> }) {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const hash = window.location.hash.slice(1);
    const target = targets[hash];
    if (target && target !== current && available.includes(target)) router.replace(`${pathname}?aba=${target}#${hash}`);
    // Runs once per arrival; the target is always the current tab afterwards, so it cannot loop.
  }, [current, available, targets, pathname, router]);
  return null;
}
