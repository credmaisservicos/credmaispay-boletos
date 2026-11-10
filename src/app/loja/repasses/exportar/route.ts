import { getAccessContext } from "@/lib/auth/access";
import { storeCan } from "@/lib/store/permissions";
import { loadStorePayouts, readPayoutFilters } from "@/lib/queries/payouts";
import { PAYOUT_STATUS } from "@/lib/ui/labels";

const brazilDateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
// Semicolon-separated (Excel in pt-BR); formula-looking values are prefixed so spreadsheets keep them as text.
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV of the store's own payouts with the same filters as the page (session + RLS scoped). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "financeiro")) {
    return new Response("Acesso negado.", { status: 403 });
  }
  const storeId = context.membership.store_id;
  const { data: blocked, error: blockedError } = await context.client.rpc("store_billing_block", { p_store_id: storeId });
  if (blockedError) return new Response("Não foi possível confirmar o acesso da loja. Tente novamente.", { status: 503 });
  if (blocked === true) return new Response("Loja bloqueada: regularize a mensalidade para exportar.", { status: 403 });

  const url = new URL(request.url);
  const filters = readPayoutFilters(Object.fromEntries(url.searchParams));
  const rawQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const { rows, error } = await loadStorePayouts(context.client, filters, rawQuery);
  if (error) return new Response(error.code === "54000" ? "O filtro supera 10.000 repasses. Reduza o período ou a busca; nenhum arquivo parcial foi gerado." : "Não foi possível pesquisar os repasses. Tente novamente.", { status: error.code === "54000" ? 413 : error.code === "42501" ? 403 : 503 });

  const header = ["Gerado em", "Concluído em", "Cliente", "Protocolo", "Origem", "Valor bruto (R$)", "Comissão (R$)", "Valor repassado (R$)", "Situação"];
  const lines = rows.map((row) => {
    const status = row.status === "failed" ? "Em revisão" : PAYOUT_STATUS[row.status]?.label ?? row.status;
    return [
      brazilDateTime.format(new Date(row.created_at)),
      row.completed_at ? brazilDateTime.format(new Date(row.completed_at)) : "",
      row.customer_name ?? "",
      row.protocol ?? "",
      row.source === "entry" ? "Entrada" : row.source === "agreement" ? "Parcela de acordo" : `Parcela ${row.installment_number ?? ""}`.trim(),
      money(Number(row.gross_cents)),
      money(Number(row.commission_cents)),
      money(Number(row.amount_cents)),
      status,
    ].map(cell).join(";");
  });
  const body = `﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="repasses-${today}.csv"`,
      "Cache-Control": "no-store, private",
    },
  });
}
