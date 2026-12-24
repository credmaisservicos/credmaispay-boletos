import { unstable_rethrow } from "next/navigation";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { csvDay, csvMoney } from "@/lib/csv";
import { auditedCsvBatchResponse } from "@/lib/csv-batches";
import { effectiveDueOn, lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { selectByIds } from "@/lib/queries/batch";
import { loadSaleContextResult } from "@/lib/queries/billing";
import { todayInBrazil } from "@/lib/ui/labels";

/** Overdue installments of every store as CSV, with the amount updated to today (operator session). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  // Personal data of every store's customers: finance and admin only (the page hides the link for the others).
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) return new Response("Acesso negado.", { status: 403 });
  if (new URL(request.url).searchParams.get("cpf_completo") === "1" && !operatorCan(context.membership.operator_role, "admin")) return new Response("Acesso negado.", { status: 403 });
  const today = todayInBrazil();
  const { client } = context;
  const { data: settings, error: policyError } = await client.rpc("collection_policy_calendar");
  if (!settings || policyError) return new Response("Calendário de cobrança indisponível.", { status: 503 });
  const calendar = readCollectionPolicy(settings);
  const days = (due: string) => Math.round((Date.parse(today + "T12:00:00Z") - Date.parse(due + "T12:00:00Z")) / 86_400_000);
  const header = ["Cliente", "CPF", "Telefone", "E-mail", "Protocolo", "Loja", "Parcela", "Vencimento", "Dias de atraso",
    "Valor (R$)", "Atualizado hoje (R$)", "Boleto"];

  async function* batches() {
    const batchSize = 1000;
    for (let start = 0; start < 20_000; start += batchSize) {
      request.signal.throwIfAborted();
      const { data, error } = await client.from("installments").select("id, store_id, sale_id, installment_number, due_on, amount_cents, boleto_url")
        .not("status", "in", "(paid,cancelled)").lt("due_on", today).order("due_on").order("id").range(start, start + batchSize - 1);
      if (error || !Array.isArray(data)) throw error ?? new Error("Missing overdue installments page");
      if (!data.length) return;

      const [saleResult, stores] = await Promise.all([
        loadSaleContextResult(client, data.map(row => row.sale_id)),
        selectByIds<{ id: string; name: string }>(client, "stores", "id, name", data.map(row => row.store_id)),
      ]);
      if (saleResult.error || stores.error) throw saleResult.error ?? stores.error;
      const customers = await selectByIds<{ id: string; phone: string; email: string; cpf: string }>(client, "customers",
        "id, phone, email, cpf", [...saleResult.contexts.values()].flatMap(sale => sale.customerId ? [sale.customerId] : []));
      if (customers.error) throw customers.error;
      const storeName = new Map(stores.data.map(row => [row.id, row.name]));
      const customer = new Map(customers.data.map(row => [row.id, row]));
      yield data.filter(row => effectiveDueOn(row.due_on, calendar) < today).map(row => {
        const sale = saleResult.contexts.get(row.sale_id);
        const person = customer.get(sale?.customerId ?? "");
        const updated = Number(row.amount_cents) + lateChargesCents(Number(row.amount_cents), row.due_on, today, readCollectionPolicy(settings, sale ?? null));
        return [sale?.customerName ?? "", person?.cpf ?? "", person?.phone ?? "", person?.email ?? "", sale?.protocol ?? "",
          storeName.get(row.store_id) ?? "", row.installment_number + "/" + (sale?.installmentCount ?? ""), csvDay(row.due_on), days(effectiveDueOn(row.due_on, calendar)),
          csvMoney(row.amount_cents), csvMoney(updated), row.boleto_url ? "registrado" : "sem boleto"];
      });
      if (data.length < batchSize) return;
    }
  }

  try {
    return await auditedCsvBatchResponse(client, request, "operador/vencidas", "parcelas-vencidas.csv", header, batches());
  } catch (error) {
    unstable_rethrow(error);
    return new Response("Não foi possível gerar o arquivo.", { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
