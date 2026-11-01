"use client";

import { RouteError } from "@/components/route-states";

export default function CarnetError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} homeHref="/" homeLabel="Início" />;
}
