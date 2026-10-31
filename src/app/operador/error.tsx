"use client";

import { RouteError } from "@/components/route-states";

export default function OperatorError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} homeHref="/operador/fila" homeLabel="Fila de análise" />;
}
