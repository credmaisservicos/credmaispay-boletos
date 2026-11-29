"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";

const transfer = z.object({
  from: z.uuid(), to: z.uuid(), product: z.uuid(), variant: z.union([z.uuid(), z.literal("")]),
  quantity: z.coerce.number().int().min(1).max(10000), note: z.string().max(280),
});
const back = (query: string) => `/unidades/estoque?${query}`;

/** Network administration sends pieces between units; the database checks the network, the product link and the balance. */
export async function createNetworkStockTransfer(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  const search = typeof form.get("q") === "string" ? String(form.get("q")).slice(0, 80) : "";
  const keep = search ? `q=${encodeURIComponent(search)}&` : "";
  if (await isPreviewMode()) redirect(back(`${keep}erro=previa`));
  const parsed = transfer.safeParse({
    from: form.get("origem"), to: form.get("destino"), product: form.get("produto"), variant: form.get("variacao") ?? "",
    quantity: form.get("quantidade"), note: String(form.get("observacao") ?? "").trim(),
  });
  if (!parsed.success || parsed.data.from === parsed.data.to) redirect(back(`${keep}erro=dados`));
  const { from, to, product, variant, quantity, note } = parsed.data;
  const { error } = await client.rpc("create_stock_transfer", {
    p_from: from, p_to: to, p_product_key: product, p_variant_key: variant || null, p_quantity: quantity, p_note: note || null,
  });
  if (error) {
    const code = error.code === "42501" ? "acesso" : /insufficient stock/.test(error.message) ? "saldo"
      : /variant required/.test(error.message) ? "variacao" : error.code === "P0002" ? "produto" : "enviar";
    redirect(back(`${keep}erro=${code}`));
  }
  revalidatePath("/unidades/estoque");
  revalidatePath("/loja/produtos/estoque");
  redirect(back(`${keep}enviada=1`));
}

/** Cancel from the network screen: the pieces go back to the origin. */
export async function cancelNetworkStockTransfer(form: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  if (await isPreviewMode()) redirect(back("erro=previa"));
  const id = z.uuid().safeParse(form.get("transfer_id"));
  if (!id.success) redirect(back("erro=dados"));
  const { data, error } = await client.rpc("finish_stock_transfer", { p_id: id.data, p_action: "cancelar" });
  revalidatePath("/unidades/estoque");
  revalidatePath("/loja/produtos/estoque");
  // "already": it was received or cancelled before; nothing changed now.
  redirect(back(error || data !== "ok" ? "erro=cancelar" : "cancelada=1"));
}

/** Inside a unit: the destination confirms the receipt, the origin may cancel. The database checks the active unit. */
export async function finishUnitStockTransfer(form: FormData) {
  const { client } = await requireStoreCan("estoque_movimentar");
  if (await isPreviewMode()) redirect("/loja/produtos/estoque?erro=1");
  const id = z.uuid().safeParse(form.get("transfer_id"));
  const action = z.enum(["receber", "cancelar"]).safeParse(form.get("acao"));
  if (!id.success || !action.success) redirect("/loja/produtos/estoque?erro=dados");
  const { data, error } = await client.rpc("finish_stock_transfer", { p_id: id.data, p_action: action.data });
  revalidatePath("/loja/produtos/estoque");
  revalidatePath("/loja/produtos");
  // "already": the other side finished it first; nothing changed now.
  redirect(error || data !== "ok" ? `/loja/produtos/estoque?erro=${error?.code === "42501" ? "permissao" : "transferencia"}#transferencias`
    : `/loja/produtos/estoque?${action.data === "receber" ? "recebida" : "cancelada"}=1#transferencias`);
}
