import { getAccessContext } from "@/lib/auth/access";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { loadSaleContexts } from "@/lib/queries/billing";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");
const day = (iso: string) => iso.split("-").reverse().join("/");
const cell = (value: string) => {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV template for the batch page: installments without boleto, or open installments to write off. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const kind = new URL(request.url).searchParams.get("tipo") === "baixas" ? "baixas" : "boletos";
  // Paged reads: one request returns at most 1000 rows.
  const { data, error } = await selectAllPages<{ id: string; sale_id: string; store_id: string; installment_number: number; due_on: string; amount_cents: number }>((start, end) => {
    let query = context.client.from("installments").select("id, sale_id, store_id, installment_number, due_on, amount_cents, status, boleto_url")
      .not("status", "in", "(paid,cancelled)").is("agreement_id", null);
    if (kind === "boletos") query = query.is("boleto_url", null);
    return query.order("due_on").order("id").range(start, end);
  });
  if (error) return new Response("Não foi possível gerar o modelo.", { status: 500 });
  const rows = data ?? [];
  const [sales, { data: stores }] = await Promise.all([
    loadSaleContexts(context.client, rows.map((row) => row.sale_id)),
    selectByIds<{ id: string; name: string }>(context.client, "stores", "id, name", rows.map((row) => row.store_id)),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const header = kind === "boletos"
    ? ["id_parcela", "protocolo", "parcela", "cliente", "loja", "vencimento", "valor", "link_boleto", "linha_digitavel"]
    : ["id_parcela", "protocolo", "parcela", "cliente", "loja", "vencimento", "valor", "data_pagamento", "valor_recebido"];
  const lines = rows.map((row) => {
    const sale = sales.get(row.sale_id);
    return [row.id, sale?.protocol ?? "", String(row.installment_number), sale?.customerName ?? "", storeName.get(row.store_id) ?? "", day(row.due_on), money(Number(row.amount_cents)), "", ""].map(cell).join(";");
  });
  return new Response(`﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="modelo-${kind}.csv"`, "Cache-Control": "no-store" },
  });
}
