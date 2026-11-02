"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";

/** Registers the counter signature already uploaded to the store's private folder (the database checks sale, store and file). */
export async function registerCounterSignature(saleId: string, path: string, signerName: string): Promise<{ ok: boolean }> {
  const context = await getAccessContext();
  const role = context?.membership?.role;
  const storeId = context?.membership?.store_id;
  if (!context?.membership?.active || !storeId || !(role === "store_admin" || role === "store_staff")) return { ok: false };
  const sale = z.uuid().safeParse(saleId);
  const name = signerName.trim();
  if (!sale.success || path !== `${storeId}/${sale.data}.png` || name.length < 3 || name.length > 120) return { ok: false };
  const { error } = await context.client.from("sale_signatures").insert({ sale_id: sale.data, store_id: storeId, object_path: path, signer_name: name, created_by: context.user.id });
  if (error) return { ok: false };
  const { data: row } = await context.client.from("sales").select("application_id").eq("id", sale.data).maybeSingle();
  if (row) revalidatePath(`/loja/solicitacoes/${row.application_id}`);
  return { ok: true };
}
