"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreAny, requireStoreCan } from "@/lib/store/context";
import { parseRetailSaleItems } from "@/lib/store/retail-sales.mjs";

export type RetailActionState = { error?: string };
const field = (data: FormData, name: string) => typeof data.get(name) === "string" ? String(data.get(name)).trim() : "";
const idSchema = z.uuid();
const aftersaleKinds = ["warranty", "exchange", "return", "repair"] as const;
const aftersaleStatuses = ["reviewing", "awaiting_customer", "in_progress", "resolved", "rejected", "cancelled"] as const;

export async function createRetailSale(_previous: RetailActionState, data: FormData): Promise<RetailActionState> {
  const { client } = await requireStoreAny(["vendas_concluir", "caixa_lancar"]);
  const requestKey = idSchema.safeParse(field(data, "request_key"));
  const paymentMethod = z.enum(["cash", "pix", "debit_card", "credit_card"]).safeParse(field(data, "payment_method"));
  const items = parseRetailSaleItems(field(data, "items"));
  const customerName = field(data, "customer_name");
  const rawCustomerPhone = field(data, "customer_phone");
  const customerPhone = rawCustomerPhone.replace(/\D/g, "");
  if (!requestKey.success || !paymentMethod.success || !items || (customerName.length > 0 && (customerName.length < 2 || customerName.length > 120))
    || rawCustomerPhone.length > 30 || (customerPhone.length > 0 && (customerPhone.length < 8 || customerPhone.length > 20))) {
    return { error: "Confira os itens, o pagamento e os dados opcionais do cliente." };
  }
  let saleId: string | null = null;
  let error: { code?: string } | null = null;
  try {
    const result = await client.rpc("store_create_retail_sale", {
      p_request_key: requestKey.data,
      p_payment_method: paymentMethod.data,
      p_customer_name: customerName || null,
      p_customer_phone: customerPhone || null,
      p_items: items.map(({ productId, variantId, quantity }) => ({ product_id: productId, variant_id: variantId, quantity })),
    });
    saleId = result.data;
    error = result.error;
  } catch { return { error: "A conexão falhou. Os dados ficaram no formulário; tente novamente." }; }
  if (error || !saleId) return { error: error?.code === "23514" ? "Estoque insuficiente para um ou mais itens."
    : error?.code === "P2001" ? "O envio anterior foi registrado com outros dados. Recarregue a página e confira as vendas antes de tentar novamente."
      : "Não foi possível registrar. Confira o catálogo e tente novamente." };
  for (const path of ["/loja/vendas-pagas", "/loja/caixa", "/loja/produtos", "/loja/produtos/estoque"]) revalidatePath(path);
  redirect(`/loja/vendas-pagas/${saleId}?registrada=1`);
}

export async function createRetailAftersaleCase(_previous: RetailActionState, data: FormData): Promise<RetailActionState> {
  const { client } = await requireStoreCan("pos_venda_editar");
  const saleId = idSchema.safeParse(field(data, "sale_id"));
  const itemId = idSchema.safeParse(field(data, "sale_item_id"));
  const requestKey = idSchema.safeParse(field(data, "request_key"));
  const kind = z.enum(aftersaleKinds).safeParse(field(data, "kind"));
  const summary = field(data, "summary");
  if (!saleId.success || !itemId.success || !requestKey.success || !kind.success || summary.length < 3 || summary.length > 1000) {
    return { error: "Confira o tipo do atendimento e a descrição (3 a 1.000 caracteres)." };
  }
  let error: { code?: string } | null = null;
  let caseId: string | null = null;
  try {
    ({ data: caseId, error } = await client.rpc("store_create_retail_aftersale_case", {
      p_sale_id: saleId.data, p_sale_item_id: itemId.data, p_request_key: requestKey.data, p_kind: kind.data, p_summary: summary,
    }));
  } catch { return { error: "A conexão falhou ao abrir o atendimento. Tente novamente." }; }
  if (error) return { error: error.code === "P2001" ? "O atendimento já foi aberto com outros dados. Recarregue a venda antes de tentar novamente."
    : "Não foi possível abrir o atendimento para este item." };
  revalidatePath(`/loja/vendas-pagas/${saleId.data}`);
  const registeredCase = idSchema.safeParse(caseId);
  redirect(registeredCase.success
    ? `/loja/vendas-pagas/${saleId.data}?caso=1&atendimento=${registeredCase.data}#caso-${registeredCase.data}`
    : `/loja/vendas-pagas/${saleId.data}?caso=1#pos-venda`);
}

export async function updateRetailAftersaleCase(_previous: RetailActionState, data: FormData): Promise<RetailActionState> {
  const { client } = await requireStoreCan("pos_venda_editar");
  const saleId = idSchema.safeParse(field(data, "sale_id"));
  const caseId = idSchema.safeParse(field(data, "case_id"));
  const requestKey = idSchema.safeParse(field(data, "request_key"));
  const status = z.enum(aftersaleStatuses).safeParse(field(data, "status"));
  const notes = field(data, "notes");
  if (!saleId.success || !caseId.success || !requestKey.success || !status.success || notes.length < 3 || notes.length > 1000) {
    return { error: "Confira a nova etapa e a atualização (3 a 1.000 caracteres)." };
  }
  let error: { code?: string } | null = null;
  try {
    ({ error } = await client.rpc("store_update_retail_aftersale_case", {
      p_case_id: caseId.data, p_request_key: requestKey.data, p_status: status.data, p_notes: notes,
    }));
  } catch { return { error: "A conexão falhou ao atualizar. Tente novamente." }; }
  if (error) return { error: error.code === "P2001" ? "A atualização anterior foi registrada com outros dados. Recarregue a venda antes de atualizar novamente."
    : "Essa mudança não é permitida nesta etapa ou o atendimento não está disponível." };
  revalidatePath(`/loja/vendas-pagas/${saleId.data}`);
  redirect(`/loja/vendas-pagas/${saleId.data}?atualizado=1&atendimento=${caseId.data}#caso-${caseId.data}`);
}
