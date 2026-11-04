"use client";

import { RouteError } from "@/components/route-states";

export default function CustomerAppError({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError variant="customer" error={error} retry={retry} homeHref="/cliente/inicio" homeLabel="Voltar ao início" />;
}
