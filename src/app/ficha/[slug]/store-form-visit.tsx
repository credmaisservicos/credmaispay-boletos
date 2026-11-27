"use client";

import { useEffect, useRef } from "react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export function StoreFormVisit({ slug, source }: { slug: string; source: string }) {
  const lastVisit = useRef("");
  useEffect(() => {
    const visit = `${slug}:${source}`;
    if (lastVisit.current === visit) return;
    lastVisit.current = visit;
    const client = createSupabaseBrowserClient();
    // The browser connects through the public edge so the database receives the visitor's IP.
    if (client) void client.rpc("public_store_visit", { p_slug: slug, p_source: source }).then(() => undefined, () => undefined);
  }, [slug, source]);
  return null;
}
