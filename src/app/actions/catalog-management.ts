"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";
const field=(data:FormData,key:string)=>String(data.get(key)??"").trim();
export async function manageCatalogProduct(data:FormData) {
  const { client }=await requireStoreCan("produtos_editar");
  const id=field(data,"id"), operation=field(data,"operation");
  if(!z.uuid().safeParse(id).success || !["duplicate","delete"].includes(operation)) redirect("/loja/produtos?erro=gestao");
  const {data:newId,error}=await client.rpc("manage_catalog_product",{p_id:id,p_action:operation});
  if(error || !newId) redirect("/loja/produtos?erro=gestao");
  revalidatePath("/loja/produtos");
  redirect(operation==="duplicate" ? `/loja/produtos/${newId}?duplicado=1` : "/loja/produtos?salvo=1");
}
export async function reverseStockMovement(data:FormData) {
  const {client}=await requireStoreCan("estoque_movimentar");
  const id=field(data,"id"), reason=field(data,"reason");
  if(!z.uuid().safeParse(id).success || reason.length<3 || reason.length>250) redirect("/loja/produtos/estoque?erro=estorno");
  const {error}=await client.rpc("reverse_stock_movement",{p_id:id,p_reason:reason});
  if(error) redirect("/loja/produtos/estoque?erro=estorno");
  revalidatePath("/loja/produtos"); revalidatePath("/loja/produtos/estoque");
  redirect("/loja/produtos/estoque?movimentado=1");
}

export async function registerPhoneUnit(data: FormData) {
  const { client } = await requireStoreCan("produtos_editar");
  const productId = field(data, "product_id"), variantId = field(data, "variant_id");
  const primary = field(data, "imei_primary"), secondary = field(data, "imei_secondary");
  const back = `/loja/produtos/${encodeURIComponent(productId)}/imeis`;
  if (!z.uuid().safeParse(productId).success || (variantId && !z.uuid().safeParse(variantId).success)
    || !/^\d{15}$/.test(primary) || (secondary && !/^\d{15}$/.test(secondary))) redirect(`${back}?erro=dados`);
  const { error } = await client.rpc("register_store_phone_unit", {
    p_product_id: productId, p_variant_id: variantId || null, p_imei_primary: primary, p_imei_secondary: secondary || null,
  });
  if (error) redirect(`${back}?erro=${error.code === "23505" ? "duplicado" : error.code === "22023" ? "invalido" : "registro"}`);
  revalidatePath("/loja/produtos");
  revalidatePath(back);
  redirect(`${back}?salvo=1`);
}
