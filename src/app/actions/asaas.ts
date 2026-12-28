"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { operatorCan } from "@/lib/operator/permissions";
import { issueBoleto } from "@/lib/bank/boleto-charge";
import type { FinancialState } from "@/lib/actions/action-state";
export async function emitAsaasBoleto(_previous: FinancialState, data: FormData): Promise<FinancialState> {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "finance")) return { error: "Entre com um perfil financeiro para emitir boletos." };
  const parsed = z.object({ id: z.uuid(), kind: z.enum(["installment", "agreement_installment", "fee"]), confirm: z.literal("yes") }).safeParse(Object.fromEntries(data));
  if (!parsed.success) return { error: "Confira a cobrança e confirme a emissão." };
  const result = await issueBoleto(context.client, parsed.data.kind, parsed.data.id);
  if (result.success) {
    revalidatePath("/operador/solicitacoes/[id]", "page"); revalidatePath("/loja/solicitacoes/[id]", "page"); revalidatePath("/operador/mensalidades");
    revalidatePath("/cliente/compras/[saleId]", "page"); revalidatePath("/cliente/pagamentos"); revalidatePath("/operador/cobrancas");
  }
  return result;
}
