"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
const field=(data:FormData,key:string)=>String(data.get(key)??"").trim();
export async function manageCatalogProduct(data:FormData) {
  const { client, membership }=await requireStoreCan("vender");
  if(membership.role!=="store_admin") redirect("/acesso-negado");
  const id=field(data,"id"), operation=field(data,"operation");
  if(!z.uuid().safeParse(id).success || !["duplicate","delete"].includes(operation)) redirect("/loja/produtos?erro=gestao");
  const {data:newId,error}=await client.rpc("manage_catalog_product",{p_id:id,p_action:operation});
  if(error || !newId) redirect("/loja/produtos?erro=gestao");
  revalidatePath("/loja/produtos");
  redirect(operation==="duplicate" ? `/loja/produtos/${newId}?duplicado=1` : "/loja/produtos?salvo=1");
}
export async function reverseStockMovement(data:FormData) {
  const {client,membership}=await requireStoreCan("vender");
  if(!storeCan(membership,"produtos")) redirect("/acesso-negado");
  const id=field(data,"id"), reason=field(data,"reason");
  if(!z.uuid().safeParse(id).success || reason.length<3 || reason.length>250) redirect("/loja/produtos/estoque?erro=estorno");
  const {error}=await client.rpc("reverse_stock_movement",{p_id:id,p_reason:reason});
  if(error) redirect("/loja/produtos/estoque?erro=estorno");
  revalidatePath("/loja/produtos"); revalidatePath("/loja/produtos/estoque");
  redirect("/loja/produtos/estoque?movimentado=1");
}
