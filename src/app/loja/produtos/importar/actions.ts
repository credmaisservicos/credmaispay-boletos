"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { parseProductImportRows, PRODUCT_IMPORT_PATH } from "@/lib/store/product-import";

function importLink(input: { lote?: string; erro?: string }) {
  const query = new URLSearchParams(input);
  return `${PRODUCT_IMPORT_PATH}?${query}`;
}

export async function previewProductImport(formData: FormData) {
  const [context, preview] = await Promise.all([requireStoreCan("produtos_importar"), isPreviewMode()]);
  if (preview) redirect(importLink({ erro: "demonstracao" }));
  if (formData.get("unidade") !== context.storeId) redirect(importLink({ erro: "unidade" }));
  const rows = parseProductImportRows(formData.get("dados"));
  const mode = z.enum(["fill_missing", "overwrite"]).safeParse(formData.get("modo"));
  const origin = z.enum(["json", "spreadsheet"]).safeParse(formData.get("origem") ?? "json");
  if (!rows || !mode.success || !origin.success) redirect(importLink({ erro: "formato" }));
  const { data, error } = await context.client.rpc("preview_store_product_import", { p_rows: rows, p_mode: mode.data, p_origin: origin.data });
  if (error || !data) redirect(importLink({ erro: error?.code === "22023" ? "formato" : "previa" }));
  redirect(importLink({ lote: data }));
}

export async function applyProductImport(formData: FormData) {
  const [context, preview] = await Promise.all([requireStoreCan("produtos_importar"), isPreviewMode()]);
  if (preview) redirect(importLink({ erro: "demonstracao" }));
  if (formData.get("unidade") !== context.storeId) redirect(importLink({ erro: "unidade" }));
  const job = z.uuid().safeParse(formData.get("lote"));
  if (!job.success) redirect(importLink({ erro: "lote" }));
  const { data, error } = await context.client.rpc("apply_store_product_import", { p_job_id: job.data });
  if (error || !data) redirect(importLink({ lote: job.data, erro: error && ["P0D05", "23505", "P0D04"].includes(error.code) ? "desatualizado" : "aplicar" }));
  revalidatePath("/loja/produtos");
  redirect(importLink({ lote: job.data }));
}
