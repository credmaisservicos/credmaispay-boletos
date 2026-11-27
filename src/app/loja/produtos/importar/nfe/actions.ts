"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { IMPORT_MAX_BYTES } from "@/lib/store/import-file";
import { requireStoreCan } from "@/lib/store/context";
import { NFE_IMPORT_PATH, NFE_MAX_ITEMS, readNfeMarginBps } from "@/lib/store/nfe-import";
import { storeCan } from "@/lib/store/permissions";

const sourceRows = z.array(z.strictObject({
  name: z.string().max(2048), supplier_code: z.string().max(256), barcode: z.string().max(80).nullable(), ncm: z.string().max(32),
  unit: z.string().max(32), quantity: z.string().max(32), unit_cost: z.string().max(32), key_hash: z.string().regex(/^[0-9a-f]{64}$/), item: z.number().int().min(1).max(990),
})).min(1).max(NFE_MAX_ITEMS);

function href(query: Record<string, string>) { return `${NFE_IMPORT_PATH}?${new URLSearchParams(query)}`; }

export async function changeNfeMarginDefault(formData: FormData) {
  const [context, demo] = await Promise.all([requireStoreCan("produtos_importar"), isPreviewMode()]);
  if (demo) redirect(href({ erro: "demo" }));
  if (formData.get("unidade") !== context.storeId) redirect(href({ erro: "unidade" }));
  if (context.membership.role !== "store_admin") redirect(href({ erro: "margem-permissao" }));
  const intent = formData.get("ajuste");
  const margin = readNfeMarginBps(formData.get("margem"));
  if (intent !== "remover" && (intent !== "salvar" || margin === null)) redirect(href({ erro: "margem" }));
  const { data, error } = await context.client.rpc("set_store_nfe_margin_default", {
    p_store_id: context.storeId, p_margin_bps: intent === "remover" ? null : margin,
  });
  if (error || data !== true) redirect(href({ erro: error?.code === "42501" ? "margem-permissao" : "margem-configuracao" }));
  revalidatePath(NFE_IMPORT_PATH);
  redirect(href({ margem: intent === "remover" ? "removida" : "salva" }));
}

export async function previewNfeCatalog(formData: FormData) {
  const [context, demo] = await Promise.all([requireStoreCan("produtos_importar"), isPreviewMode()]);
  if (demo) redirect(href({ erro: "demo" }));
  if (formData.get("unidade") !== context.storeId) redirect(href({ erro: "unidade" }));
  const stock = formData.get("estoque") === "sim";
  if (stock && !storeCan(context.membership, "estoque_movimentar")) redirect(href({ erro: "estoque" }));
  const margin = readNfeMarginBps(formData.get("margem"));
  if (margin === null) redirect(href({ erro: "margem" }));
  const raw = formData.get("itens");
  if (typeof raw !== "string" || new TextEncoder().encode(raw).byteLength > IMPORT_MAX_BYTES) redirect(href({ erro: "itens" }));
  let input: unknown;
  try { input = JSON.parse(raw); } catch { redirect(href({ erro: "itens" })); }
  const rows = sourceRows.safeParse(input);
  if (!rows.success) redirect(href({ erro: "itens" }));
  const { data, error } = await context.client.rpc("preview_store_nfe_import", { p_rows: rows.data, p_margin_bps: margin, p_stock: stock });
  if (error || !data) redirect(href({ erro: error?.code === "42501" ? "estoque" : "previa" }));
  redirect(href({ lote: data }));
}

export async function applyNfeCatalog(formData: FormData) {
  const [context, demo] = await Promise.all([requireStoreCan("produtos_importar"), isPreviewMode()]);
  if (demo) redirect(href({ erro: "demo" }));
  if (formData.get("unidade") !== context.storeId) redirect(href({ erro: "unidade" }));
  const job = z.uuid().safeParse(formData.get("lote"));
  if (!job.success) redirect(href({ erro: "lote" }));
  const { data, error } = await context.client.rpc("apply_store_nfe_import", { p_job_id: job.data });
  if (error || !data) redirect(href({ lote: job.data,
    erro: error?.code === "42501" ? "estoque" : error && ["P0D05", "23505"].includes(error.code) ? "desatualizado" : "aplicar" }));
  revalidatePath("/loja/produtos");
  revalidatePath("/loja/produtos/estoque");
  redirect(href({ lote: job.data }));
}
