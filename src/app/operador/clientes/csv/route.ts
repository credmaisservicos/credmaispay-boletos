import { getAccessContext } from "@/lib/auth/access";
import { CUSTOMER_FILTERS, isGoodPayer, loadOperatorCustomers } from "@/lib/operator/customers";
import { operatorCan } from "@/lib/operator/permissions";
import { csvCell } from "@/lib/operator/report-builder";
import { openDocument } from "@/lib/security/document-ref.mjs";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** Operator admins only (bulk CPF, phone and birth date): CSV of the customers list with the same search and filter as the page (RLS applies; at most 50000 CPFs). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role ?? "admin", "admin")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const raw = (openDocument(params.get("ref")) ?? params.get("q") ?? "").trim().replace(/[%_,()]/g, " ").slice(0, 100);
  const filter = params.get("filtro") ?? "";
  const { rows, storeName, error } = await loadOperatorCustomers(context.client, raw, filter in CUSTOMER_FILTERS ? filter : "", 50000, 0);
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });

  const header = ["Cliente", "CPF", "Telefone", "Cidade", "Nascimento", "Lojas", "Compras ativas", "Compras quitadas", "Parcelas pagas em dia", "Em aberto (R$)", "Vencido (R$)", "Bom pagador"];
  const lines = [header.map(csvCell).join(";"), ...rows.map((row) => [
    row.name, row.cpf, row.phone, row.city, row.birthDate ? row.birthDate.split("-").reverse().join("/") : "",
    [...row.stores].map((id) => storeName.get(id) ?? "Loja").join(", "), String(row.purchases), String(row.paidOff), String(row.onTime),
    money(row.open), money(row.overdue), isGoodPayer(row) ? "Sim" : "Não",
  ].map(csvCell).join(";"))];
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="clientes${filter in CUSTOMER_FILTERS ? `-${filter}` : ""}.csv"`,
      "Cache-Control": "no-store, private",
    },
  });
}
