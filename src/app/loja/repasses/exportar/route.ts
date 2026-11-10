import { getAccessContext } from "@/lib/auth/access";
import { storeCan } from "@/lib/store/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";
import { findPayoutSaleIds, loadStorePayouts, readPayoutFilters } from "@/lib/queries/payouts";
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
  const { data: blocked } = await context.client.rpc("store_billing_block", { p_store_id: storeId });
  if (blocked === true) return new Response("Loja bloqueada: regularize a mensalidade para exportar.", { status: 403 });

  const url = new URL(request.url);
  const filters = readPayoutFilters(Object.fromEntries(url.searchParams));
  const rawQuery = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
  const search = rawQuery ? await findPayoutSaleIds(context.client, storeId, rawQuery) : { saleIds: null, error: null };
  if (search.error) return new Response("Não foi possível pesquisar os repasses. Tente novamente.", { status: 503 });
  const saleIds = search.saleIds;
  const { rows, error } = await loadStorePayouts(context.client, storeId, filters, 10_000, saleIds);
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const [sales, { data: installments }] = await Promise.all([
    loadSaleContexts(context.client, rows.map((row) => row.sale_id)),
    selectByIds<{ id: string; installment_number: number }>(context.client, "installments", "id, installment_number", rows.flatMap((row) => row.installment_id ? [row.installment_id] : [])),
  ]);
  const installmentNumber = new Map(installments.map((item) => [item.id, item.installment_number]));

  const header = ["Gerado em", "Concluído em", "Cliente", "Protocolo", "Origem", "Valor bruto (R$)", "Comissão (R$)", "Valor repassado (R$)", "Situação"];
  const lines = rows.map((row) => {
    const sale = sales.get(row.sale_id);
    const status = row.status === "failed" ? "Em revisão" : PAYOUT_STATUS[row.status]?.label ?? row.status;
    return [
      brazilDateTime.format(new Date(row.created_at)),
      row.completed_at ? brazilDateTime.format(new Date(row.completed_at)) : "",
      sale?.customerName ?? "",
      sale?.protocol ?? "",
      row.source === "entry" ? "Entrada" : row.source === "agreement" ? "Parcela de acordo" : `Parcela ${installmentNumber.get(row.installment_id ?? "") ?? ""}`.trim(),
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
