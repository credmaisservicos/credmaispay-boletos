import { redirect } from "next/navigation";
import { requireOperator } from "@/lib/operator/context";

export default async function HolidaysRedirect({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  await requireOperator();
  const params = await searchParams;
  const query = new URLSearchParams();
  if (params.salvo) query.set("salvo", params.salvo);
  if (params.erro) query.set("erro", params.erro);
  redirect(`/operador/configuracoes/feriados${query.size ? `?${query}` : ""}`);
}
