import { getAccessContext } from "@/lib/auth/access";
import { closingLines, type Closing } from "@/lib/operator/closing";

/** CSV of the monthly closing (operator session; the database checks finance/admin). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const month = new URL(request.url).searchParams.get("mes") ?? "";
  if (!/^\d{4}-\d{2}$/.test(month)) return new Response("Mês inválido.", { status: 400 });
  const { data, error } = await context.client.rpc("monthly_closing", { p_month: `${month}-01` });
  if (error || !data) return new Response("Não foi possível gerar o arquivo.", { status: error?.code === "42501" ? 403 : 500 });
  const lines = [["Item", "Valor (R$)", "Observação"].join(";"),
    ...closingLines(data as Closing).map(([name, cents, note]) => [name.trim(), (cents / 100).toFixed(2).replace(".", ","), note ?? ""].join(";"))];
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="fechamento-${month}.csv"`, "Cache-Control": "no-store" },
  });
}
