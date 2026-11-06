"use client";

import { Suspense, use } from "react";
import type { NavCounts } from "@/lib/nav-counts";

function ResolvedCount({ counts, paths }: { counts: Promise<NavCounts>; paths: string[] }) {
  const values = use(counts);
  const total = paths.reduce((sum, path) => sum + (values[path] ?? 0), 0);
  return total > 0 ? <span className="nav-count" aria-label={`${total} pendente(s)`}>{total > 99 ? "99+" : total}</span> : null;
}

/** Only the badge waits for its query; navigation and the page remain usable. */
export function NavigationCount({ counts, paths }: { counts: Promise<NavCounts>; paths: string[] }) {
  return <Suspense fallback={null}><ResolvedCount counts={counts} paths={paths} /></Suspense>;
}
