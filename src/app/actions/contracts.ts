"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";
import { missingContractFields } from "@/lib/contracts/template";
import { operatorCan } from "@/lib/operator/permissions";

const field = (formData: FormData, key: string) => {
  const item = formData.get(key);
  return typeof item === "string" ? item : "";
};

/** Admin saves a new template version (older contracts keep the text they were generated with). */
export async function saveContractTemplate(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const body = field(formData, "body").replace(/\r\n/g, "\n").trim();
  if (body.length < 50 || body.length > 50000) redirect("/operador/configuracoes/contrato?erro=contrato");
  if (missingContractFields(body).length) redirect("/operador/configuracoes/contrato?erro=contrato-campos");
  const { error } = await context.client.rpc("save_contract_template", { p_body: body });
  if (error) redirect("/operador/configuracoes/contrato?erro=contrato-salvar");
  revalidatePath("/operador/configuracoes", "layout");
  redirect("/operador/configuracoes/contrato?contrato=1");
}

/** Operator (finance/admin) generates or regenerates the pending contract of a sale. */
export async function regenerateSaleContract(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const saleId = z.uuid().safeParse(field(formData, "sale_id"));
  const applicationId = z.uuid().safeParse(field(formData, "application_id"));
  if (!saleId.success || !applicationId.success) redirect("/operador/solicitacoes");
  const back = `/operador/solicitacoes/${applicationId.data}`;
  const { error } = await context.client.rpc("regenerate_sale_contract", { p_sale_id: saleId.data });
  if (error) redirect(`${back}?erro=contrato`);
  revalidatePath(back);
  redirect(`${back}?contrato=1`);
}
