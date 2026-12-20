import { getAccessContext } from "@/lib/auth/access";
import { CUSTOMER_FILTERS, isGoodPayer, loadOperatorCustomers } from "@/lib/operator/customers";
import { auditedCsvResponse } from "@/lib/csv";
import { operatorCan } from "@/lib/operator/permissions";
import { openDocument } from "@/lib/security/document-ref.mjs";

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",");

/** Operator administrators export customers with the same search and filters as the list. */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin")) return new Response("Acesso negado.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const raw = (openDocument(params.get("ref")) ?? params.get("q") ?? "").trim().replace(/[%_,()]/g, " ").slice(0, 100);
  const filter = params.get("filtro") ?? "";
  const knownFilter = Object.hasOwn(CUSTOMER_FILTERS, filter) ? filter : "";
  const store = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(params.get("loja") ?? "") ? params.get("loja") : null;
  const { rows, storeName, error } = await loadOperatorCustomers(context.client, raw, knownFilter, 50000, 0, store);
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });

  const header = ["Cliente", "CPF", "Telefone", "Cidade", "Nascimento", "Lojas", "Compras ativas", "Compras quitadas", "Parcelas pagas em dia", "Em aberto (R$)", "Vencido (R$)", "Bom pagador"];
  return auditedCsvResponse(context.client, request, "operador/clientes", `clientes${knownFilter ? `-${knownFilter}` : ""}.csv`, header, rows.map((row) => [
    row.name, row.cpf, row.phone, row.city, row.birthDate ? row.birthDate.split("-").reverse().join("/") : "",
    [...row.stores].map((id) => storeName.get(id) ?? "Loja").join(", "), String(row.purchases), String(row.paidOff), String(row.onTime),
    money(row.open), money(row.overdue), isGoodPayer(row) ? "Sim" : "Não",
  ]));
}
