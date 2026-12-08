"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { MAX_BULK_PRICE_ITEMS, MAX_PRODUCT_CENTS } from "@/lib/store/product-price-adjustment";

const path = "/loja/produtos/precos";
const cents = z.number().int().min(1).max(MAX_PRODUCT_CENTS);
const selection = z.array(z.object({ id: z.uuid(), expected_cents: cents.min(2) })).min(1).max(MAX_BULK_PRICE_ITEMS)
  .refine(items => new Set(items.map(item => item.id)).size === items.length);

export async function applyBulkProductPrices(formData: FormData) {
  const { client } = await requireStoreCan(["produtos_ler", "produtos_editar"]);
  if (await isPreviewMode()) redirect(`${path}?erro=previa`);
  const bps = z.number().int().min(-9999).max(2_147_483_647).refine(value => value !== 0).safeParse(Number(formData.get("adjustment_bps")));
  const raw = formData.get("selection");
  let items: unknown;
  try { if (typeof raw === "string" && raw.length <= MAX_BULK_PRICE_ITEMS * 100) items = JSON.parse(raw); } catch { /* Invalid form. */ }
  const parsed = selection.safeParse(items);
  if (!bps.success || !parsed.success) redirect(`${path}?erro=selecao`);
  const { data, error } = await client.rpc("adjust_store_product_prices", { p_adjustment_bps: bps.data, p_items: parsed.data });
  if (error) {
    const code = error.code === "42501" ? "acesso" : error.code === "P0D04" ? "matriz" : error.code === "P0D05" ? "atualizar" : error.code === "22023" ? "limite" : "salvar";
    redirect(`${path}?erro=${code}`);
  }
  const result = z.object({ updated: z.number().int().nonnegative().max(parsed.data.length) }).safeParse(data);
  if (!result.success) redirect(`${path}?erro=salvar`);
  revalidatePath("/loja/produtos");
  revalidatePath(path);
  redirect(`${path}?atualizados=${result.data.updated}`);
}
