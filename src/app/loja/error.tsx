"use client";

import { RouteError } from "@/components/route-states";

export default function StoreError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} homeHref="/loja" homeLabel="Visão geral" />;
}
