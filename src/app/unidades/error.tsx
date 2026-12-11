"use client";

import { RouteError } from "@/components/route-states";

export default function UnitsError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError variant="store" error={error} retry={retry} homeHref="/loja" homeLabel="Voltar à loja" />;
}
