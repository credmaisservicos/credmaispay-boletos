"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";

const selection = z.object({ branch: z.uuid(), products: z.array(z.uuid()).min(1).max(50), price: z.enum(["matrix", "branch"]) });

export async function publishNetworkCatalog(form: FormData) {
  const { client } = await requireStoreCan("produtos_editar");
  if (await isPreviewMode()) redirect("/unidades/catalogo?erro=previa");
  const parsed = selection.safeParse({ branch: form.get("filial"), products: form.getAll("produto"), price: form.get("preco") });
  if (!parsed.success) redirect("/unidades/catalogo?erro=selecao");
  const { branch, products, price } = parsed.data;
  const { data, error } = await client.rpc("publish_store_network_catalog", {
    p_branch_id: branch, p_product_ids: [...new Set(products)], p_price_editable: price === "branch",
  });
  if (error) {
    const code = error.code === "42501" ? "acesso" : error.code === "23505" ? "sku" : error.code === "22023" ? "catalogo" : "publicar";
    redirect(`/unidades/catalogo?erro=${code}`);
  }
  const result = z.object({ created: z.number().int().nonnegative(), updated: z.number().int().nonnegative() }).safeParse(data);
  if (!result.success) redirect("/unidades/catalogo?erro=publicar");
  revalidatePath("/loja/produtos");
  revalidatePath("/unidades/catalogo");
  redirect(`/unidades/catalogo?novos=${result.data.created}&reaplicados=${result.data.updated}`);
}
